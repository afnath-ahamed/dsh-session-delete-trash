import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isOperationId } from '../shared/ids.js'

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
    await writeAtomic(jsonPath(operation.operationId), JSON.stringify(operation))
    return operation
  }

  /**
   * Rewrite an operation record.
   * @param {object} operation - the full record.
   * @returns {Promise<void>} resolution after the atomic write.
   */
  async function update(operation) {
    operation.updatedAt = Date.now()
    await writeAtomic(jsonPath(operation.operationId), JSON.stringify(operation))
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
    const pending = names.filter((name) => {
      if (!name.endsWith('.json')) return false
      const operationId = name.slice(0, -5)
      return isOperationId(operationId)
        && !present.has(`${operationId}.done`)
        && !present.has(`${operationId}.rolledback`)
    })
    const loaded = await Promise.all(pending.map(async (name) => {
      try {
        return JSON.parse(await readFile(join(dir, name), 'utf8'))
      } catch (error) {
        logger.warn?.(`journal: unreadable record ${name}: ${String(error)}`)
        return undefined
      }
    }))
    return loaded.filter(record => record !== undefined)
  }

  return { dir, begin, update, read, markDone, markRolledBack, listUnfinished }
}

export { writeAtomic, createJournalStore, JOURNAL_SCHEMA_VERSION }
