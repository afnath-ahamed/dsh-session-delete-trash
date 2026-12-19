/**
 * Path resolution and containment checks.
 *
 * The plugin never accepts a path from the client. A session directory is
 * derived from the persistence snapshot's JSONL location and must satisfy all
 * of: absolute, inside `$DSH_HOME/sessions`, and named exactly like the encoded
 * session id. The same checks run again immediately before and after a move.
 */

import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { lstat, readdir, stat } from 'node:fs/promises'
import { encodeSegment, isSessionId } from '../shared/ids.js'
import { failure } from '../shared/errors.js'

/** A canonical JSONL generation filename. */
const SESSION_LOG_FILE = /^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/u

/**
 * The host's sessions root.
 * @param {string} home - DSH data root.
 * @returns {string} absolute sessions root.
 */
export function sessionsRoot(home) {
  return join(home, 'sessions')
}

/**
 * Whether `child` is inside `root` (lexical check; callers also verify realpath
 * links where the directory exists).
 * @param {string} root - containing directory.
 * @param {string} child - candidate descendant.
 * @returns {boolean} whether child is root or below it.
 */
export function isInside(root, child) {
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
export function resolveSessionDirectory(home, sessionId, snapshot) {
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
export async function pathExists(path) {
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
export async function directoryStats(directory) {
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
export async function hasSessionLog(directory) {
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
 * @param {string} path - file path.
 * @param {number} [limit] - maximum bytes to read.
 * @returns {Promise<string | undefined>} the first line, or undefined.
 */
export async function readFirstLine(path, limit = 65536) {
  const { open } = await import('node:fs/promises')
  let handle
  try {
    handle = await open(path, 'r')
    const buffer = Buffer.alloc(limit)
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

export { SESSION_LOG_FILE }