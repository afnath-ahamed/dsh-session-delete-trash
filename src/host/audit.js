/**
 * Append-only audit trail.
 *
 * One JSON line per operation outcome. The trail is trimmed in place once it
 * grows past a bound: the file is rewritten with its most recent records, which
 * is acceptable because the audit exists for human review, not for compliance.
 */

import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Maximum records retained before the trail is trimmed. */
const MAX_RECORDS = 5000

/**
 * Create the audit trail writer.
 * @param {{ dir: string, logger?: { warn?: Function } }} options - audit directory and logger.
 * @returns {{ append: (record: object) => Promise<void> }} audit API.
 */
export function createAuditLog({ dir, logger = console }) {
  const file = join(dir, 'audit.jsonl')

  async function trim() {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch {
      return
    }
    const lines = text.split('\n').filter(line => line.trim().length > 0)
    if (lines.length <= MAX_RECORDS) return
    const kept = lines.slice(lines.length - MAX_RECORDS)
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temp, `${kept.join('\n')}\n`, 'utf8')
    await rename(temp, file)
  }

  async function append(record) {
    try {
      await mkdir(dir, { recursive: true })
      const line = JSON.stringify({ at: Date.now(), pluginVersion: '0.1.0', ...record })
      await appendFile(file, `${line}\n`, 'utf8')
      if (Math.random() < 0.02) void trim()
    } catch (error) {
      logger.warn?.(`audit: append failed: ${String(error)}`)
    }
  }

  return { append, file }
}