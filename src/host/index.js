import { createSessionDeleteService } from './service.js'
import { registerRoutes } from './routes.js'

/**
 * dsh-session-delete-trash — host entry.
 *
 * The plugin hard-depends on the Connection (the authenticated transport) only;
 * every other host service is read through feature-detected adapters so a
 * missing service degrades the feature instead of parking the plugin in
 * `pending`.
 */
import manifest from '../../package.json' with { type: 'json' }
/** Bundle name; must match the package name in package.json. */
export const name = 'dsh-session-delete-trash'

/** Hard dependency: the Connection carries the authenticated fetch channel. */
export const inject = ['connection']

/**
 * The one version source. The audit trail stamps it into every record, so the
 * value can only ever be what the installed package actually declares.
 */
export const PLUGIN_VERSION = manifest.version

/**
 * Mount the service and its routes.
 * @param {object} ctx - plugin context.
 * @param {object} [config] - reserved plugin configuration.
 */
export function apply(ctx, config = {}) {
  const service = createSessionDeleteService(ctx, config, { version: PLUGIN_VERSION })

  ctx.effect(() => {
    const dispose = registerRoutes(ctx.connection, service)
    return () => dispose()
  }, 'dsh-session-delete-trash: authenticated routes')

  ctx.effect(() => () => service.dispose(), 'dsh-session-delete-trash: service')

  // Boot-time reconciliation and journal replay must never sit on DSH's startup
  // critical path: `loader.await()` blocks the app until every plugin's
  // activation settles, so starting this work inside apply() would delay launch.
  // Deferring it is safe because no operation depends on it having run first —
  // listTrash() reconciles on its own, and the trash store and journal create
  // their directories and tolerate a missing one. It is a catch-up pass, not a
  // prerequisite, and service.init() still memoizes so it only ever runs once.
  const startInit = () => { void service.init() }
  if (typeof setTimeout === 'function') setTimeout(startInit, 0)
  else startInit()
}

export default { name, inject, apply }
export { HTTP_STATUS, MESSAGES, RETRYABLE_CODES, SessionDeleteError, failure, toPublicError, statusOf, isRetryable } from '../shared/errors.js'
export { MAX_SESSION_ID_LENGTH, isSessionId, encodeSegment, isOperationId, newEntryId, isEntryId } from '../shared/ids.js'
export { resolveHome } from './home.js'
export { SESSION_LOG_FILE, sessionsRoot, isInside, resolveSessionDirectory, pathExists, directoryStats, hasSessionLog, readFirstLine, ZSTD_FRAME_MAGIC, ZSTD_HEADER_PREFIX_BYTES, firstZstdFrameEnd, readCompressedFirstLine } from './paths.js'
export { expandTrashFamilies } from './trash-family.js'
export { MAX_RECORDS, createAuditLog } from './audit.js'
export { JOURNAL_SCHEMA_VERSION, createJournalStore } from './journal.js'
export { MANIFEST_SCHEMA_VERSION, createTrashStore } from './trash-store.js'
export { serviceOf, persistenceOf, sessionsOf, registryOf, sessionActivity, workspaceOf, workspaceById, workspaceDirectory, closeWriteHandle, evictSession, reopenWriteHandle, emitRemoved, emitAdded } from './runtime.js'
export { PLUGIN_DIR_NAME, moveDirectoryWithRetry, createSessionDeleteService } from './service.js'
export { API_PREFIX, createHandlers, registerRoutes } from './routes.js'
export { newOperationId } from '../shared/ids.js'
