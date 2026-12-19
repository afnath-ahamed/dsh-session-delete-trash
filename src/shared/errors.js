/**
 * Stable failure vocabulary for the plugin.
 *
 * Every failure that can cross the HTTP boundary is a SessionDeleteError with a
 * stable `code`; the client localizes the code, and `statusOf` maps it to an
 * HTTP status. Internal programming errors stay plain Errors and surface as
 * `internal`.
 */

/** HTTP status per public failure code. */
export const HTTP_STATUS = Object.freeze({
  'bad-request': 400,
  'forbidden': 403,
  'not-found': 404,
  'live': 409,
  'family-protected': 409,
  'busy': 409,
  'plan-mismatch': 409,
  'in-flight': 409,
  'unsupported-store': 422,
  'unreadable': 422,
  'path-refused': 422,
  'not-session-owned': 422,
  'not-materialized': 422,
  'activity-unavailable': 503,
  'lease-held': 423,
  'io': 500,
  'internal': 500,
})

/** Human-readable English defaults; the client may replace them per locale. */
export const MESSAGES = Object.freeze({
  'bad-request': 'The request is malformed.',
  'forbidden': 'This request is not allowed from this origin.',
  'not-found': 'The session was not found.',
  'live': 'The session is still running; stop it before deleting.',
  'family-protected': 'A session in this subagent family is still running; nothing was deleted.',
  'busy': 'Another delete operation is already running.',
  'plan-mismatch': 'The host would delete more sessions than you confirmed.',
  'in-flight': 'A session in this batch is already being processed.',
  'unsupported-store': 'This session store does not expose a safe delete path.',
  'unreadable': 'The session log cannot be interpreted by this plugin.',
  'path-refused': 'The session path failed validation; nothing was deleted.',
  'not-session-owned': 'The session directory holds unexpected entries; nothing was deleted.',
  'not-materialized': 'The session has no durable log yet; nothing was deleted.',
  'activity-unavailable': 'The host activity gate is unavailable, so deletion is refused.',
  'lease-held': 'Another process holds this session open.',
  'io': 'A filesystem operation failed.',
  'internal': 'An internal error occurred.',
})

/** Codes for which retrying later can succeed. */
export const RETRYABLE_CODES = Object.freeze(new Set([
  'live', 'family-protected', 'busy', 'plan-mismatch', 'in-flight', 'lease-held', 'io', 'internal',
]))

/** A failure with a stable public code. */
export class SessionDeleteError extends Error {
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
export function failure(code, message, details, cause) {
  return new SessionDeleteError(code, message, details, cause)
}

/**
 * Convert any thrown value to a SessionDeleteError without losing the code.
 * @param {unknown} error - thrown value.
 * @returns {SessionDeleteError} a public failure.
 */
export function toPublicError(error) {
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
export function statusOf(code) {
  return HTTP_STATUS[code] ?? 500
}

/**
 * Whether a failure code is worth retrying.
 * @param {string} code - public failure code.
 * @returns {boolean} whether a later retry can succeed.
 */
export function isRetryable(code) {
  return RETRYABLE_CODES.has(code)
}