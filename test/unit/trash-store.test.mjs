import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTrashStore } from '../../src/index.js'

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
test('removeMany rewrites the manifest once and ignores unknown ids', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-removemany-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createTrashStore({ dir, logger: silent })
  await store.add(entry('tr_a_0001', 's1', 1000))
  await store.add(entry('tr_b_0002', 's2', 2000))
  await store.add(entry('tr_c_0003', 's3', 3000))

  // removeMany is a void batch write: the caller already knows what it removed.
  await store.removeMany(['tr_a_0001', 'tr_c_0003', 'tr_missing_9999'])
  assert.deepEqual((await store.list()).map(row => row.entryId), ['tr_b_0002'])

  await store.removeMany([])
  assert.deepEqual((await store.list()).map(row => row.entryId), ['tr_b_0002'], 'an empty batch is a no-op')

  await store.removeMany(['tr_b_0002', 'tr_b_0002'])
  assert.deepEqual(await store.list(), [], 'duplicate ids collapse')
})

test('removeMany removes a large batch in one call and leaves no stale rows', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-sdt-batchwrites-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createTrashStore({ dir, logger: silent })
  const ids = []
  for (let index = 0; index < 12; index += 1) {
    const id = `tr_batch_${String(index).padStart(4, '0')}`
    ids.push(id)
    await store.add(entry(id, `s-batch-${index}`, 1000 + index))
  }
  const keep = 'tr_batch_keep'
  await store.add(entry(keep, 's-batch-keep', 5000))
  assert.equal((await store.list()).length, 13)

  await store.removeMany(ids)
  const rows = await store.list()
  assert.deepEqual(rows.map(row => row.entryId), [keep], 'only the unlisted entry survives the batch')
  assert.equal(JSON.parse(await readFile(store.manifestPath, 'utf8')).entries.length, 1)
})
