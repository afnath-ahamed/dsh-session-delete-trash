import { mkdir, readdir, realpath, rename, rm, stat } from 'node:fs/promises'
import { failure, toPublicError } from '../shared/errors.js'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { emitAdded, emitRemoved, evictSession, persistenceOf, registryOf, reopenWriteHandle, serviceOf, sessionActivity, sessionsOf, workspaceById, workspaceDirectory, workspaceOf } from './runtime.js'
import { resolveHome } from './home.js'
import { createJournalStore } from './journal.js'
import { createTrashStore } from './trash-store.js'
import { createAuditLog } from './audit.js'
import { SESSION_LOG_FILE, directoryStats, hasSessionLog, isInside, pathExists, readCompressedFirstLine, readFirstLine, resolveSessionDirectory, sessionsRoot } from './paths.js'
import { isEntryId, isOperationId, isSessionId, newEntryId } from '../shared/ids.js'
import { newOperationId } from '../shared/ids.js'
import { expandTrashFamilies } from './trash-family.js'
import { createRecovery } from './recovery.js'

/**
 * Session-delete service: planning, protection, durable move-to-trash,
 * restore, undo, and permanent purge.
 *
 * The service is deliberately transport-agnostic: `routes.js` adapts it to the
 * Connection fetch channel and tests drive it directly. All mutating methods
 * serialize on one in-process lock, reject while another operation is running,
 * and journal every completed step so a crash can be replayed on startup.
 */



/** Directory name this plugin owns under `$DSH_HOME/plugin-data/`. */
const PLUGIN_DIR_NAME = 'dsh-session-delete-trash'

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

function projectTitleFromPath(path) {
  const trimmed = path.replace(/[/\\]+$/u, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return trimmed.slice(cut + 1) || trimmed || path
}

function projectKeyForPath(path) {
  const normalized = path.replace(/\\/gu, '/').replace(/\/+$/u, '') || '/'
  const windowsStyle = /^(?:[A-Za-z]:(?:\/|$)|\/\/)/u.test(normalized)
  return `path:${windowsStyle ? normalized.toLowerCase() : normalized}`
}

function projectKeyWithoutPath(projectDir) {
  return `unassigned:${typeof projectDir === 'string' && projectDir !== '' ? projectDir : 'unknown'}`
}

function projectTitleWithoutPath(projectDir) {
  if (typeof projectDir !== 'string' || projectDir === '' || projectDir === '_no-cwd') return ''
  return projectDir.replace(/^--/u, '').replace(/--$/u, '')
    .replace(/~([0-9A-Fa-f]{4})/gu, (_match, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
}

/**
 * Rename a directory with retries for the transient Windows sharing failures.
 * @param {string} from - existing directory.
 * @param {string} to - destination that must not exist.
 * @returns {Promise<void>} resolution after the rename.
 */
async function moveDirectoryWithRetry(from, to) {
  let lastError
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      lastError = error
      const code = error !== null && typeof error === 'object' ? error.code : undefined
      if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES'
        && code !== 'ENOTEMPTY' && code !== 'EEXIST') break
      await sleep(40 * (attempt + 1))
    }
  }
  throw failure('io', `cannot move session directory: ${String(lastError)}`, { from, to }, lastError)
}

/**
 * The workspace members that must be passed to `deleteSession`. A subagent or
 * side conversation is removed by its creator's deletion, so calling the
 * registry for it separately would fail after the creator was deleted.
 * Ordinary forks keep their own history and remain deletion roots.
 * @param {object} workspace - the selected workspace entity.
 * @returns {string[]} deletion roots in workspace order, without duplicates.
 */
function workspaceDeletionRoots(workspace) {
  const ids = Array.isArray(workspace?.sessionIds)
    ? [...new Set(workspace.sessionIds.filter(id => typeof id === 'string' && id !== ''))]
    : []
  const members = new Set(ids)
  const headers = typeof workspace?.getSessionHeaders === 'function' ? workspace.getSessionHeaders() : []
  const byId = new Map()
  for (const header of Array.isArray(headers) ? headers : []) {
    if (header !== null && typeof header === 'object' && typeof header.id === 'string') byId.set(header.id, header)
  }
  const childrenByParent = new Map()
  const roots = []
  for (const id of ids) {
    const header = byId.get(id)
    const hasParent = header !== undefined
      && (header.origin === 'subagent' || header.origin === 'side')
      && typeof header.parentSession === 'string'
      && header.parentSession !== id
      && members.has(header.parentSession)
    if (hasParent) {
      const list = childrenByParent.get(header.parentSession)
      if (list === undefined) childrenByParent.set(header.parentSession, [id])
      else list.push(id)
    } else {
      roots.push(id)
    }
  }
  // Mark every member reachable from normal roots; any leftover member belongs
  // to a parent cycle and is promoted to a root so nothing is silently skipped.
  const covered = new Set()
  const mark = (start) => {
    const queue = [start]
    covered.add(start)
    for (let head = 0; head < queue.length; head += 1) {
      const kids = childrenByParent.get(queue[head])
      if (kids === undefined) continue
      for (const kid of kids) {
        if (!covered.has(kid)) {
          covered.add(kid)
          queue.push(kid)
        }
      }
    }
  }
  for (const root of roots) mark(root)
  for (const id of ids) {
    if (!covered.has(id)) {
      roots.push(id)
      mark(id)
    }
  }
  return roots
}

/**
 * Whether a recorded project path is an existing directory that a workspace
 * can be created for. Relative paths, files and missing directories are false.
 * @param {unknown} path - candidate directory path.
 * @returns {Promise<boolean>} whether the directory exists.
 */
async function isExistingDirectory(path) {
  if (typeof path !== 'string' || path === '' || !isAbsolute(path)) return false
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Whether a removed workspace can be recreated from its recorded main folder.
 * @param {object} ctx - plugin context.
 * @param {string} path - recorded main folder of the removed workspace.
 * @returns {Promise<boolean>} whether the registry can create a workspace there.
 */
async function canRecreateWorkspace(ctx, path) {
  const registry = registryOf(ctx)
  return typeof registry?.create === 'function' && isExistingDirectory(path)
}

/**
 * Create the session-delete service.
 * @param {object} ctx - plugin context (real Cordis context or a test double).
 * @param {object} [config] - reserved configuration (accepted, ignored in this release).
 * @param {{ home?: string, logger?: object, moveDirectory?: Function, version?: string }} [options]
 *   - overrides for tests; `version` is the single version source stamped into audited records.
 * @returns {object} service API.
 */
function createSessionDeleteService(ctx, config = {}, options = {}) {
  void config
  const home = options.home ?? resolveHome()
  const version = options.version ?? '0.0.0'
  const logger = options.logger ?? (typeof ctx.get === 'function' ? ctx.get('logger') : ctx.logger)
    ?? console
  const moveDirectory = options.moveDirectory ?? moveDirectoryWithRetry

  const root = join(home, 'plugin-data', PLUGIN_DIR_NAME)
  const trashDir = join(root, 'trash')
  const journalDir = join(root, 'journal')
  const auditDir = join(root, 'audit')

  const journal = createJournalStore({ dir: journalDir, logger })
  const trash = createTrashStore({ dir: trashDir, logger })
  const audit = createAuditLog({ dir: auditDir, version, logger })

  let activeOperation = false
  const busySessions = new Set()
  /** Parsed trash-entry headers, keyed by path + size + mtime. */
  const headerCache = new Map()
  let initPromise
  /** Set once the owning fiber is torn down; a deferred init must then no-op. */
  let disposed = false

  async function withLock(run) {
    if (activeOperation) {
      throw failure('busy', 'another session operation is already running')
    }
    activeOperation = true
    try {
      return await run()
    } finally {
      activeOperation = false
    }
  }

  /**
   * Record one completed step in memory.
   *
   * The journal used to be rewritten (temp file + fsync + rename) after every
   * single step, so trashing a family of N sessions cost 2N+3 atomic writes.
   * Steps are now buffered and flushed by settle() at each phase boundary.
   * Replay only ever reads a record whose phase is durable, and rollback after a
   * failure flushes first — see settle().
   * @param {object} operation - operation record (mutated).
   * @param {object} step - step descriptor.
   */
  function recordStep(operation, step) {
    operation.steps.push({ ...step, state: 'done', at: Date.now() })
  }

  /**
   * Make the in-memory record durable: one atomic write for the whole phase.
   * @param {object} operation - operation record.
   * @param {string} phase - phase name to store alongside the steps.
   * @returns {Promise<void>} resolution after the write.
   */
  async function settle(operation, phase) {
    operation.phase = phase
    await journal.update(operation)
  }

  async function readHeaderFromEntry(entryId) {
    const directory = trash.entryDir(entryId)
    let names
    try {
      names = await readdir(directory)
    } catch {
      return undefined
    }
    const logName = names.find(name => SESSION_LOG_FILE.test(name))
    if (logName === undefined) return undefined
    const path = join(directory, logName)
    let stats
    try {
      stats = await stat(path)
    } catch {
      return undefined
    }
    // One listing read per entry per process lifetime: listTrash asked for the
    // same header twice per row (reconcile adoption, then project resolution).
    // Keyed on size+mtime so a recycled entry id cannot serve a stale header.
    // A header that could not be read is cached too: `has` distinguishes that
    // negative result from a miss, so an unreadable log costs one parse.
    const key = `${path}|${stats.size}|${stats.mtimeMs}`
    if (headerCache.has(key)) return headerCache.get(key)
    const header = await parseHeaderLine(path)
    headerCache.set(key, header)
    return header
  }

  async function parseHeaderLine(path) {
    const line = path.endsWith('.zstd') ? await readCompressedFirstLine(path) : await readFirstLine(path)
    if (line === undefined || line === '') return undefined
    try {
      const parsed = JSON.parse(line)
      if (parsed === null || typeof parsed !== 'object' || parsed.type !== 'session') return undefined
      return typeof parsed.id === 'string' ? parsed : undefined
    } catch {
      return undefined
    }
  }

  /**
   * Workspace title and main folder saved with a trashed entry. Entries
   * written before the snapshot existed fall back to the moved log's cwd.
   * Must run while the entry directory is still in the trash.
   * @param {object} entry - trash manifest row.
   * @returns {Promise<{ title: string, path: string }>} original project info.
   */
  async function originalWorkspaceOf(entry) {
    let path = typeof entry.workspacePath === 'string' ? entry.workspacePath : ''
    let title = typeof entry.workspaceTitle === 'string' ? entry.workspaceTitle.trim() : ''
    if (path === '') {
      const header = await readHeaderFromEntry(entry.entryId)
      if (typeof header?.cwd === 'string' && header.cwd !== '') path = header.cwd
    }
    if (title === '' && path !== '') title = projectTitleFromPath(path)
    return { title, path }
  }

  /**
   * Resolve the project shown above a trash entry. The authoritative path
   * comes from the live workspace record, or the moved session's own header
   * when the workspace was deleted. No path is guessed from the lossy projectDir.
   */
  async function projectInfoForEntry(entry) {
    let workspace
    if (typeof entry.workspaceId === 'string' && entry.workspaceId !== '') {
      try {
        workspace = workspaceById(ctx, entry.workspaceId)
      } catch {
        // A registry read failure falls back to the session header below.
      }
    }
    let path = workspaceDirectory(ctx, workspace)
    const title = typeof workspace?.title === 'string' && workspace.title.trim() !== '' ? workspace.title : ''
    if (path === '') {
      const header = await readHeaderFromEntry(entry.entryId)
      if (typeof header?.cwd === 'string' && header.cwd !== '') path = header.cwd
    }
    if (path !== '') {
      return {
        projectKey: projectKeyForPath(path),
        projectName: title || projectTitleFromPath(path),
        projectPath: path,
      }
    }
    return {
      projectKey: projectKeyWithoutPath(entry.projectDir),
      projectName: projectTitleWithoutPath(entry.projectDir),
      projectPath: '',
    }
  }

  /** Every header visible to this process: live sessions first, then stored snapshots. */
  async function collectHeaders() {
    const headers = new Map()
    const sessions = sessionsOf(ctx)
    if (sessions !== undefined && typeof sessions.list === 'function') {
      try {
        for (const session of sessions.list()) {
          const header = session?.header
          if (header !== undefined && typeof header.id === 'string') headers.set(header.id, header)
        }
      } catch {
        // A failing live list is not fatal; persistence still contributes.
      }
    }
    // Fast path: the unified session query keeps every stored header indexed,
    // so listing headers through it avoids asking persistence to scan and
    // decompress every session log. Fall back to persistence.list() when the
    // service is absent, fails, or yields nothing.
    const sessionQuery = serviceOf(ctx, 'sessionQuery')
    if (sessionQuery !== undefined && typeof sessionQuery.listSessions === 'function') {
      try {
        const records = await sessionQuery.listSessions()
        for (const record of records ?? []) {
          const header = record?.header
          if (header !== undefined && typeof header.id === 'string' && !headers.has(header.id)) {
            headers.set(header.id, header)
          }
        }
        if (headers.size > 0) return headers
      } catch {
        // Query unavailable or failed: fall through to the persistence scan.
      }
    }
    const persistence = persistenceOf(ctx)
    if (persistence !== undefined && typeof persistence.list === 'function') {
      let snapshots
      try {
        snapshots = await persistence.list()
      } catch (error) {
        throw failure('io', `cannot list stored sessions: ${String(error)}`, undefined, error)
      }
      for (const snapshot of snapshots ?? []) {
        const header = snapshot?.header
        if (header !== undefined && typeof header.id === 'string' && !headers.has(header.id)) {
          headers.set(header.id, header)
        }
      }
    }
    return headers
  }

  async function snapshotOf(sessionId) {
    const persistence = persistenceOf(ctx)
    if (persistence === undefined) return undefined
    try {
      if (typeof persistence.stat === 'function') {
        return await persistence.stat(sessionId)
      }
      if (typeof persistence.list === 'function') {
        const snapshots = await persistence.list()
        return snapshots.find(snapshot => snapshot?.header?.id === sessionId)
      }
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return undefined
      throw failure('io', `cannot read session storage: ${String(error)}`, { sessionId }, error)
    }
    return undefined
  }

  /** The session plus every `subagent` or `side` descendant, transitively. */
  function lineageOf(headers, rootId) {
    const childrenByParent = new Map()
    for (const header of headers.values()) {
      if (header.origin !== 'subagent' && header.origin !== 'side') continue
      if (typeof header.parentSession !== 'string') continue
      const list = childrenByParent.get(header.parentSession)
      if (list === undefined) childrenByParent.set(header.parentSession, [header.id])
      else list.push(header.id)
    }
    const lineage = [rootId]
    const seen = new Set([rootId])
    const queue = [rootId]
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head]
      for (const child of childrenByParent.get(current) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        lineage.push(child)
        queue.push(child)
      }
    }
    return lineage
  }

  async function assertDirectoryContained(directory, rootReal) {
    const resolvedRoot = rootReal ?? await realpath(sessionsRoot(home)).catch(() => sessionsRoot(home))
    const directoryReal = await realpath(directory).catch(() => directory)
    if (!isInside(resolvedRoot, directoryReal)) {
      throw failure('path-refused', 'the session directory resolves outside the sessions root', { directory })
    }
  }

  /**
   * Compute a delete plan: lineage, activity refusal, validated directories,
   * and byte estimates. Throws a public failure when the operation cannot run.
   */
  async function planFor(sessionId) {
    if (!isSessionId(sessionId)) throw failure('bad-request', 'invalid session id')
    const headers = await collectHeaders()
    const rootHeader = headers.get(sessionId) ?? (await snapshotOf(sessionId))?.header
    if (rootHeader === undefined || rootHeader === null) {
      throw failure('not-found', 'the session is unknown', { sessionId })
    }
    headers.set(sessionId, rootHeader)

    const lineage = lineageOf(headers, sessionId)

    const checks = await Promise.all(lineage.map(async id => ({ id, activity: await sessionActivity(ctx, id) })))
    const active = []
    for (const { id, activity } of checks) {
      if (activity.length > 0) {
        active.push({
          sessionId: id,
          activity: activity.map(entry => (typeof entry?.kind === 'string' ? entry.kind : 'unknown')),
        })
      }
    }
    if (active.length > 0) {
      const onlyRoot = active.every(entry => entry.sessionId === sessionId)
      throw failure(
        onlyRoot ? 'live' : 'family-protected',
        onlyRoot
          ? 'the session still has running work'
          : 'a child session in this family still has running work',
        { sessionId, active },
      )
    }

    const targets = []
    let totalBytes = 0
    const rootReal = await realpath(sessionsRoot(home)).catch(() => sessionsRoot(home))
    for (const id of lineage) {
      const snapshot = await snapshotOf(id)
      if (snapshot === undefined) {
        throw failure('not-materialized', 'a session in this family has no durable log', { sessionId: id })
      }
      const directory = resolveSessionDirectory(home, id, snapshot)
      await assertDirectoryContained(directory, rootReal)
      if (!(await hasSessionLog(directory))) {
        throw failure('not-materialized', 'the session directory holds no session log', { sessionId: id })
      }
      const stats = await directoryStats(directory)
      totalBytes += stats.bytes
      targets.push({
        sessionId: id,
        directory,
        bytes: stats.bytes,
        files: stats.files,
        header: headers.get(id) ?? snapshot.header ?? {},
      })
    }

    return {
      sessionId,
      targets,
      lineage,
      descendants: lineage.slice(1),
      totalBytes,
    }
  }

  async function undoStep(step) {
    const undo = step.undo
    if (undo === undefined || undo === null || undo.type === 'none') return
    switch (undo.type) {
      case 'move-back': {
        if (!(await pathExists(undo.from))) {
          if (await pathExists(undo.to)) return
          throw new Error('rollback: neither the trash entry nor the original directory exists')
        }
        if (await pathExists(undo.to)) throw new Error('rollback: the original directory already exists')
        await moveDirectory(undo.from, undo.to)
        return
      }
      case 'move-to-trash': {
        if (!(await pathExists(undo.from))) return
        if (await pathExists(undo.to)) throw new Error('rollback: the trash entry already exists')
        await moveDirectory(undo.from, undo.to)
        return
      }
      case 'attach-workspace': {
        const workspace = workspaceById(ctx, undo.workspaceId)
        if (workspace !== undefined && typeof workspace.attachSession === 'function') {
          await workspace.attachSession(step.target)
        }
        return
      }
      case 'detach-workspace': {
        const workspace = workspaceById(ctx, undo.workspaceId)
        if (workspace !== undefined && typeof workspace.detachSession === 'function') {
          await workspace.detachSession(step.target)
        }
        return
      }
      case 'reannounce': {
        await reopenWriteHandle(ctx, step.target)
        await emitAdded(ctx, step.target)
        return
      }
      case 'manifest-remove': {
        await trash.remove(undo.entryId)
        return
      }
      case 'manifest-add': {
        await trash.add(undo.entry)
        return
      }
      default:
        throw new Error(`rollback: unknown undo type ${String(undo.type)}`)
    }
  }

  async function rollback(operation) {
    const failures = []
    for (let index = operation.steps.length - 1; index >= 0; index -= 1) {
      const step = operation.steps[index]
      if (step.state !== 'done') continue
      try {
        await undoStep(step)
      } catch (error) {
        failures.push({ step: step.key, target: step.target, error: String(error) })
        logger.warn?.(`rollback step "${step.key}" failed: ${String(error)}`)
      }
    }
    return failures
  }

  async function executeTarget(operation, target, entries) {
    const sessionId = target.sessionId
    const workspace = workspaceOf(ctx, sessionId)
    if (workspace !== undefined) {
      await workspace.detachSession(sessionId)
      await recordStep(operation, {
        key: 'detach-workspace',
        target: sessionId,
        undo: { type: 'attach-workspace', workspaceId: workspace.id },
      })
    }

    const eviction = await evictSession(ctx, sessionId)
    if (eviction === 'unavailable') {
      throw failure('live', 'the live session cannot be evicted safely; nothing was deleted', { sessionId })
    }
    if (eviction === 'evicted') {
      await recordStep(operation, {
        key: 'evict-live',
        target: sessionId,
        undo: { type: 'reannounce' },
      })
    }

    const entryId = newEntryId()
    const destination = trash.entryDir(entryId)
    await mkdir(dirname(destination), { recursive: true })
    await moveDirectory(target.directory, destination)
    await recordStep(operation, {
      key: 'move-directory',
      target: sessionId,
      undo: { type: 'move-back', from: destination, to: target.directory },
    })

    const entry = {
      entryId,
      sessionId,
      operationId: operation.operationId,
      projectDir: basename(dirname(target.directory)),
      sessionDirName: basename(target.directory),
      workspaceId: workspace?.id ?? null,
      workspaceTitle: typeof workspace?.title === 'string' ? workspace.title : '',
      workspacePath: workspaceDirectory(ctx, workspace),
      sizeBytes: target.bytes,
      deletedAt: Date.now(),
      parentSessionId: target.header?.parentSession ?? null,
      sessionOrigin: typeof target.header?.origin === 'string' ? target.header.origin : 'user',
      origin: 'user',
      title: operation.targets.find(row => row.sessionId === sessionId)?.title ?? '',
    }
    try {
      await trash.add(entry)
    } catch (error) {
      throw failure('io', `cannot record the trash entry: ${String(error)}`, { sessionId }, error)
    }
    await recordStep(operation, {
      key: 'manifest-add',
      target: sessionId,
      undo: { type: 'manifest-remove', entryId },
    })

    const row = operation.targets.find(item => item.sessionId === sessionId)
    if (row !== undefined) {
      row.entryId = entryId
      await settle(operation, operation.phase)
    }
    entries.push(entry)
  }

  /**
   * Move a session family to the trash.
   * @param {{ sessionId: string, operationId?: string, title?: string }} input - request.
   * @returns {Promise<{ operationId: string, entries: object[], totalBytes: number, descendants: string[] }>} outcome.
   */
  async function trashSession({ sessionId, operationId, title } = {}) {
    return withLock(async () => {
      const plan = await planFor(sessionId)
      for (const target of plan.targets) {
        if (busySessions.has(target.sessionId)) {
          throw failure('in-flight', 'a session in this batch is already being processed', { sessionId: target.sessionId })
        }
      }
      for (const target of plan.targets) busySessions.add(target.sessionId)
      const resolvedOperationId = isOperationId(operationId) ? operationId : newOperationId()
      let operation
      try {
        operation = await journal.begin({
          operationId: resolvedOperationId,
          kind: 'trash',
          phase: 'planned',
          targets: plan.targets.map(target => ({
            sessionId: target.sessionId,
            directory: target.directory,
            bytes: target.bytes,
            files: target.files,
            entryId: null,
            title: target.sessionId === sessionId ? (title ?? '') : '',
          })),
        })
        await settle(operation, 'executing')

        const entries = []
        for (const target of plan.targets) {
          await executeTarget(operation, target, entries)
        }

        await settle(operation, 'verifying')
        for (const target of plan.targets) {
          if (await pathExists(target.directory)) {
            throw failure('io', 'verification failed: the session directory still exists', { sessionId: target.sessionId })
          }
        }
        for (const entry of entries) {
          if (!(await pathExists(trash.entryDir(entry.entryId)))) {
            throw failure('io', 'verification failed: the trash entry is missing', { entryId: entry.entryId })
          }
        }

        await settle(operation, 'committed')
        await journal.markDone(operation.operationId)

        for (const target of plan.targets) emitRemoved(ctx, target.sessionId)
        await audit.append({
          op: operation.operationId,
          action: 'trash',
          ok: true,
          sessions: plan.targets.map(target => target.sessionId),
          entries: entries.map(entry => entry.entryId),
          bytes: plan.totalBytes,
          actor: 'user',
        })

        return {
          operationId: operation.operationId,
          entries,
          totalBytes: plan.totalBytes,
          descendants: plan.descendants,
        }
      } catch (error) {
        const publicError = toPublicError(error)
        if (operation !== undefined) {
          operation.error = { code: publicError.code, message: publicError.message }
          // Flush the steps taken so far before replaying them, or rollback
          // would undo only what an earlier phase already persisted.
          await settle(operation, operation.phase).catch(() => {})
          const failures = await rollback(operation)
          await journal.markRolledBack(operation.operationId).catch(() => {})
          if (failures.length > 0) {
            publicError.details = { ...(publicError.details ?? {}), rollbackFailures: failures }
          }
          await audit.append({
            op: operation.operationId,
            action: 'trash',
            ok: false,
            code: publicError.code,
            sessions: plan.targets.map(target => target.sessionId),
            rollbackFailures: failures.length,
          })
        }
        throw publicError
      } finally {
        for (const target of plan.targets) busySessions.delete(target.sessionId)
      }
    })
  }

  function findWorkspaceByPath(path) {
    if (typeof path !== 'string' || path === '') return undefined
    const registry = registryOf(ctx)
    if (typeof registry?.list !== 'function') return undefined
    try {
      const wantedKey = projectKeyForPath(path)
      return registry.list().find((candidate) => {
        const candidatePath = workspaceDirectory(ctx, candidate)
        return candidatePath !== '' && projectKeyForPath(candidatePath) === wantedKey
      })
    } catch {
      return undefined
    }
  }

  /**
   * Restore trash entries to their original session directories.
   * Must be called while holding the operation lock.
   */
  async function restoreEntriesLocked(entryIds) {
    const wanted = Array.isArray(entryIds) ? [...new Set(entryIds)] : []
    if (wanted.length === 0) throw failure('bad-request', 'no trash entries were named')
    const manifest = await trash.list()
    const byId = new Map(manifest.map(item => [item.entryId, item]))
    const selected = []
    for (const entryId of wanted) {
      if (!isEntryId(entryId)) throw failure('bad-request', 'invalid trash entry id', { entryId })
      const entry = byId.get(entryId)
      if (entry === undefined) throw failure('not-found', 'trash entry not found', { entryId })
      selected.push(entry)
    }
    const entries = expandTrashFamilies(manifest, selected)

    const operation = await journal.begin({
      operationId: newOperationId(),
      kind: 'restore',
      phase: 'executing',
      targets: entries.map(entry => ({
        sessionId: entry.sessionId,
        entryId: entry.entryId,
        workspaceId: entry.workspaceId ?? null,
      })),
    })
    try {
      const removed = []
      const restored = []
      for (const entry of entries) {
        if (entry.unreadable === true) {
          throw failure('unreadable', 'this trash entry was recovered without its original path', { entryId: entry.entryId })
        }
        const entryDirectory = trash.entryDir(entry.entryId)
        if (!(await pathExists(entryDirectory))) {
          throw failure('not-found', 'the trash entry directory is missing', { entryId: entry.entryId })
        }
        if (typeof entry.projectDir !== 'string' || entry.projectDir === ''
          || typeof entry.sessionDirName !== 'string' || entry.sessionDirName === '') {
          throw failure('path-refused', 'the trash entry has no restorable path', { entryId: entry.entryId })
        }
        if (entry.projectDir.includes('/') || entry.projectDir.includes('\\')
          || entry.sessionDirName.includes('/') || entry.sessionDirName.includes('\\')) {
          throw failure('path-refused', 'the trash entry path is not a single segment', { entryId: entry.entryId })
        }
        const target = join(sessionsRoot(home), entry.projectDir, entry.sessionDirName)
        if (!isInside(sessionsRoot(home), target)) {
          throw failure('path-refused', 'the restore target is outside the sessions root', { entryId: entry.entryId })
        }
        if (await pathExists(target)) {
          throw failure('path-refused', 'the restore target already exists', { entryId: entry.entryId, target })
        }
        const hadWorkspace = typeof entry.workspaceId === 'string' && entry.workspaceId !== ''
        let workspace
        if (hadWorkspace) {
          try {
            workspace = workspaceById(ctx, entry.workspaceId)
          } catch {
            workspace = undefined
          }
        }
        // Read legacy fallback fields before the entry leaves the trash.
        const originalWorkspace = hadWorkspace && workspace === undefined
          ? await originalWorkspaceOf(entry)
          : { title: '', path: '' }
        // A recreated workspace has a new id; match by normalized path so
        // subsequent restores attach silently instead of re-prompting.
        if (hadWorkspace && workspace === undefined) {
          workspace = findWorkspaceByPath(originalWorkspace.path)
        }
        const canRecreate = hadWorkspace && workspace === undefined
          ? await canRecreateWorkspace(ctx, originalWorkspace.path)
          : false
        await mkdir(dirname(target), { recursive: true })
        await moveDirectory(entryDirectory, target)
        recordStep(operation, {
          key: 'restore-directory',
          target: entry.sessionId,
          undo: { type: 'move-to-trash', from: target, to: entryDirectory },
        })
        await settle(operation, operation.phase)

        let workspaceStatus = { status: 'none' }
        if (hadWorkspace) {
          if (workspace === undefined) {
            workspaceStatus = {
              status: 'missing',
              workspaceId: entry.workspaceId,
              title: originalWorkspace.title,
              path: originalWorkspace.path,
              canRecreate,
            }
          } else {
            try {
              await workspace.attachSession(entry.sessionId)
              const attachedId = typeof workspace.id === 'string' && workspace.id !== '' ? workspace.id : entry.workspaceId
              recordStep(operation, {
                key: 'attach-workspace',
                target: entry.sessionId,
                undo: { type: 'detach-workspace', workspaceId: attachedId },
              })
              await settle(operation, operation.phase)
              workspaceStatus = {
                status: 'attached',
                workspaceId: attachedId,
              }
            } catch (error) {
              logger.warn?.(`restore: re-attaching workspace failed: ${String(error)}`)
              workspaceStatus = {
                status: 'failed',
                workspaceId: typeof workspace.id === 'string' && workspace.id !== '' ? workspace.id : entry.workspaceId,
                title: typeof workspace.title === 'string' && workspace.title.trim() !== ''
                  ? workspace.title
                  : originalWorkspace.title,
                path: workspaceDirectory(ctx, workspace) || originalWorkspace.path,
                canRecreate: false,
              }
            }
          }
        }

        removed.push(entry.entryId)
        recordStep(operation, {
          key: 'manifest-remove',
          target: entry.sessionId,
          undo: { type: 'manifest-add', entry },
        })
        await emitAdded(ctx, entry.sessionId)
        restored.push({ entryId: entry.entryId, sessionId: entry.sessionId, workspace: workspaceStatus })
      }
      await trash.removeMany(removed)

      await settle(operation, 'verifying')
      const verified = await Promise.all(entries.map(async (entry) => ({
        entry,
        exists: await pathExists(join(sessionsRoot(home), entry.projectDir, entry.sessionDirName)),
      })))
      const missing = verified.find(item => !item.exists)
      if (missing !== undefined) {
        throw failure('io', 'verification failed: the restored directory is missing', { entryId: missing.entry.entryId })
      }

      await settle(operation, 'committed')
      await journal.markDone(operation.operationId)
      const workspaceIssues = restored
        .filter(item => item.workspace?.status === 'missing' || item.workspace?.status === 'failed')
        .map(item => ({ sessionId: item.sessionId, status: item.workspace.status, workspaceId: item.workspace.workspaceId }))
      await audit.append({
        op: operation.operationId,
        action: 'restore',
        ok: workspaceIssues.length === 0,
        sessions: entries.map(entry => entry.sessionId),
        ...(workspaceIssues.length > 0 ? { workspaceIssues } : {}),
        actor: 'user',
      })
      return {
        operationId: operation.operationId,
        restored,
      }
    } catch (error) {
      const publicError = toPublicError(error)
      operation.error = { code: publicError.code, message: publicError.message }
      await settle(operation, operation.phase).catch(() => {})
      const failures = await rollback(operation)
      await journal.markRolledBack(operation.operationId).catch(() => {})
      if (failures.length > 0) {
        publicError.details = { ...(publicError.details ?? {}), rollbackFailures: failures }
      }
      await audit.append({
        op: operation.operationId,
        action: 'restore',
        ok: false,
        code: publicError.code,
        sessions: entries.map(entry => entry.sessionId),
        rollbackFailures: failures.length,
        actor: 'user',
      })
      throw publicError
    }
  }

  /**
   * Restore one or more trash entries.
   * @param {{ entryIds: string[] }} input - entries to restore.
   * @returns {Promise<object>} outcome.
   */
  async function restoreEntries({ entryIds } = {}) {
    return withLock(() => restoreEntriesLocked(entryIds))
  }

  /**
   * Attach an already restored session to its original workspace. When the
   * workspace registration was deleted, recreate it from the recorded main
   * folder if that folder still exists on disk.
   * @param {{ sessionId: string, workspaceId?: string, path?: string, title?: string }} input - restored session and original project info.
   * @returns {Promise<{ workspace: { id: string, title: string, path: string } }>} attached workspace.
   */
  async function reattachWorkspace({ sessionId, workspaceId, path, title } = {}) {
    if (!isSessionId(sessionId)) throw failure('bad-request', 'invalid session id')
    return withLock(async () => {
      let workspace
      if (typeof workspaceId === 'string' && workspaceId !== '') {
        try {
          workspace = workspaceById(ctx, workspaceId)
        } catch {
          workspace = undefined
        }
      }
      const registry = registryOf(ctx)
      if (workspace === undefined) workspace = findWorkspaceByPath(path)
      if (workspace === undefined) {
        if (!(await isExistingDirectory(path))) {
          throw failure('project-folder-missing', 'the original project folder no longer exists', { sessionId, path })
        }
        if (registry === undefined || typeof registry.create !== 'function') {
          throw failure('workspace-unavailable', 'the host workspace service cannot create a workspace', { sessionId })
        }
        try {
          workspace = await registry.create(
            path,
            typeof title === 'string' && title.trim() !== '' ? title.trim() : undefined,
          )
        } catch (error) {
          throw failure('workspace-unavailable', `cannot recreate the project workspace: ${String(error)}`, { sessionId, path }, error)
        }
      }
      if (workspace === undefined || typeof workspace.attachSession !== 'function') {
        throw failure('workspace-unavailable', 'the project workspace cannot accept the session', { sessionId })
      }
      let owner
      try {
        owner = workspaceOf(ctx, sessionId)
      } catch {
        owner = undefined
      }
      if (owner !== undefined && owner.id !== workspace.id) {
        throw failure('session-owned', 'the session already belongs to another workspace', {
          sessionId, workspaceId: owner.id,
        })
      }
      try {
        await workspace.attachSession(sessionId)
      } catch (error) {
        throw failure('workspace-unavailable', `cannot attach the restored session: ${String(error)}`, { sessionId }, error)
      }
      return {
        workspace: {
          id: typeof workspace.id === 'string' ? workspace.id : (typeof workspaceId === 'string' ? workspaceId : ''),
          title: typeof workspace.title === 'string' ? workspace.title : '',
          path: workspaceDirectory(ctx, workspace) || (typeof path === 'string' ? path : ''),
        },
      }
    })
  }

  /**
   * Undo one completed trash operation.
   * @param {{ operationId: string }} input - operation to undo.
   * @returns {Promise<object>} outcome.
   */
  async function undoOperation({ operationId } = {}) {
    if (!isOperationId(operationId)) throw failure('bad-request', 'invalid operation id')
    let operation
    try {
      operation = await journal.read(operationId)
    } catch (error) {
      throw failure('not-found', 'operation not found', { operationId }, error)
    }
    if (operation.kind !== 'trash') {
      throw failure('bad-request', 'only a trash operation can be undone', { operationId })
    }
    return withLock(async () => {
      const manifest = await trash.list()
      const presentIds = new Set(manifest.map(entry => entry.entryId))
      const entryIds = (operation.targets ?? [])
        .map(target => target.entryId)
        .filter(entryId => typeof entryId === 'string' && presentIds.has(entryId))
      if (entryIds.length === 0) {
        throw failure('not-found', 'nothing is left to restore for this operation', { operationId })
      }
      return restoreEntriesLocked(entryIds)
    })
  }

  /**
   * Permanently remove trash entries. Irreversible.
   * @param {{ entryIds?: string[], all?: boolean }} input - entries to purge.
   * @returns {Promise<{ purged: number, freedBytes: number, operationId: string }>} outcome.
   */
  async function purgeEntries({ entryIds, all } = {}) {
    return withLock(async () => {
      const manifest = await trash.list()
      let entries
      if (all === true) {
        entries = manifest
      } else {
        const wanted = Array.isArray(entryIds) ? [...new Set(entryIds)] : []
        if (wanted.length === 0) throw failure('bad-request', 'no trash entries were named')
        const wantedIds = new Set(wanted)
        const selected = manifest.filter(entry => wantedIds.has(entry.entryId))
        const present = new Set(selected.map(entry => entry.entryId))
        const missing = wanted.filter(entryId => !present.has(entryId))
        if (missing.length > 0) throw failure('not-found', 'trash entry not found', { entryIds: missing })
        entries = expandTrashFamilies(manifest, selected)
      }
      if (entries.length === 0) {
        return { purged: 0, freedBytes: 0, operationId: null }
      }

      const operation = await journal.begin({
        operationId: newOperationId(),
        kind: 'purge',
        phase: 'executing',
        targets: entries.map(entry => ({
          entryId: entry.entryId,
          sessionId: entry.sessionId,
          bytes: entry.sizeBytes,
        })),
      })
      try {
        let freedBytes = 0
        const removed = []
        for (const entry of entries) {
          const directory = trash.entryDir(entry.entryId)
          if (await pathExists(directory)) {
            await rm(directory, { recursive: true, force: true })
            freedBytes += entry.sizeBytes
          }
          recordStep(operation, {
            key: 'remove-directory',
            target: entry.sessionId,
            undo: { type: 'none' },
          })
          removed.push(entry.entryId)
          recordStep(operation, {
            key: 'manifest-remove',
            target: entry.sessionId,
            undo: { type: 'manifest-add', entry },
          })
        }
        await trash.removeMany(removed)

        await settle(operation, 'verifying')
        const leftovers = await Promise.all(entries.map(async (entry) => ({
          entry,
          exists: await pathExists(trash.entryDir(entry.entryId)),
        })))
        const remaining = leftovers.find(item => item.exists)
        if (remaining !== undefined) {
          throw failure('io', 'verification failed: the trash entry still exists', { entryId: remaining.entry.entryId })
        }

        await settle(operation, 'committed')
        await journal.markDone(operation.operationId)
        await audit.append({
          op: operation.operationId,
          action: 'purge',
          ok: true,
          sessions: entries.map(entry => entry.sessionId),
          bytes: freedBytes,
          actor: 'user',
        })
        return { purged: entries.length, freedBytes, operationId: operation.operationId }
      } catch (error) {
        const publicError = toPublicError(error)
        operation.error = { code: publicError.code, message: publicError.message }
        await settle(operation, operation.phase).catch(() => {})
        await audit.append({
          op: operation.operationId,
          action: 'purge',
          ok: false,
          code: publicError.code,
          sessions: entries.map(entry => entry.sessionId),
          actor: 'user',
        })
        // Purge cannot be rolled back; the unfinished journal lets the next
        // startup finish removing whatever is left.
        throw publicError
      }
    })
  }

  /**
   * Permanently delete every session accounted to one workspace. The workspace
   * registration, its environments/settings, and all project files are left
   * untouched. Each registry deletion removes its root and subagent/side
   * descendants; failures are reported per root so a partial result is never
   * presented as complete.
   * @param {{ workspaceId?: string }} input - selected workspace.
   * @returns {Promise<object>} deleted/remaining counts, deleted ids, and failed roots.
   */
  async function deleteWorkspaceSessions({ workspaceId } = {}) {
    if (typeof workspaceId !== 'string' || workspaceId === '') {
      throw failure('bad-request', 'workspaceId is required')
    }
    return withLock(async () => {
      const registry = registryOf(ctx)
      if (registry === undefined || typeof registry.get !== 'function') {
        throw failure('delete-unsupported', 'the workspace registry is unavailable')
      }
      const workspace = registry.get(workspaceId)
      if (workspace === undefined || workspace === null) {
        throw failure('workspace-not-found', 'workspace not found', { workspaceId })
      }
      if (typeof registry.deleteSession !== 'function') {
        throw failure('delete-unsupported', 'this host cannot permanently delete sessions')
      }

      const deleted = []
      const failed = []
      const roots = workspaceDeletionRoots(workspace)
      const activityChecks = typeof ctx.waterfall === 'function'
        ? await Promise.all(roots.map(async (rootId) => {
          try {
            return { rootId, activity: await sessionActivity(ctx, rootId), error: null }
          } catch (error) {
            return { rootId, activity: null, error }
          }
        }))
        : roots.map(rootId => ({ rootId, activity: [], error: null }))

      for (const { rootId, activity, error } of activityChecks) {
        let evicted = false
        try {
          if (error !== null) throw error
          if (activity.length > 0) {
            throw failure('live', 'the session still has running work', { sessionId: rootId })
          }
          // Recent idle chats can hold an open write handle / live entry on Windows.
          // Release it just like trashSession() does before calling deleteSession().
          const eviction = await evictSession(ctx, rootId)
          evicted = eviction === 'evicted'
          let removed
          let lastError
          for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
              removed = await registry.deleteSession(rootId)
              lastError = undefined
              break
            } catch (deleteErr) {
              lastError = deleteErr
              const code = deleteErr !== null && typeof deleteErr === 'object' ? deleteErr.code : undefined
              if (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES') break
              await sleep(80 * (attempt + 1))
            }
          }
          if (lastError !== undefined) throw lastError
          if (Array.isArray(removed)) deleted.push(...removed)
          else deleted.push(rootId)
        } catch (err) {
          if (evicted) await reopenWriteHandle(ctx, rootId).catch(() => {})
          const publicError = toPublicError(err)
          failed.push({ sessionId: rootId, code: publicError.code, message: publicError.message })
        }
      }

      const deletedSessionIds = [...new Set(deleted)]
      for (const sessionId of deletedSessionIds) emitRemoved(ctx, sessionId)
      const latestWorkspace = registry.get(workspaceId)
      const remaining = Array.isArray(latestWorkspace?.sessionIds)
        ? latestWorkspace.sessionIds.length
        : failed.length
      const operationId = newOperationId()
      await audit.append({
        op: operationId,
        action: 'delete-workspace-sessions',
        ok: failed.length === 0,
        workspaceId,
        sessions: deletedSessionIds,
        failed: failed.length,
        ...(failed.length > 0 ? { failures: failed } : {}),
        actor: 'user',
      })
      return { workspaceId, operationId, deleted: deletedSessionIds.length, remaining, deletedSessionIds, failed }
    })
  }

  /**
   * Non-mutating estimate for the confirmation dialog.
   * @param {{ sessionId: string }} input - session to measure.
   * @returns {Promise<object>} envelope with plan summary or a refusal.
   */
  async function estimate({ sessionId } = {}) {
    try {
      const plan = await planFor(sessionId)
      return {
        ok: true,
        sessionId: plan.sessionId,
        targetCount: plan.targets.length,
        descendants: plan.descendants,
        files: plan.targets.reduce((total, target) => total + target.files, 0),
        bytes: plan.totalBytes,
      }
    } catch (error) {
      const publicError = toPublicError(error)
      return {
        ok: false,
        code: publicError.code,
        message: publicError.message,
        details: publicError.details,
      }
    }
  }

  /**
   * Reconcile the manifest with the entries directory.
   * @returns {Promise<object[]>} public trash rows, newest first.
   */
  async function listTrash() {
    return withLock(async () => {
      const entries = await trash.reconcile({ readHeader: readHeaderFromEntry })
      // Resolve every project lookup first, then build the rows: awaiting them
      // one by one would serialize independent registry reads and header reads.
      const projects = await Promise.all(entries.map(entry => projectInfoForEntry(entry)))
      return entries.map((entry, index) => ({
        entryId: entry.entryId,
        sessionId: entry.sessionId,
        title: entry.title ?? '',
        deletedAt: entry.deletedAt,
        sizeBytes: entry.sizeBytes,
        origin: entry.origin ?? 'user',
        sessionOrigin: typeof entry.sessionOrigin === 'string' ? entry.sessionOrigin : undefined,
        operationId: typeof entry.operationId === 'string' ? entry.operationId : undefined,
        parentSessionId: entry.parentSessionId ?? null,
        ...projects[index],
        unreadable: entry.unreadable === true,
      }))
    })
  }

  /**
   * Current session count per workspace id from the host registry.
   * Pure in-memory read (no operation lock, no disk I/O).
   * @returns {Record<string, number>} map of workspaceId -> session count.
   */
  function workspaceSessionCounts() {
    const counts = {}
    const registry = registryOf(ctx)
    if (registry === undefined || typeof registry.list !== 'function') return counts
    try {
      for (const workspace of registry.list() ?? []) {
        if (workspace === null || typeof workspace !== 'object') continue
        if (typeof workspace.id !== 'string' || workspace.id === '') continue
        if (Array.isArray(workspace.sessionIds)) counts[workspace.id] = workspace.sessionIds.length
        else if (typeof workspace.sessionCount === 'number') counts[workspace.id] = workspace.sessionCount
      }
    } catch {
      return counts
    }
    return counts
  }

  const replay = createRecovery({ journal, trash, logger, recordStep, settle, rollback })

  async function init() {
    // Init is deferred off the boot critical path, so a plugin reload can tear
    // the fiber down before the deferred tick runs. Doing the work then would
    // write into a profile that no longer owns this service.
    if (disposed) return
    if (initPromise !== undefined) return initPromise
    initPromise = (async () => {
      await mkdir(trash.entriesRoot, { recursive: true })
      await mkdir(journalDir, { recursive: true })
      // Replay unfinished operations BEFORE reconciling so a rolled-back
      // restore returns its directory to Trash before the manifest is pruned.
      await replay()
      try {
        await trash.reconcile({ readHeader: readHeaderFromEntry })
      } catch (error) {
        logger.warn?.(`trash reconciliation failed: ${String(error)}`)
      }
    })().catch((error) => {
      logger.warn?.(`plugin initialization failed: ${String(error)}`)
    })
    return initPromise
  }

  return {
    home,
    init,
    estimate,
    trashSession,
    listTrash,
    restoreEntries,
    reattachWorkspace,
    undoOperation,
    purgeEntries,
    deleteWorkspaceSessions,
    workspaceSessionCounts,
    dispose() {
      // Mark first so a deferred init() that has not started yet stays a no-op.
      disposed = true
      initPromise = undefined
    },
  }
}

export { createSessionDeleteService, PLUGIN_DIR_NAME, moveDirectoryWithRetry }
