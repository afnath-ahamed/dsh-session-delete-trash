/**
 * Stable failure vocabulary for the plugin.
 *
 * Every failure that can cross the HTTP boundary is a SessionDeleteError with a
 * stable `code`; the client localizes the code, and `statusOf` maps it to an
 * HTTP status. Internal programming errors stay plain Errors and surface as
 * `internal`.
 */

/** HTTP status per public failure code. */
const HTTP_STATUS = Object.freeze({
  'bad-request': 400,
  'not-found': 404,
  'workspace-not-found': 404,
  'project-folder-missing': 404,
  'session-owned': 409,
  'live': 409,
  'family-protected': 409,
  'busy': 409,
  'in-flight': 409,
  'unreadable': 422,
  'path-refused': 422,
  'not-materialized': 422,
  'activity-unavailable': 503,
  'workspace-unavailable': 503,
  'delete-unsupported': 501,
  'io': 500,
  'internal': 500,
})

/** Human-readable English defaults; the client may replace them per locale. */
const MESSAGES = Object.freeze({
  'bad-request': 'The request is malformed.',
  'not-found': 'The session was not found.',
  'workspace-not-found': 'The workspace was not found.',
  'project-folder-missing': 'The original project folder no longer exists on disk.',
  'session-owned': 'The session already belongs to another workspace.',
  'live': 'The session is still running; stop it before deleting.',
  'family-protected': 'A session in this subagent family is still running; nothing was deleted.',
  'busy': 'Another delete operation is already running.',
  'in-flight': 'A session in this batch is already being processed.',
  'unreadable': 'The session log cannot be interpreted by this plugin.',
  'path-refused': 'The session path failed validation; nothing was deleted.',
  'not-materialized': 'The session has no durable log yet; nothing was deleted.',
  'activity-unavailable': 'The host activity gate is unavailable, so deletion is refused.',
  'workspace-unavailable': 'The host workspace service could not create or update the project workspace.',
  'delete-unsupported': 'This Harness host cannot permanently delete sessions.',
  'io': 'A filesystem operation failed.',
  'internal': 'An internal error occurred.',
})

/** Codes for which retrying later can succeed. */
const RETRYABLE_CODES = Object.freeze(new Set([
  'live', 'family-protected', 'busy', 'in-flight', 'workspace-unavailable', 'io', 'internal',
]))

/** A failure with a stable public code. */
class SessionDeleteError extends Error {
  /**
   * @param {string} code - stable public failure code.
   * @param {string} [message] - human diagnostic; defaults to the English text.
   * @param {object} [details] - structured payload for the client.
   * @param {unknown} [cause] - underlying error, if any.
   */
  constructor(code, message, details, cause) {
    super(message ?? MESSAGES[code] ?? code, cause === undefined ? undefined : { cause })
    this.name = 'SessionDeleteError'
    this.code = code
    this.details = details
  }
}

/**
 * Build a SessionDeleteError.
 * @param {string} code - stable public failure code.
 * @param {string} [message] - human diagnostic.
 * @param {object} [details] - structured payload.
 * @param {unknown} [cause] - underlying error.
 * @returns {SessionDeleteError} the failure.
 */
function failure(code, message, details, cause) {
  return new SessionDeleteError(code, message, details, cause)
}

/**
 * Convert any thrown value to a SessionDeleteError without losing the code.
 * @param {unknown} error - thrown value.
 * @returns {SessionDeleteError} a public failure.
 */
function toPublicError(error) {
  if (error instanceof SessionDeleteError) return error
  if (error !== null && typeof error === 'object' && typeof error.code === 'string'
    && Object.hasOwn(HTTP_STATUS, error.code)) {
    return new SessionDeleteError(error.code, error.message, error.details, error)
  }
  const message = error instanceof Error ? error.message : String(error)
  return failure('internal', message, undefined, error)
}

/**
 * HTTP status for a public failure code.
 * @param {string} code - public failure code.
 * @returns {number} the status, defaulting to 500.
 */
function statusOf(code) {
  return HTTP_STATUS[code] ?? 500
}

/**
 * Whether a failure code is worth retrying.
 * @param {string} code - public failure code.
 * @returns {boolean} whether a later retry can succeed.
 */
function isRetryable(code) {
  return RETRYABLE_CODES.has(code)
}

export { failure, toPublicError, isRetryable, statusOf, HTTP_STATUS, MESSAGES, RETRYABLE_CODES, SessionDeleteError }
