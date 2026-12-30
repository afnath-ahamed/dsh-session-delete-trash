import { failure } from '../shared/errors.js'

/**
 * Feature-detected adapters over the live DSH host services.
 *
 * Everything here tolerates a missing or differently-shaped service and either
 * fails closed (deletion refused) or degrades gracefully (an announcement is
 * skipped). None of these seams are public DSH APIs, so each one is probed at
 * the moment it is used rather than assumed at load time.
 */


/**
 * Read one service from the plugin context, accepting both the Cordis getter
 * and a plain property (tests use plain objects).
 * @param {object} ctx - plugin context.
 * @param {string} name - service key.
 * @returns {any} the service or undefined.
 */
function serviceOf(ctx, name) {
  try {
    const fromGetter = typeof ctx.get === 'function' ? ctx.get(name) : undefined
    if (fromGetter !== undefined) return fromGetter
  } catch {
    // A proxy may throw for an unknown key; fall through to the property.
  }
  return ctx[name]
}

/** The persistence service, if mounted. */
function persistenceOf(ctx) {
  return serviceOf(ctx, 'sessionPersistence')
}

/** The live session store, if mounted. */
function sessionsOf(ctx) {
  return serviceOf(ctx, 'sessions')
}

/** The workspace registry, if mounted. */
function registryOf(ctx) {
  return serviceOf(ctx, 'workspaceRegistry')
}

/**
 * Ask the host's activity waterfall whether a session still owns running work.
 * Fails closed: a missing or throwing waterfall refuses the delete.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session to test.
 * @returns {Promise<object[]>} reported activity entries.
 */
async function sessionActivity(ctx, sessionId) {
  const waterfall = ctx.waterfall
  if (typeof waterfall !== 'function') {
    throw failure('activity-unavailable', 'workspace/session-activity is unavailable on this host')
  }
  let activity
  try {
    activity = await waterfall.call(ctx, 'workspace/session-activity', { sessionId }, () => Promise.resolve([]))
  } catch (error) {
    throw failure('activity-unavailable', `the activity gate failed: ${String(error)}`, undefined, error)
  }
  if (!Array.isArray(activity)) {
    throw failure('activity-unavailable', 'the activity gate returned no list')
  }
  return activity
}

/**
 * The workspace that accounts a session, if any.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 * @returns {object | undefined} the workspace entity.
 */
function workspaceOf(ctx, sessionId) {
  const registry = registryOf(ctx)
  if (registry === undefined || typeof registry.list !== 'function') return undefined
  return registry.list().find(workspace => Array.isArray(workspace.sessionIds)
    && workspace.sessionIds.includes(sessionId))
}

/**
 * Look up a workspace by id.
 * @param {object} ctx - plugin context.
 * @param {string} workspaceId - workspace identity.
 * @returns {object | undefined} the workspace entity.
 */
function workspaceById(ctx, workspaceId) {
  const registry = registryOf(ctx)
  if (registry === undefined || typeof registry.get !== 'function') return undefined
  return registry.get(workspaceId)
}

/**
 * The main directory of a workspace, across DSH releases.
 *
 * DSH 0.4 moved a workspace's directory into its default environment:
 * `workspace.path` is gone and `registry.environments.mainDirectory(id)` is
 * authoritative. Earlier releases expose `workspace.path` directly. Read the
 * current API first and keep the field as a fallback for older hosts or a
 * registry whose environment store is unavailable.
 * @param {object} ctx - plugin context.
 * @param {object | undefined} workspace - the workspace entity.
 * @returns {string} the main directory, or '' when it cannot be resolved.
 */
function workspaceDirectory(ctx, workspace) {
  if (workspace === undefined || workspace === null) return ''
  let registry
  try {
    registry = registryOf(ctx)
  } catch {
    registry = undefined
  }
  const environments = registry?.environments
  if (typeof environments?.mainDirectory === 'function'
    && typeof workspace.defaultEnvironmentId === 'string' && workspace.defaultEnvironmentId !== '') {
    try {
      const directory = environments.mainDirectory(workspace.defaultEnvironmentId)
      if (typeof directory === 'string' && directory !== '') return directory
    } catch {
      // An environment lookup failure falls back to the legacy directory field.
    }
  }
  return typeof workspace.path === 'string' ? workspace.path : ''
}

/**
 * Close the persistence write handle that holds the session directory's lock.
 * Feature-detected: older backends simply have no tracker.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 * @returns {Promise<boolean>} whether a handle was found and closed.
 */
async function closeWriteHandle(ctx, sessionId) {
  const persistence = persistenceOf(ctx)
  const tracker = persistence?.tracker
  let handle
  try {
    handle = tracker?.writers?.get?.(sessionId) ?? tracker?.handles?.get?.(sessionId)
  } catch {
    return false
  }
  if (handle === undefined || handle === null || typeof handle.close !== 'function') return false
  await handle.close()
  return true
}

/**
 * Take one session out of the runtime: cancel its agent, close its write handle,
 * and detach it from the live store. Returns `unavailable` when the store does
 * not expose a detach path — the caller must then refuse the delete, because a
 * live session left behind would keep listing a session whose log is gone.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 * @returns {Promise<'not-live' | 'evicted' | 'unavailable'>} the outcome.
 */
async function evictSession(ctx, sessionId) {
  const sessions = sessionsOf(ctx)
  if (sessions === undefined || typeof sessions.get !== 'function') return 'not-live'
  const session = sessions.get(sessionId)
  if (session === undefined || session === null) return 'not-live'

  const agents = serviceOf(ctx, 'agents')
  const agent = agents?.get?.(sessionId)
  if (agent !== undefined && agent !== null) {
    try {
      agent.cancel?.({ kind: 'disposed' })
    } catch {
      // Cancellation is best-effort; the detach below is what proves eviction.
    }
    try {
      await agent.whenIdle?.()
    } catch {
      // A stuck agent must not block the detach attempt.
    }
    try {
      await agent.scope?.dispose?.()
    } catch {
      // Scope disposal is best-effort.
    }
  }

  await closeWriteHandle(ctx, sessionId)

  let entry
  try {
    // The real SessionStore keeps the live entry in a private `store` Map and
    // exposes a private `liveEntryFor(session)` lookup; both are ordinary
    // properties at runtime. The `store.liveEntryFor` shape is accepted too so
    // a future rearrangement or a test double keeps working.
    if (typeof sessions.liveEntryFor === 'function') {
      entry = sessions.liveEntryFor(session)
    } else if (typeof sessions.store?.liveEntryFor === 'function') {
      entry = sessions.store.liveEntryFor(session)
    } else if (typeof sessions.store?.get === 'function') {
      entry = sessions.store.get(sessionId)
    }
  } catch {
    entry = undefined
  }
  if (entry === undefined || entry === null || typeof entry.detach !== 'function') {
    return 'unavailable'
  }
  entry.detach()
  const remaining = sessions.get(sessionId)
  return remaining === undefined || remaining === null ? 'evicted' : 'unavailable'
}

/**
 * Re-open the persistence write handle after a rolled-back eviction, best-effort.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 * @returns {Promise<void>} resolution regardless of outcome.
 */
async function reopenWriteHandle(ctx, sessionId) {
  const persistence = persistenceOf(ctx)
  if (persistence === undefined || typeof persistence.open !== 'function') return
  try {
    const handle = await persistence.open(sessionId, 'write')
    await handle.close?.()
  } catch {
    // The session may already be gone; nothing else to do.
  }
}

/**
 * Announce that a session left the list so the sidebar drops the row now.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 */
function emitRemoved(ctx, sessionId) {
  try {
    ctx.emit?.('api-session/removed', sessionId)
  } catch {
    // Announcement is cosmetic; the durable state is already correct.
  }
}

/**
 * Announce that a session is back, using the host's own summary shape when the
 * Session controller can provide it.
 * @param {object} ctx - plugin context.
 * @param {string} sessionId - session identity.
 * @returns {Promise<void>} resolution regardless of outcome.
 */
async function emitAdded(ctx, sessionId) {
  const controller = serviceOf(ctx, 'sessionController')
  if (controller === undefined || typeof controller.list !== 'function') return
  try {
    const value = await controller.list({}, AbortSignal.timeout(2000))
    const items = Array.isArray(value) ? value : value?.items
    if (!Array.isArray(items)) return
    const summary = items.find(item => item?.sessionId === sessionId)
    if (summary === undefined) return
    ctx.emit?.('api-session/added', JSON.parse(JSON.stringify(summary)))
  } catch {
    // A missing summary only means the row appears on the next list refresh.
  }
}

export { registryOf, workspaceById, workspaceDirectory, sessionsOf, serviceOf, persistenceOf, sessionActivity, reopenWriteHandle, emitAdded, workspaceOf, evictSession, emitRemoved, closeWriteHandle }
