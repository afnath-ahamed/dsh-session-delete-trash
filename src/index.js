/**
 * dsh-session-delete-trash — host entry.
 *
 * This file is intentionally a single module. DSH imports the plugin's host entry
 * during startup, and Node charges a fixed resolution-and-link cost per ES module:
 * measured on this machine, the former 13-module layout cost ~10 ms cold versus
 * ~1-7 ms for the same bytes in one module. The sections below are the former
 * `src/host/*.js` and `src/shared/*.js` files inlined in dependency order. Their
 * bodies are unchanged; only the import/export seams were removed. Keep it this way
 * unless you have re-measured the cost of splitting it again.
 *
 * The plugin hard-depends on the Connection (the authenticated transport) only;
 * every other host service is read through feature-detected adapters so a
 * missing service degrades the feature instead of parking the plugin in
 * `pending`.
 */

import { randomBytes } from 'node:crypto'
import { appendFile, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import manifest from '../package.json' with { type: 'json' }


// ---- former src/shared/errors.js -----------------------------------------------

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
  'io': 500,
  'internal': 500,
})

/** Human-readable English defaults; the client may replace them per locale. */
const MESSAGES = Object.freeze({
  'bad-request': 'The request is malformed.',
  'not-found': 'The session was not found.',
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


// ---- former src/shared/ids.js --------------------------------------------------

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
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value)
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
  return typeof value === 'string' && /^tr_[A-Za-z0-9_]{4,80}$/.test(value)
}


// ---- former src/host/home.js ---------------------------------------------------

/**
 * Host data-root resolution.
 *
 * Mirrors the host's own rule: an explicit non-blank `DSH_HOME` wins, otherwise
 * `~/.dsh`. `~/` prefixes expand against the home directory. The plugin never
 * guesses another root; if the host was started with a data root the plugin
 * cannot see, path probes simply fail and every operation refuses loudly.
 */


/**
 * Resolve the DSH data root.
 * @param {NodeJS.ProcessEnv} [env] - environment to read `DSH_HOME` from.
 * @param {string} [homeDirectory] - the user's home directory.
 * @returns {string} absolute data root.
 */
function resolveHome(env = process.env, homeDirectory = homedir()) {
  const configured = env.DSH_HOME
  const raw = typeof configured === 'string' && configured.trim().length > 0
    ? configured
    : join(homeDirectory, '.dsh')
  if (raw === '~') return homeDirectory
  if (raw.startsWith('~/') || raw.startsWith('~\\')) {
    return resolve(join(homeDirectory, raw.slice(2)))
  }
  return resolve(raw)
}


// ---- former src/host/paths.js --------------------------------------------------

/**
 * Path resolution and containment checks.
 *
 * The plugin never accepts a path from the client. A session directory is
 * derived from the persistence snapshot's JSONL location and must satisfy all
 * of: absolute, inside `$DSH_HOME/sessions`, and named exactly like the encoded
 * session id. The same checks run again immediately before and after a move.
 */


/** A canonical JSONL generation filename. */
const SESSION_LOG_FILE = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/u

/**
 * The host's sessions root.
 * @param {string} home - DSH data root.
 * @returns {string} absolute sessions root.
 */
function sessionsRoot(home) {
  return join(home, 'sessions')
}

/**
 * Whether `child` is inside `root` (lexical check; callers also verify realpath
 * links where the directory exists).
 * @param {string} root - containing directory.
 * @param {string} child - candidate descendant.
 * @returns {boolean} whether child is root or below it.
 */
function isInside(root, child) {
  const rel = relative(resolve(root), resolve(child))
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * Resolve the directory that owns one session's durable log.
 * @param {string} home - DSH data root.
 * @param {string} sessionId - session identity.
 * @param {{ location?: { kind?: string, path?: string } }} [snapshot] - persistence snapshot.
 * @returns {string} absolute session directory.
 */
function resolveSessionDirectory(home, sessionId, snapshot) {
  if (!isSessionId(sessionId)) {
    throw failure('bad-request', 'invalid session id')
  }
  const location = snapshot?.location
  if (location === undefined || location === null
    || location.kind !== 'jsonl' || typeof location.path !== 'string' || location.path === '') {
    throw failure('not-materialized', 'the session has no durable JSONL log', { sessionId })
  }
  if (!isAbsolute(location.path)) {
    throw failure('path-refused', 'the session log path is not absolute', { sessionId })
  }
  const directory = dirname(location.path)
  if (basename(directory) !== encodeSegment(sessionId)) {
    throw failure('path-refused', 'the session directory name does not match the encoded session id', {
      sessionId, directory,
    })
  }
  if (!isInside(sessionsRoot(home), directory)) {
    throw failure('path-refused', 'the session directory is outside the sessions root', {
      sessionId, directory,
    })
  }
  return directory
}

/**
 * Whether a path exists.
 * @param {string} path - absolute path.
 * @returns {Promise<boolean>} existence.
 */
async function pathExists(path) {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return false
    throw error
  }
}

/**
 * Recursively total one directory's file count and byte size, skipping
 * symlinks so a hostile link cannot inflate or redirect the estimate.
 * @param {string} directory - directory to measure.
 * @returns {Promise<{ bytes: number, files: number }>} totals.
 */
async function directoryStats(directory) {
  let bytes = 0
  let files = 0
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') {
      throw failure('not-materialized', 'the session directory is missing', { directory })
    }
    throw failure('io', `cannot read session directory: ${String(error)}`, { directory }, error)
  }
  for (const entry of entries) {
    const entryPath = join(directory, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      const nested = await directoryStats(entryPath)
      bytes += nested.bytes
      files += nested.files
    } else if (entry.isFile()) {
      try {
        const info = await stat(entryPath)
        bytes += info.size
        files += 1
      } catch {
        // A vanished entry contributes nothing.
      }
    }
  }
  return { bytes, files }
}

/**
 * Whether a directory holds at least one canonical session log file.
 * @param {string} directory - session directory.
 * @returns {Promise<boolean>} whether a log exists.
 */
async function hasSessionLog(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return false
  }
  return entries.some(entry => entry.isFile() && SESSION_LOG_FILE.test(entry.name))
}

/**
 * Read the first line of a file, bounded.
 *
 * The buffer is allocated per call, never shared: listTrash resolves project
 * info for every row with Promise.all, so concurrent reads would otherwise
 * interleave into one buffer and hand back another entry's header.
 * @param {string} path - file path.
 * @param {number} [limit] - maximum bytes to read.
 * @returns {Promise<string | undefined>} the first line, or undefined.
 */
async function readFirstLine(path, limit = 65536) {
  let handle
  try {
    handle = await open(path, 'r')
    const buffer = Buffer.allocUnsafe(limit)
    const { bytesRead } = await handle.read(buffer, 0, limit, 0)
    if (bytesRead === 0) return undefined
    const text = buffer.subarray(0, bytesRead).toString('utf8')
    const newline = text.indexOf('\n')
    return newline === -1 ? text : text.slice(0, newline)
  } catch {
    return undefined
  } finally {
    await handle?.close().catch(() => {})
  }
}

/** Little-endian Zstandard frame magic, as stored on disk. */
const ZSTD_FRAME_MAGIC = 0xFD2FB528

/** Upper bound on the prefix read to decode the header frame of a compressed log. */
const ZSTD_HEADER_PREFIX_BYTES = 1024 * 1024

/**
 * Locate the end of the first structurally complete Zstandard frame.
 *
 * DSH's JSONL backend writes a concatenated-frame container: the session
 * header is the first independently decodable frame and event batches follow.
 * Walking the frame structure lets the header be decoded without inflating the
 * whole event stream. Returns undefined for non-zstd input or an incomplete
 * prefix; the caller then treats the header as unreadable.
 * @param {Buffer} buffer - bytes read from the start of the stream.
 * @returns {number | undefined} exclusive end of the first frame, or undefined.
 */
function firstZstdFrameEnd(buffer) {
  if (buffer.length < 5) return undefined
  if (buffer.readUInt32LE(0) !== ZSTD_FRAME_MAGIC) return undefined
  let offset = 4
  const descriptor = buffer.readUInt8(offset)
  offset += 1
  if ((descriptor & 0x18) !== 0) return undefined // reserved frame-header bits
  const contentSizeFlag = descriptor >>> 6
  const singleSegment = (descriptor & 0x20) !== 0
  const checksum = (descriptor & 0x04) !== 0
  const dictionaryFlag = descriptor & 0x03
  const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
  const contentSizeBytes = contentSizeFlag === 0
    ? (singleSegment ? 1 : 0)
    : 1 << contentSizeFlag
  offset += (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
  if (offset > buffer.length) return undefined
  for (;;) {
    if (offset + 3 > buffer.length) return undefined
    const blockHeader = buffer.readUIntLE(offset, 3)
    offset += 3
    const lastBlock = (blockHeader & 1) !== 0
    const blockType = (blockHeader >>> 1) & 0x03
    if (blockType === 0x03) return undefined // reserved block type
    const payloadBytes = blockType === 0x01 ? 1 : blockHeader >>> 3
    offset += payloadBytes
    if (offset > buffer.length) return undefined
    if (lastBlock) break
  }
  if (checksum) offset += 4
  return offset <= buffer.length ? offset : undefined
}

/**
 * Read the first line of a zstd-compressed session log.
 *
 * Only the first complete frame is decoded, so a large event stream costs the
 * same as its header. Any structural or decoding failure returns undefined:
 * the caller falls back to the lossy project directory, never to a guess.
 * @param {string} path - compressed log path.
 * @param {number} [limit] - maximum compressed prefix read.
 * @returns {Promise<string | undefined>} the first line, or undefined.
 */
async function readCompressedFirstLine(path, limit = ZSTD_HEADER_PREFIX_BYTES) {
  let handle
  try {
    handle = await open(path, 'r')
    const buffer = Buffer.allocUnsafe(limit)
    const { bytesRead } = await handle.read(buffer, 0, limit, 0)
    if (bytesRead === 0) return undefined
    const prefix = buffer.subarray(0, bytesRead)
    const end = firstZstdFrameEnd(prefix)
    if (end === undefined) return undefined
    const text = zstdDecompressSync(prefix.subarray(0, end)).toString('utf8')
    const newline = text.indexOf('\n')
    return newline === -1 ? text : text.slice(0, newline)
  } catch {
    return undefined
  } finally {
    await handle?.close().catch(() => {})
  }
}


// ---- former src/host/trash-family.js -------------------------------------------

/**
 * Resolve trash entries to complete session families.
 *
 * A family is linked only through the persisted `parentSessionId` references:
 * parent -> subagent -> grandchild. Restore, undo and purge use this helper so
 * a caller that names one member (normally the root) always acts on the whole
 * family and can never leave half a family in the trash.
 *
 * @param {object[]} entries - current trash manifest entries.
 * @param {object[]} selectedEntries - entries already validated by the caller.
 * @returns {object[]} deduplicated members, each family's root before its descendants.
 */
function expandTrashFamilies(entries, selectedEntries) {
  const bySession = new Map()
  for (const entry of entries) {
    if (!bySession.has(entry.sessionId)) bySession.set(entry.sessionId, entry)
  }

  function findRoot(entry) {
    let current = entry
    const seen = new Set()
    while (current.parentSessionId && bySession.has(current.parentSessionId) && !seen.has(current.entryId)) {
      seen.add(current.entryId)
      const parent = bySession.get(current.parentSessionId)
      if (parent.entryId === current.entryId) break
      current = parent
    }
    return current
  }

  const selectedRoots = new Map()
  for (const entry of selectedEntries) {
    const root = findRoot(entry)
    selectedRoots.set(root.entryId, root)
  }

  const members = new Map()
  for (const root of selectedRoots.values()) {
    if (members.has(root.entryId)) continue
    members.set(root.entryId, root)
    const queue = [root]
    while (queue.length > 0) {
      const parent = queue.shift()
      for (const entry of entries) {
        if (entry.parentSessionId !== parent.sessionId || members.has(entry.entryId)) continue
        members.set(entry.entryId, entry)
        queue.push(entry)
      }
    }
  }
  return [...members.values()]
}


// ---- former src/host/audit.js --------------------------------------------------

/**
 * Append-only audit trail.
 *
 * One JSON line per operation outcome. The trail is trimmed in place once it
 * grows past a bound: the file is rewritten with its most recent records, which
 * is acceptable because the audit exists for human review, not for compliance.
 * The bound is enforced by a record count seeded from the file on the first
 * append of each process and advanced on every later append, so a trail that
 * grew large in earlier runs is trimmed as soon as this process writes to it.
 */


/** Maximum records retained before the trail is trimmed. */
const MAX_RECORDS = 5000

/**
 * Create the audit trail writer.
 * @param {{ dir: string, version: string, logger?: { warn?: Function } }} options - audit directory,
 *   the version stamped into every record, and a logger.
 * @returns {{ append: (record: object) => Promise<void>, file: string }} audit API.
 */
function createAuditLog({ dir, version, logger = console }) {
  const file = join(dir, 'audit.jsonl')
  /**
   * Records currently on disk, or undefined until the first append of this
   * process reads the existing trail. Seeding from the file makes the bound
   * hold across restarts; every append advances the count so the file is
   * trimmed as soon as it exceeds MAX_RECORDS.
   */
  let records

  /** Count the non-empty lines currently in the audit file; missing file = 0. */
  async function countRecords() {
    try {
      const text = await readFile(file, 'utf8')
      let count = 0
      for (const line of text.split('\n')) {
        if (line.trim().length > 0) count += 1
      }
      return count
    } catch {
      return 0
    }
  }

  async function trim() {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch {
      records = 0
      return
    }
    const lines = text.split('\n').filter(line => line.trim().length > 0)
    if (lines.length <= MAX_RECORDS) {
      records = lines.length
      return
    }
    const kept = lines.slice(-MAX_RECORDS)
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temp, `${kept.join('\n')}\n`, 'utf8')
    await rename(temp, file)
    records = kept.length
  }

  async function append(record) {
    try {
      await mkdir(dir, { recursive: true })
      if (records === undefined) records = await countRecords()
      const line = JSON.stringify({ at: Date.now(), pluginVersion: version, ...record })
      await appendFile(file, `${line}\n`, 'utf8')
      records += 1
      if (records > MAX_RECORDS) await trim()
    } catch (error) {
      logger.warn?.(`audit: append failed: ${String(error)}`)
    }
  }

  return { append, file }
}


// ---- former src/host/journal.js ------------------------------------------------

/**
 * Durable write-ahead journal for delete/restore/purge operations.
 *
 * One JSON file per operation, rewritten atomically (temp file + rename) as the
 * operation advances. A `.done` or `.rolledback` marker next to the JSON marks a
 * settled operation; any JSON without a marker is unfinished and is replayed on
 * the next startup. The journal is the plugin's crash-safety backbone: without
 * it a crash between "directory moved" and "manifest written" would strand a
 * session in the trash with no way back.
 */


/** Current on-disk schema version for journal records. */
const JOURNAL_SCHEMA_VERSION = 1

/** Counter keeping temporary filenames unique within one millisecond. */
let tempCounter = 0

/**
 * Write one file atomically: write a sibling temp file, then rename it over the
 * destination. A reader never observes a partially written journal.
 * @param {string} path - destination path.
 * @param {string} text - file contents.
 */
async function writeAtomic(path, text) {
  const temp = `${path}.${process.pid}.${Date.now()}.${tempCounter += 1}.tmp`
  await writeFile(temp, text, 'utf8')
  try {
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Create the journal store.
 * @param {{ dir: string, logger?: { warn?: Function } }} options - journal directory and logger.
 * @returns {object} journal API.
 */
function createJournalStore({ dir, logger = console }) {
  const jsonPath = operationId => join(dir, `${operationId}.json`)
  const donePath = operationId => join(dir, `${operationId}.done`)
  const rolledPath = operationId => join(dir, `${operationId}.rolledback`)

  async function ensureDir() {
    await mkdir(dir, { recursive: true })
  }

  /**
   * Start a new operation record.
   * @param {object} record - operation fields.
   * @returns {Promise<object>} the stored record (a writable snapshot).
   */
  async function begin(record) {
    await ensureDir()
    const operation = {
      schemaVersion: JOURNAL_SCHEMA_VERSION,
      phase: 'planned',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
      targets: [],
      ...record,
    }
    if (!isOperationId(operation.operationId)) {
      throw new TypeError('journal: invalid operation id')
    }
    await writeAtomic(jsonPath(operation.operationId), JSON.stringify(operation, null, 2))
    return operation
  }

  /**
   * Rewrite an operation record.
   * @param {object} operation - the full record.
   * @returns {Promise<void>} resolution after the atomic write.
   */
  async function update(operation) {
    operation.updatedAt = Date.now()
    await writeAtomic(jsonPath(operation.operationId), JSON.stringify(operation, null, 2))
  }

  /**
   * Read one operation record.
   * @param {string} operationId - operation id.
   * @returns {Promise<object>} the record.
   */
  async function read(operationId) {
    if (!isOperationId(operationId)) throw new TypeError('journal: invalid operation id')
    const text = await readFile(jsonPath(operationId), 'utf8')
    return JSON.parse(text)
  }

  /**
   * Mark an operation committed; a replay then ignores it.
   * @param {string} operationId - operation id.
   * @returns {Promise<void>} resolution after the marker write.
   */
  async function markDone(operationId) {
    await writeAtomic(donePath(operationId), `${Date.now()}\n`)
  }

  /**
   * Mark an operation rolled back; a replay then ignores it.
   * @param {string} operationId - operation id.
   * @returns {Promise<void>} resolution after the marker write.
   */
  async function markRolledBack(operationId) {
    await writeAtomic(rolledPath(operationId), `${Date.now()}\n`)
  }

  /**
   * Every operation with neither a done nor a rolled-back marker.
   * Unreadable records are reported and skipped; they are never acted on.
   * @returns {Promise<object[]>} unfinished operations.
   */
  async function listUnfinished() {
    let names
    try {
      names = await readdir(dir)
    } catch (error) {
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return []
      throw error
    }
    // The listing already names every marker file, so settling an operation is
    // decided in memory instead of two access() syscalls per record.
    const present = new Set(names)
    const operations = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const operationId = name.slice(0, -5)
      if (!isOperationId(operationId)) continue
      if (present.has(`${operationId}.done`)) continue
      if (present.has(`${operationId}.rolledback`)) continue
      try {
        operations.push(JSON.parse(await readFile(join(dir, name), 'utf8')))
      } catch (error) {
        logger.warn?.(`journal: unreadable record ${name}: ${String(error)}`)
      }
    }
    return operations
  }

  return { dir, begin, update, read, markDone, markRolledBack, listUnfinished }
}


// ---- former src/host/trash-store.js --------------------------------------------

/**
 * Trash manifest: the index of moved session directories.
 *
 * The manifest is a single JSON file written atomically; every mutation runs on
 * one in-process promise chain so overlapping requests cannot interleave a
 * read-modify-write. On load the manifest is reconciled against the entries
 * directory: rows whose directory is gone are dropped, and directories without
 * a row are re-adopted when their log header can be read (otherwise they are
 * listed as unreadable and never restored automatically).
 */

/** Current on-disk schema version for the trash manifest. */
const MANIFEST_SCHEMA_VERSION = 1

function emptyManifest() {
  return { schemaVersion: MANIFEST_SCHEMA_VERSION, entries: [] }
}

/**
 * Create the trash manifest store.
 * @param {{ dir: string, logger?: { warn?: Function } }} options - trash root and logger.
 * @returns {object} store API.
 */
function createTrashStore({ dir, logger = console }) {
  const manifestPath = join(dir, 'manifest.json')
  const entriesRoot = join(dir, 'entries')
  let chain = Promise.resolve()
  /**
   * Text last written or read from disk. Every writer runs readManifest() first,
   * so this is reset on each read and can only skip a write when the content on
   * disk is known to be identical. A missing or unreadable manifest clears it.
   */
  let manifestTextOnDisk
  /**
   * Whether the manifest on disk needs reconciling to rewrite it: the last read
   * had to drop malformed rows, or the file was missing or unreadable. Baseline
   * rewrote in those cases, so a corrupt manifest still heals on the next list.
   */
  let manifestNeedsRewrite = false

  /** Run one manifest mutation exclusively. */
  function exclusive(run) {
    const result = chain.then(run, run)
    chain = result.then(() => undefined, () => undefined)
    return result
  }

  async function readManifest() {
    try {
      const text = await readFile(manifestPath, 'utf8')
      const parsed = JSON.parse(text)
      if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
        throw new TypeError('manifest has no entries array')
      }
      // Trust this text only because it came from disk on this call.
      manifestTextOnDisk = text
      const valid = parsed.entries.filter(entry => isEntryId(entry?.entryId) && isSessionId(entry?.sessionId))
      manifestNeedsRewrite = valid.length !== parsed.entries.length
      return {
        schemaVersion: Number.isSafeInteger(parsed.schemaVersion) ? parsed.schemaVersion : 1,
        entries: valid,
      }
    } catch (error) {
      // Missing, unreadable, or malformed: the cached text is no longer known to
      // match the disk, so the next write must go through.
      manifestTextOnDisk = undefined
      // A missing or corrupt manifest was repaired with a clean write by every
      // reconcile before the no-op skip existed. Keep that: the next reconcile
      // (or mutation) writes a valid manifest instead of leaving the bad file.
      manifestNeedsRewrite = true
      if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return emptyManifest()
      logger.warn?.(`trash: unreadable manifest, starting empty: ${String(error)}`)
      return emptyManifest()
    }
  }

  async function writeManifest(manifest) {
    const text = JSON.stringify(manifest, null, 2)
    // Skip the write when this exact content is already on disk: reconcile runs
    // on every boot and every list, and rewriting an unchanged manifest is pure
    // I/O. readManifest() runs first in every writer, so this only skips when the
    // on-disk bytes are known to be identical.
    if (text === manifestTextOnDisk) return
    await mkdir(entriesRoot, { recursive: true })
    await writeAtomic(manifestPath, text)
    manifestTextOnDisk = text
    manifestNeedsRewrite = false
  }

  /**
   * All manifest rows, newest first.
   * @returns {Promise<object[]>} entries.
   */
  function list() {
    return exclusive(async () => {
      const manifest = await readManifest()
      return [...manifest.entries].sort((left, right) => right.deletedAt - left.deletedAt)
    })
  }

  /**
   * Add one entry, keeping the newest-first order.
   * @param {object} entry - entry record.
   * @returns {Promise<void>} resolution after durability.
   */
  function add(entry) {
    return exclusive(async () => {
      const manifest = await readManifest()
      const entries = manifest.entries.filter(existing => existing.entryId !== entry.entryId)
      entries.push(entry)
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * Remove one entry by id. Missing ids are a no-op.
   * @param {string} entryId - entry id.
   * @returns {Promise<void>} resolution after durability.
   */
  function remove(entryId) {
    return exclusive(async () => {
      const manifest = await readManifest()
      const entries = manifest.entries.filter(entry => entry.entryId !== entryId)
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * Remove many entries in one read-modify-write.
   *
   * A batch of N single removals rewrites and fsyncs the whole manifest N times;
   * purging or restoring a family did exactly that. One atomic write leaves the
   * same final manifest, and a crash still sees either all rows or none.
   * @param {string[]} entryIds - entry ids to drop.
   * @returns {Promise<void>} resolution after durability.
   */
  function removeMany(entryIds) {
    if (!Array.isArray(entryIds) || entryIds.length === 0) return Promise.resolve()
    return exclusive(async () => {
      const manifest = await readManifest()
      const doomed = new Set(entryIds)
      const entries = manifest.entries.filter(entry => !doomed.has(entry.entryId))
      if (entries.length === manifest.entries.length) return
      await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
    })
  }

  /**
   * The directory that holds one entry's moved session.
   * @param {string} entryId - entry id.
   * @returns {string} absolute directory.
   */
  function entryDir(entryId) {
    if (!isEntryId(entryId)) throw new TypeError('trash: invalid entry id')
    return join(entriesRoot, entryId)
  }

  /**
   * Reconcile rows against the entries directory and persist the result.
   * @param {{ readHeader?: (entryId: string) => Promise<object | undefined> }} [options] - header reader for orphan adoption.
   * @returns {Promise<object[]>} the reconciled entries.
   */
  function reconcile({ readHeader } = {}) {
    return exclusive(async () => {
      const manifest = await readManifest()
      await mkdir(entriesRoot, { recursive: true })
      let names
      try {
        names = await readdir(entriesRoot, { withFileTypes: true })
      } catch {
        names = []
      }
      const directories = new Set(names.filter(entry => entry.isDirectory()).map(entry => entry.name))
      const kept = manifest.entries.filter(entry => directories.has(entry.entryId))
      const keptIds = new Set(kept.map(entry => entry.entryId))
      const adopted = []
      for (const name of directories) {
        if (!isEntryId(name)) continue
        if (keptIds.has(name)) continue
        let header
        try {
          header = await readHeader?.(name)
        } catch {
          header = undefined
        }
        if (header !== undefined && isSessionId(header.id)) {
          adopted.push({
            entryId: name,
            sessionId: header.id,
            projectDir: '',
            sessionDirName: name,
            sizeBytes: 0,
            deletedAt: Date.now(),
            origin: 'recovered',
            unreadable: true,
          })
        }
      }
      const entries = [...kept, ...adopted].sort((left, right) => right.deletedAt - left.deletedAt)
      // Only a reconcile that changed something needs to write. The common quiet
      // list used to stringify the whole manifest just to learn the text was
      // identical; the counts say whether rows changed, and the flag covers a
      // last read that was malformed, missing, or unreadable and must be healed.
      const changed = adopted.length > 0 || kept.length !== manifest.entries.length || manifestNeedsRewrite
      if (changed) await writeManifest({ schemaVersion: MANIFEST_SCHEMA_VERSION, entries })
      return entries
    })
  }

  return { dir, entriesRoot, list, add, remove, removeMany, entryDir, reconcile, manifestPath }
}


// ---- former src/host/runtime.js ------------------------------------------------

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


// ---- former src/host/service.js ------------------------------------------------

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
      workspaceTitle: typeof workspace?.title === 'string' ? workspace.title : '',
      workspacePath: workspaceDirectory(ctx, workspace),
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
        const canRecreate = hadWorkspace && workspace === undefined
          ? await canRecreateWorkspace(ctx, originalWorkspace.path)
          : false
        await mkdir(dirname(target), { recursive: true })
        await moveDirectory(entryDirectory, target)
        await recordStep(operation, {
          key: 'restore-directory',
          target: entry.sessionId,
          undo: { type: 'move-to-trash', from: target, to: entryDirectory },
        })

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
              workspaceStatus = { status: 'attached', workspaceId: entry.workspaceId }
            } catch (error) {
              logger.warn?.(`restore: re-attaching workspace failed: ${String(error)}`)
              workspaceStatus = {
                status: 'failed',
                workspaceId: entry.workspaceId,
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
        await recordStep(operation, {
          key: 'manifest-remove',
          target: entry.sessionId,
          undo: { type: 'manifest-add', entry },
        })
        await emitAdded(ctx, entry.sessionId)
        restored.push({ entryId: entry.entryId, sessionId: entry.sessionId, workspace: workspaceStatus })
      }
      await trash.removeMany(removed)

      await settle(operation, 'verifying')
      for (const entry of entries) {
        const target = join(sessionsRoot(home), entry.projectDir, entry.sessionDirName)
        if (!(await pathExists(target))) {
          throw failure('io', 'verification failed: the restored directory is missing', { entryId: entry.entryId })
        }
      }

      await settle(operation, 'committed')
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
      if (workspace === undefined) {
        if (!(await isExistingDirectory(path))) {
          throw failure('project-folder-missing', 'the original project folder no longer exists', { sessionId, path })
        }
        const registry = registryOf(ctx)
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
          await recordStep(operation, {
            key: 'remove-directory',
            target: entry.sessionId,
            undo: { type: 'none' },
          })
          removed.push(entry.entryId)
          await recordStep(operation, {
            key: 'manifest-remove',
            target: entry.sessionId,
            undo: { type: 'manifest-add', entry },
          })
        }
        await trash.removeMany(removed)

        await settle(operation, 'verifying')
        for (const entry of entries) {
          if (await pathExists(trash.entryDir(entry.entryId))) {
            throw failure('io', 'verification failed: the trash entry still exists', { entryId: entry.entryId })
          }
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
        parentSessionId: entry.parentSessionId ?? null,
        ...projects[index],
        unreadable: entry.unreadable === true,
      }))
    })
  }

  /** Finish a purge that was interrupted before its commit marker landed. */
  async function resumePurge(operation) {
    const removed = []
    for (const target of operation.targets ?? []) {
      if (typeof target.entryId !== 'string') continue
      const directory = trash.entryDir(target.entryId)
      if (await pathExists(directory)) {
        await rm(directory, { recursive: true, force: true })
      }
      removed.push(target.entryId)
      await recordStep(operation, {
        key: 'remove-directory',
        target: target.sessionId,
        undo: { type: 'none' },
      })
    }
    await trash.removeMany(removed)
    await settle(operation, 'committed')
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
    init,
    estimate,
    trashSession,
    listTrash,
    restoreEntries,
    reattachWorkspace,
    undoOperation,
    purgeEntries,
    dispose() {
      // Mark first so a deferred init() that has not started yet stays a no-op.
      disposed = true
      initPromise = undefined
    },
  }
}


// ---- former src/host/routes.js -------------------------------------------------

/**
 * HTTP surface, mounted on the authenticated Connection fetch channel.
 *
 * Every route lives under `/api/dsh-session-delete-trash/`, which the Connection
 * already guards with browser authentication and the Host/Origin admission
 * check — the plugin never registers a bare anonymous web route. Handlers speak
 * a JSON envelope: `{ ok: true, ... }` on success and
 * `{ ok: false, code, message, details, retryable }` on failure.
 */


/** Shared route prefix; the Connection serves `/api/...` exact Fetch routes. */
const API_PREFIX = '/api/dsh-session-delete-trash'

/** Maximum accepted request body. */
const BODY_LIMIT_BYTES = 1024 * 1024

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function failureResponse(error) {
  const publicError = toPublicError(error)
  return json({
    ok: false,
    code: publicError.code,
    message: publicError.message,
    details: publicError.details ?? null,
    retryable: isRetryable(publicError.code),
  }, statusOf(publicError.code))
}

async function readBody(request) {
  let text
  try {
    text = await request.text()
  } catch {
    throw toPublicError(new Error('unreadable request body'))
  }
  if (text.length > BODY_LIMIT_BYTES) {
    return {}
  }
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    throw toPublicError(Object.assign(new Error('request body is not valid JSON'), { code: 'bad-request' }))
  }
}

/**
 * Build the route table.
 * @param {object} service - session-delete service.
 * @returns {Record<string, (body: object) => Promise<object>>} handlers by route name.
 */
function createHandlers(service) {
  return {
    estimate: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      return service.estimate({ sessionId: body.sessionId })
    },
    delete: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.trashSession({
        sessionId: body.sessionId,
        operationId: typeof body.operationId === 'string' ? body.operationId : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
      })
      return { ok: true, ...outcome }
    },
    undo: async (body) => {
      if (typeof body.operationId !== 'string' || body.operationId === '') {
        throw toPublicError(Object.assign(new Error('operationId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.undoOperation({ operationId: body.operationId })
      return { ok: true, ...outcome }
    },
    list: async () => {
      const entries = await service.listTrash()
      return { ok: true, entries }
    },
    restore: async (body) => {
      const entryIds = Array.isArray(body.entryIds) ? body.entryIds.filter(id => typeof id === 'string') : []
      if (entryIds.length === 0) {
        throw toPublicError(Object.assign(new Error('entryIds is required'), { code: 'bad-request' }))
      }
      const outcome = await service.restoreEntries({ entryIds })
      return { ok: true, ...outcome }
    },
    reattach: async (body) => {
      if (typeof body.sessionId !== 'string' || body.sessionId === '') {
        throw toPublicError(Object.assign(new Error('sessionId is required'), { code: 'bad-request' }))
      }
      const outcome = await service.reattachWorkspace({
        sessionId: body.sessionId,
        workspaceId: typeof body.workspaceId === 'string' ? body.workspaceId : undefined,
        path: typeof body.path === 'string' ? body.path : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
      })
      return { ok: true, ...outcome }
    },
    purge: async (body) => {
      const all = body.all === true
      const entryIds = Array.isArray(body.entryIds) ? body.entryIds.filter(id => typeof id === 'string') : []
      if (!all && entryIds.length === 0) {
        throw toPublicError(Object.assign(new Error('entryIds or all is required'), { code: 'bad-request' }))
      }
      const outcome = await service.purgeEntries({ entryIds, all })
      return { ok: true, ...outcome }
    },
  }
}

/**
 * Register every exact Fetch route on the Connection.
 * @param {object} connection - `ctx.connection`.
 * @param {object} service - session-delete service.
 * @returns {() => Promise<void>} disposer removing every route.
 */
function registerRoutes(connection, service) {
  const fetchService = connection?.fetch
  if (fetchService === undefined || typeof fetchService.register !== 'function') {
    throw new Error('dsh-session-delete-trash: connection.fetch.register is unavailable')
  }
  const handlers = createHandlers(service)
  const disposers = []
  for (const [name, handler] of Object.entries(handlers)) {
    const path = `${API_PREFIX}/${name}`
    disposers.push(fetchService.register({
      path,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method !== 'POST') return json({ ok: false, code: 'bad-request' }, 400)
        try {
          const body = await readBody(request)
          return json(await handler(body))
        } catch (error) {
          return failureResponse(error)
        }
      },
    }))
  }
  return async () => {
    for (const dispose of [...disposers].reverse()) {
      try {
        await dispose()
      } catch {
        // A route already removed by fiber teardown is fine.
      }
    }
  }
}


// ---- plugin entry ------------------------------------------------------------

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

// Internal surface, exported so the test suite can exercise it directly.
export {
  HTTP_STATUS, MESSAGES, RETRYABLE_CODES, SessionDeleteError, failure, toPublicError,
  statusOf, isRetryable,
  MAX_SESSION_ID_LENGTH, isSessionId, encodeSegment, newOperationId, isOperationId,
  newEntryId, isEntryId,
  resolveHome,
  SESSION_LOG_FILE, sessionsRoot, isInside, resolveSessionDirectory, pathExists,
  directoryStats, hasSessionLog, readFirstLine,
  ZSTD_FRAME_MAGIC, ZSTD_HEADER_PREFIX_BYTES, firstZstdFrameEnd, readCompressedFirstLine,
  expandTrashFamilies,
  MAX_RECORDS, createAuditLog,
  JOURNAL_SCHEMA_VERSION, createJournalStore,
  MANIFEST_SCHEMA_VERSION, createTrashStore,
  serviceOf, persistenceOf, sessionsOf, registryOf, sessionActivity, workspaceOf,
  workspaceById, workspaceDirectory, closeWriteHandle, evictSession, reopenWriteHandle, emitRemoved, emitAdded,
  PLUGIN_DIR_NAME, moveDirectoryWithRetry, createSessionDeleteService,
  API_PREFIX, createHandlers, registerRoutes,
}
