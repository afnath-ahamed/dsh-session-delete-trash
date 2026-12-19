import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createJournalStore } from '../../src/host/journal.js'

const silent = { warn() {} }

test('journal begin/update/read and marker lifecycle', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-journal-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const journal = createJournalStore({ dir, logger: silent })
  const op = await journal.begin({ operationId: 'op_test_0001', kind: 'trash', phase: 'planned', targets: [{ sessionId: 's1' }] })
  assert.equal(op.schemaVersion, 1)
  assert.deepEqual(op.steps, [])
  assert.equal((await journal.listUnfinished()).length, 1)

  op.phase = 'executing'
  op.steps.push({ key: 'move-directory', target: 's1', state: 'done', at: Date.now() })
  await journal.update(op)
  const read = await journal.read('op_test_0001')
  assert.equal(read.phase, 'executing')
  assert.equal(read.steps.length, 1)

  await journal.markDone('op_test_0001')
  assert.equal((await journal.listUnfinished()).length, 0)
})

test('rolled-back marker settles an operation; invalid ids are refused', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-journal-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const journal = createJournalStore({ dir, logger: silent })
  await journal.begin({ operationId: 'op_test_0002', kind: 'trash', phase: 'executing' })
  await journal.markRolledBack('op_test_0002')
  assert.equal((await journal.listUnfinished()).length, 0)
  await assert.rejects(() => journal.begin({ operationId: '../evil', kind: 'trash' }), TypeError)
  await assert.rejects(() => journal.read('bad'), TypeError)
})

test('a corrupt journal record is reported but never returned as unfinished work', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-journal-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const journal = createJournalStore({ dir, logger: silent })
  await journal.begin({ operationId: 'op_test_0003', kind: 'trash', phase: 'planned' })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(join(dir, 'op_test_0003.json'), '{not json', 'utf8')
  const warnings = []
  const noisy = createJournalStore({ dir, logger: { warn: message => warnings.push(message) } })
  assert.deepEqual(await noisy.listUnfinished(), [])
  assert.equal(warnings.length, 1)
  const names = await readdir(dir)
  assert.ok(names.includes('op_test_0003.json'))
})