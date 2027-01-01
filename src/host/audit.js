import { join } from 'node:path'
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'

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
      let start = 0
      const len = text.length
      while (start < len) {
        let end = text.indexOf('\n', start)
        if (end === -1) end = len
        for (let i = start; i < end; i += 1) {
          const code = text.charCodeAt(i)
          if (code !== 32 && code !== 9 && code !== 13) {
            count += 1
            break
          }
        }
        start = end + 1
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

export { createAuditLog, MAX_RECORDS }
