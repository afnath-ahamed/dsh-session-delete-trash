import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { encodeSegment, isSessionId } from '../shared/ids.js'
import { failure } from '../shared/errors.js'
import { lstat, open, readdir, stat } from 'node:fs/promises'
import { zstdDecompressSync } from 'node:zlib'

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
  const results = await Promise.all(entries.map(async (entry) => {
    if (entry.isSymbolicLink()) return { bytes: 0, files: 0 }
    const entryPath = join(directory, entry.name)
    if (entry.isDirectory()) return directoryStats(entryPath)
    if (entry.isFile()) {
      try {
        const info = await stat(entryPath)
        return { bytes: info.size, files: 1 }
      } catch {
        // A vanished entry contributes nothing.
        return { bytes: 0, files: 0 }
      }
    }
    return { bytes: 0, files: 0 }
  }))
  for (const result of results) {
    bytes += result.bytes
    files += result.files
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

export { SESSION_LOG_FILE, readCompressedFirstLine, readFirstLine, sessionsRoot, isInside, resolveSessionDirectory, hasSessionLog, directoryStats, pathExists, ZSTD_FRAME_MAGIC, ZSTD_HEADER_PREFIX_BYTES, firstZstdFrameEnd }
