import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTrashStore } from '../../src/host/trash-store.js'

const silent = { warn() {} }

function entry(entryId, sessionId, deletedAt = 1000) {
  return { entryId, sessionId, projectDir: '--p--', sessionDirName: 'seg', sizeBytes: 5, deletedAt, origin: 'user' }
}

test('trash store add/list/remove persists newest first', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-trash-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createTrashStore({ dir, logger: silent })
  await store.add(entry('tr_one_0001', 's1', 1000))
  await store.add(entry('tr_two_0002', 's2', 2000))
  const rows = await store.list()
  assert.deepEqual(rows.map(row => row.entryId), ['tr_two_0002', 'tr_one_0001'])
  await store.remove('tr_one_0001')
  assert.deepEqual((await store.list()).map(row => row.entryId), ['tr_two_0002'])
  await store.remove('tr_one_0001') // idempotent
  assert.throws(() => store.entryDir('../evil'), TypeError)
})

test('reconcile drops rows whose directory vanished and adopts unknown directories only with a readable header', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-reconcile-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createTrashStore({ dir, logger: silent })
  await mkdir(store.entryDir('tr_gone_0001'), { recursive: true })
  await store.add(entry('tr_gone_0001', 's-gone'))
  await rm(store.entryDir('tr_gone_0001'), { recursive: true, force: true })

  await mkdir(store.entryDir('tr_orphan_0002'), { recursive: true })
  const rows = await store.reconcile({
    readHeader: async entryId => (entryId === 'tr_orphan_0002' ? { id: 's-orphan' } : undefined),
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].entryId, 'tr_orphan_0002')
  assert.equal(rows[0].sessionId, 's-orphan')
  assert.equal(rows[0].unreadable, true)
  const persisted = await store.list()
  assert.equal(persisted.length, 1)
})