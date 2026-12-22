/**
 * Session-delete service: planning, protection, durable move-to-trash,
 * restore, undo, and permanent purge.
 *
 * The service is deliberately transport-agnostic: `routes.js` adapts it to the
 * Connection fetch channel and tests drive it directly. All mutating methods
 * serialize on one in-process lock, reject while another operation is running,
 * and journal every completed step so a crash can be replayed on startup.
 */

import { basename, dirname, join } from 'node:path'
import { mkdir, readdir, realpath, rename, rm } from 'node:fs/promises'

import { failure, toPublicError } from '../shared/errors.js'
import {
  isEntryId, isOperationId, isSessionId, newEntryId, newOperationId,
} from '../shared/ids.js'
import { resolveHome } from './home.js'
import {
  SESSION_LOG_FILE, directoryStats, hasSessionLog, isInside, pathExists,
  readFirstLine, resolveSessionDirectory, sessionsRoot,
} from './paths.js'
import { createJournalStore } from './journal.js'
import { createTrashStore } from './trash-store.js'
import { createAuditLog } from './audit.js'
import { expandTrashFamilies } from './trash-family.js'
import {
  closeWriteHandle, emitAdded, emitRemoved, evictSession, persistenceOf,
  registryOf, reopenWriteHandle, serviceOf, sessionActivity, sessionsOf, workspaceById, workspaceOf,
} from './runtime.js'

/** Directory name this plugin owns under `$DSH_HOME/plugin-data/`. */
export const PLUGIN_DIR_NAME = 'dsh-session-delete-trash'
/** Plugin version stamped into audited records. */
export const PLUGIN_VERSION = '0.1.0'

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
export async function moveDirectoryWithRetry(from, to) {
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
 * Create the session-delete service.
 * @param {object} ctx - plugin context (real Cordis context or a test double).
 * @param {object} [config] - reserved configuration (accepted, ignored in this release).
 * @param {{ home?: string, logger?: object, moveDirectory?: Function }} [options] - overrides for tests.
 * @returns {object} service API.
 */
export function createSessionDeleteService(ctx, config = {}, options = {}) {
  void config
  const home = options.home ?? resolveHome()
  const logger = options.logger ?? (typeof ctx.get === 'function' ? ctx.get('logger') : ctx.logger)
    ?? console
  const moveDirectory = options.moveDirectory ?? moveDirectoryWithRetry

  const root = join(home, 'plugin-data', PLUGIN_DIR_NAME)
  const trashDir = join(root, 'trash')
  const journalDir = join(root, 'journal')
  const auditDir = join(root, 'audit')

  const journal = createJournalStore({ dir: journalDir, logger })
  const trash = createTrashStore({ dir: trashDir, logger })
  const audit = createAuditLog({ dir: auditDir, logger })

  let activeOperation = false
  const busySessions = new Set()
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

  async function recordStep(operation, step) {
    operation.steps.push({ ...step, state: 'done', at: Date.now() })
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
    if (logName === undefined || logName.endsWith('.zstd')) return undefined
    const line = await readFirstLine(join(directory, logName))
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
    let path = typeof workspace?.path === 'string' ? workspace.path : ''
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

  /** The session plus every `origin: 'subagent'` descendant, transitively. */
  function lineageOf(headers, rootId) {
    const childrenByParent = new Map()
    for (const header of headers.values()) {
      if (header.origin !== 'subagent') continue
      if (typeof header.parentSession !== 'string') continue
      const list = childrenByParent.get(header.parentSession)
      if (list === undefined) childrenByParent.set(header.parentSession, [header.id])
      else list.push(header.id)
    }
    const lineage = [rootId]
    const seen = new Set([rootId])
    const queue = [rootId]
    while (queue.length > 0) {
      const current = queue.shift()
      for (const child of childrenByParent.get(current) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        lineage.push(child)
        queue.push(child)
      }
    }
    return lineage
  }

  async function assertDirectoryContained(directory) {
    const rootReal = await realpath(sessionsRoot(home)).catch(() => sessionsRoot(home))
    const directoryReal = await realpath(directory).catch(() => directory)
    if (!isInside(rootReal, directoryReal)) {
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

    const active = []
    for (const id of lineage) {
      const activity = await sessionActivity(ctx, id)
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
          : 'a subagent in this family still has running work',
        { sessionId, active },
      )
    }

    const targets = []
    let totalBytes = 0
    for (const id of lineage) {
      const snapshot = await snapshotOf(id)
      if (snapshot === undefined) {
        throw failure('not-materialized', 'a session in this family has no durable log', { sessionId: id })
      }
      const directory = resolveSessionDirectory(home, id, snapshot)
      await assertDirectoryContained(directory)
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
      sizeBytes: target.bytes,
      deletedAt: Date.now(),
      parentSessionId: target.header?.parentSession ?? null,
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
      await journal.update(operation)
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
        operation.phase = 'executing'
        await journal.update(operation)

        const entries = []
        for (const target of plan.targets) {
          await executeTarget(operation, target, entries)
        }

        operation.phase = 'verifying'
        await journal.update(operation)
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

        operation.phase = 'committed'
        await journal.update(operation)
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
          await journal.update(operation).catch(() => {})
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

  /**
   * Restore trash entries to their original session directories.
   * Must be called while holding the operation lock.
   */
  async function restoreEntriesLocked(entryIds) {
    const wanted = Array.isArray(entryIds) ? [...new Set(entryIds)] : []
    if (wanted.length === 0) throw failure('bad-request', 'no trash entries were named')
    const manifest = await trash.list()
    const selected = []
    for (const entryId of wanted) {
      if (!isEntryId(entryId)) throw failure('bad-request', 'invalid trash entry id', { entryId })
      const entry = manifest.find(item => item.entryId === entryId)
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
        await mkdir(dirname(target), { recursive: true })
        await moveDirectory(entryDirectory, target)
        await recordStep(operation, {
          key: 'restore-directory',
          target: entry.sessionId,
          undo: { type: 'move-to-trash', from: target, to: entryDirectory },
        })

        if (typeof entry.workspaceId === 'string' && entry.workspaceId !== '') {
          try {
            const workspace = workspaceById(ctx, entry.workspaceId)
            if (workspace !== undefined) await workspace.attachSession(entry.sessionId)
          } catch (error) {
            logger.warn?.(`restore: re-attaching workspace failed: ${String(error)}`)
          }
        }

        await trash.remove(entry.entryId)
        await recordStep(operation, {
          key: 'manifest-remove',
          target: entry.sessionId,
          undo: { type: 'manifest-add', entry },
        })
        await emitAdded(ctx, entry.sessionId)
      }

      operation.phase = 'verifying'
      await journal.update(operation)
      for (const entry of entries) {
        const target = join(sessionsRoot(home), entry.projectDir, entry.sessionDirName)
        if (!(await pathExists(target))) {
          throw failure('io', 'verification failed: the restored directory is missing', { entryId: entry.entryId })
        }
      }

      operation.phase = 'committed'
      await journal.update(operation)
      await journal.markDone(operation.operationId)
      await audit.append({
        op: operation.operationId,
        action: 'restore',
        ok: true,
        sessions: entries.map(entry => entry.sessionId),
        actor: 'user',
      })
      return {
        operationId: operation.operationId,
        restored: entries.map(entry => ({ entryId: entry.entryId, sessionId: entry.sessionId })),
      }
    } catch (error) {
      const publicError = toPublicError(error)
      operation.error = { code: publicError.code, message: publicError.message }
      await journal.update(operation).catch(() => {})
      const failures = await rollback(operation)
      await journal.markRolledBack(operation.operationId).catch(() => {})
      if (failures.length > 0) {
        publicError.details = { ...(publicError.details ?? {}), rollbackFailures: failures }
      }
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
      const entryIds = (operation.targets ?? [])
        .map(target => target.entryId)
        .filter(entryId => typeof entryId === 'string' && manifest.some(entry => entry.entryId === entryId))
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
        const selected = manifest.filter(entry => wanted.includes(entry.entryId))
        const missing = wanted.filter(entryId => !selected.some(entry => entry.entryId === entryId))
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
        for (const entry of entries) {
          const directory = trash.entryDir(entry.entryId)
          if (await pathExists(directory)) {
            await rm(directory, { recursive: true, force: true })
            freedBytes += entry.sizeBytes
          }
          await recordStep(operation, {
            key: 'remove-directory',
            target: entry.sessionId,
            undo: { type: 'none' },
          })
          await trash.remove(entry.entryId)
          await recordStep(operation, {
            key: 'manifest-remove',
            target: entry.sessionId,
            undo: { type: 'manifest-add', entry },
          })
        }

        operation.phase = 'verifying'
        await journal.update(operation)
        for (const entry of entries) {
          if (await pathExists(trash.entryDir(entry.entryId))) {
            throw failure('io', 'verification failed: the trash entry still exists', { entryId: entry.entryId })
          }
        }

        operation.phase = 'committed'
        await journal.update(operation)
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
        await journal.update(operation).catch(() => {})
        // Purge cannot be rolled back; the unfinished journal lets the next
        // startup finish removing whatever is left.
        throw publicError
      }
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
      // Resolve every project lookup first, then build the rows: one Promise.all
      // over the entries avoids allocating a closure per row, and keeps the
      // project I/O from interleaving with the reconcile lock.
      const projects = await Promise.all(entries.map(entry => projectInfoForEntry(entry)))
      return entries.map((entry, index) => ({
        entryId: entry.entryId,
        sessionId: entry.sessionId,
        title: entry.title ?? '',
        deletedAt: entry.deletedAt,
        sizeBytes: entry.sizeBytes,
        origin: entry.origin ?? 'user',
        parentSessionId: entry.parentSessionId ?? null,
        ...projects[index],
        unreadable: entry.unreadable === true,
      }))
    })
  }

  /**
   * Diagnostics snapshot for support and tests.
   * @returns {Promise<object>} status.
   */
  async function status() {
    const entries = await trash.list()
    const unfinished = await journal.listUnfinished()
    return {
      ok: true,
      pluginVersion: PLUGIN_VERSION,
      home,
      trashDir,
      journalDir,
      trashEntries: entries.length,
      unfinishedOperations: unfinished.map(operation => ({
        operationId: operation.operationId,
        kind: operation.kind,
        phase: operation.phase,
      })),
    }
  }

  /** Finish a purge that was interrupted before its commit marker landed. */
  async function resumePurge(operation) {
    for (const target of operation.targets ?? []) {
      if (typeof target.entryId !== 'string') continue
      const directory = trash.entryDir(target.entryId)
      if (await pathExists(directory)) {
        await rm(directory, { recursive: true, force: true })
      }
      await trash.remove(target.entryId)
      await recordStep(operation, {
        key: 'remove-directory',
        target: target.sessionId,
        undo: { type: 'none' },
      })
    }
    operation.phase = 'committed'
    await journal.update(operation)
    await journal.markDone(operation.operationId)
  }

  /** Replay every unfinished journal record. Never guesses: unknown records are skipped. */
  async function replay() {
    const unfinished = await journal.listUnfinished()
    for (const operation of unfinished) {
      try {
        if (operation.kind === 'purge') {
          await resumePurge(operation)
          continue
        }
        if (operation.phase === 'committed') {
          await journal.markDone(operation.operationId)
          continue
        }
        const failures = await rollback(operation)
        await journal.markRolledBack(operation.operationId)
        if (failures.length > 0) {
          logger.warn?.(`journal replay for ${operation.operationId} left ${failures.length} rollback failure(s)`)
        }
      } catch (error) {
        logger.warn?.(`journal replay failed for ${operation.operationId}: ${String(error)}`)
      }
    }
  }

  async function init() {
    // Init is deferred off the boot critical path, so a plugin reload can tear
    // the fiber down before the deferred tick runs. Doing the work then would
    // write into a profile that no longer owns this service.
    if (disposed) return
    if (initPromise !== undefined) return initPromise
    initPromise = (async () => {
      await mkdir(trash.entriesRoot, { recursive: true })
      await mkdir(journalDir, { recursive: true })
      try {
        await trash.reconcile({ readHeader: readHeaderFromEntry })
      } catch (error) {
        logger.warn?.(`trash reconciliation failed: ${String(error)}`)
      }
      await replay()
    })().catch((error) => {
      logger.warn?.(`plugin initialization failed: ${String(error)}`)
    })
    return initPromise
  }

  return {
    home,
    dirs: { root, trash: trashDir, journal: journalDir, audit: auditDir },
    init,
    estimate,
    planFor,
    trashSession,
    listTrash,
    restoreEntries,
    undoOperation,
    purgeEntries,
    status,
    replay,
    closeWriteHandle: sessionId => closeWriteHandle(ctx, sessionId),
    dispose() {
      // Mark first so a deferred init() that has not started yet stays a no-op.
      disposed = true
      initPromise = undefined
    },
  }
}
