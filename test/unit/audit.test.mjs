import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_RECORDS, createAuditLog } from '../../src/index.js'
import { makeHome, cleanup, silentLogger } from '../helpers.mjs'

function numberedLines(from, count) {
  const lines = []
  for (let index = from; index < from + count; index += 1) {
    lines.push(JSON.stringify({ at: index, action: 'old', n: index }))
  }
  return `${lines.join('\n')}\n`
}

async function auditLines(file) {
  return (await readFile(file, 'utf8')).split('\n').filter(line => line.trim().length > 0)
}

test('audit trims a trail inherited from an earlier run on its first append', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const dir = join(home, 'audit')
  await mkdir(dir, { recursive: true })
  // The old code only counted appends made by the current process, so an
  // existing oversized trail was left untouched until another full MAX_RECORDS
  // appends happened in one run. Seed the file as a previous run would.
  await writeFile(join(dir, 'audit.jsonl'), numberedLines(0, MAX_RECORDS + 5), 'utf8')
  const audit = createAuditLog({ dir, version: '9.9.9', logger: silentLogger })

  await audit.append({ action: 'new', ok: true })

  const lines = await auditLines(audit.file)
  assert.equal(lines.length, MAX_RECORDS, 'the file is bounded on the first append after restart')
  const records = lines.map(line => JSON.parse(line))
  assert.equal(records.at(-1).action, 'new', 'the just-appended record is kept')
  assert.equal(records.at(-1).pluginVersion, '9.9.9')
  assert.equal(records[0].n, 6, 'the oldest records are the ones dropped')
  assert.equal(records.at(-1).n, undefined)
})

test('audit stays bounded across repeated trims after seeding its count from disk', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const dir = join(home, 'audit')
  await mkdir(dir, { recursive: true })
  // One below the bound: the first append reaches MAX_RECORDS without a trim,
  // the second crosses it and trims, and the third must trim again rather than
  // letting the file grow to 2 * MAX_RECORDS.
  await writeFile(join(dir, 'audit.jsonl'), numberedLines(0, MAX_RECORDS - 1), 'utf8')
  const audit = createAuditLog({ dir, version: 'test', logger: silentLogger })

  await audit.append({ action: 'one' })
  let lines = await auditLines(audit.file)
  assert.equal(lines.length, MAX_RECORDS, 'reaching the bound exactly does not trim')
  assert.equal(JSON.parse(lines.at(-1)).action, 'one')
  assert.equal(JSON.parse(lines[0]).n, 0)

  await audit.append({ action: 'two' })
  lines = await auditLines(audit.file)
  assert.equal(lines.length, MAX_RECORDS, 'crossing the bound trims back to the newest records')
  let records = lines.map(line => JSON.parse(line))
  assert.equal(records[0].n, 1, 'the single oldest record is dropped')
  assert.equal(records.at(-1).action, 'two')

  await audit.append({ action: 'three' })
  lines = await auditLines(audit.file)
  assert.equal(lines.length, MAX_RECORDS, 'the count is reset to the retained count, so the next append trims again')
  records = lines.map(line => JSON.parse(line))
  assert.equal(records[0].n, 2)
  assert.deepEqual(records.slice(-3).map(record => record.action), ['one', 'two', 'three'])
})
