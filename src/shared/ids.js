import { randomBytes } from 'node:crypto'

/**
 * Session id validation, DSH-compatible path-segment encoding, and id minting.
 *
 * DSH session ids are unvalidated branded strings, so they must never reach the
 * filesystem verbatim. `encodeSegment` mirrors the host's own encoding exactly:
 * safe code units stay literal and every other UTF-16 code unit becomes `~XXXX`,
 * with `.` and `..` special-cased. This makes the encoding decodable and
 * traversal-proof.
 */


/** Maximum accepted session id length. */
const MAX_SESSION_ID_LENGTH = 512

/** Characters that stay literal in an encoded path segment. */
const SAFE_SEGMENT_CHAR = /^[A-Za-z0-9._-]$/u
const OPERATION_ID_RE = /^[A-Za-z0-9_-]{8,80}$/
const ENTRY_ID_RE = /^tr_[A-Za-z0-9_]{4,80}$/

/**
 * Whether a value can be treated as a session id.
 * Rejects empty strings, over-long values, path separators, NUL, and control
 * characters. Everything else is accepted and later path-encoded.
 * @param {unknown} value - candidate value.
 * @returns {boolean} whether it is a usable session id.
 */
function isSessionId(value) {
  if (typeof value !== 'string') return false
  if (value.length === 0 || value.length > MAX_SESSION_ID_LENGTH) return false
  if (value === '.' || value === '..') return false
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code === 0 || code === 47 || code === 92) return false // NUL, /, \
    if (code < 32 || code === 127) return false
  }
  return true
}

/**
 * Encode an arbitrary string as one safe path segment, injectively over all
 * UTF-16 strings. Mirrors `@deepseek-ai/dsh-session-persistence-jsonl`'s
 * `encodeSegment`.
 * @param {string} raw - the string to encode; must be non-empty.
 * @returns {string} the escaped single path segment.
 */
function encodeSegment(raw) {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new TypeError('cannot encode an empty path segment')
  }
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let index = 0; index < raw.length; index += 1) {
    const code = raw.charCodeAt(index)
    const char = String.fromCharCode(code)
    // Hoisted out of the loop: the literal used to allocate a RegExp per char.
    if (char !== '~' && SAFE_SEGMENT_CHAR.test(char)) {
      out += char
    } else {
      out += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
    }
  }
  return out
}

/**
 * Mint an operation id. Client-supplied ids must pass `isOperationId`; this is
 * the fallback when a request carries none.
 * @returns {string} a fresh operation id.
 */
function newOperationId() {
  return `op_${Date.now().toString(36)}_${randomBytes(8).toString('hex')}`
}

/**
 * Whether a value is a well-formed operation id.
 * @param {unknown} value - candidate value.
 * @returns {boolean} whether it can name a journal entry.
 */
function isOperationId(value) {
  return typeof value === 'string' && OPERATION_ID_RE.test(value)
}

/**
 * Mint a trash entry id. Entry ids name directories, so they are restricted to
 * `[A-Za-z0-9_]` plus a hyphen separator.
 * @returns {string} a fresh entry id.
 */
function newEntryId() {
  return `tr_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`
}

/**
 * Whether a value is a well-formed trash entry id.
 * @param {unknown} value - candidate value.
 * @returns {boolean} whether it can name a trash entry.
 */
function isEntryId(value) {
  return typeof value === 'string' && ENTRY_ID_RE.test(value)
}

export { newOperationId, isSessionId, encodeSegment, isOperationId, isEntryId, newEntryId, MAX_SESSION_ID_LENGTH }
