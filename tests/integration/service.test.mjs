import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  auditPath, cleanup, addSession, auditRecords, expectRejectCode, journalDir, unfinishedOperations,
  makeCtx, makeHome, makeService, makeWorkspace, manifestPath, pluginRoot, trashEntriesRoot,
} from '../helpers.mjs'
import { moveDirectoryWithRetry } from '../../index.js'
import { pathExists } from '../../index.js'
import { createJournalStore, workspaceDirectory } from '../../index.js'

const silent = { warn() {} }

test('cold session: move to trash, detach workspace, emit removed, commit journal', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-cold-1', extraFiles: ['big.bin'] })
  const workspace = makeWorkspace('ws-1', ['session-cold-1'])
  const { ctx, events } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  const result = await service.trashSession({ sessionId: 'session-cold-1', title: 'Cold chat' })
  assert.equal(result.entries.length, 1)
  assert.equal(result.entries[0].sessionId, 'session-cold-1')
  assert.ok(result.totalBytes > 0)
  assert.equal(await pathExists(session.dir), false, 'original directory must be gone')
  assert.equal(await pathExists(join(trashEntriesRoot(home), result.entries[0].entryId)), true)
  assert.deepEqual(workspace.sessionIds, [])
  assert.ok(events.some(([event, id]) => event === 'api-session/removed' && id === 'session-cold-1'))

  const rows = await service.listTrash()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Cold chat')
  assert.equal(rows[0].sessionId, 'session-cold-1')
  assert.equal((await unfinishedOperations(home)).length, 0)

  const audit = await auditRecords(home)
  assert.equal(audit.at(-1).action, 'trash')
  assert.equal(audit.at(-1).ok, true)
})

test('restore puts the directory back, re-attaches the workspace and clears the manifest', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-restore-1' })
  const workspace = makeWorkspace('ws-1', ['session-restore-1'])
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-restore-1' })
  const restored = await service.restoreEntries({ entryIds: [deleted.entries[0].entryId] })
  assert.equal(restored.restored.length, 1)
  assert.equal(await pathExists(session.dir), true)
  assert.equal(await pathExists(session.logPath), true)
  assert.ok(workspace.sessionIds.includes('session-restore-1'))
  assert.equal((await service.listTrash()).length, 0)
})

test('undo restores every member of an operation in one step', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-parent-1' })
  const child = await addSession({ home, id: 'session-child-1', origin: 'subagent', parentSession: 'session-parent-1' })
  const workspace = makeWorkspace('ws-1', ['session-parent-1', 'session-child-1'])
  const { ctx } = makeCtx({ snapshots: [parent, child], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-parent-1' })
  assert.equal(deleted.entries.length, 2)
  assert.equal(await pathExists(parent.dir), false)
  assert.equal(await pathExists(child.dir), false)

  const undone = await service.undoOperation({ operationId: deleted.operationId })
  assert.equal(undone.restored.length, 2)
  assert.equal(await pathExists(parent.dir), true)
  assert.equal(await pathExists(child.dir), true)
  assert.equal((await service.listTrash()).length, 0)
  assert.ok(workspace.sessionIds.includes('session-parent-1'))
  assert.ok(workspace.sessionIds.includes('session-child-1'))
})

test('activity gate: a running session is refused (live) and nothing is written', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-running-1' })
  const workspace = makeWorkspace('ws-1', ['session-running-1'])
  const activity = new Map([['session-running-1', [{ kind: 'turn' }]]])
  const { ctx, events } = makeCtx({ snapshots: [session], workspaces: [workspace], activity })
  const service = makeService(ctx, home)
  await service.init()

  const error = await expectRejectCode(service.trashSession({ sessionId: 'session-running-1' }), 'live')
  assert.equal(error.details.active[0].sessionId, 'session-running-1')
  assert.equal(await pathExists(session.dir), true)
  assert.deepEqual(workspace.sessionIds, ['session-running-1'])
  assert.equal(events.length, 0)
  assert.equal(await pathExists(trashEntriesRoot(home)), true)
  assert.equal((await service.listTrash()).length, 0)
  assert.equal((await unfinishedOperations(home)).length, 0)
})

test('a family with one active descendant is refused whole (family-protected)', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-parent-2' })
  const child = await addSession({ home, id: 'session-child-2', origin: 'subagent', parentSession: 'session-parent-2' })
  const activity = new Map([['session-child-2', [{ kind: 'subagent' }]]])
  const { ctx } = makeCtx({ snapshots: [parent, child], activity })
  const service = makeService(ctx, home)
  await service.init()

  const error = await expectRejectCode(service.trashSession({ sessionId: 'session-parent-2' }), 'family-protected')
  assert.equal(error.details.active[0].sessionId, 'session-child-2')
  assert.equal(await pathExists(parent.dir), true)
  assert.equal(await pathExists(child.dir), true)
  assert.equal((await service.listTrash()).length, 0)
})

test('lineage moves subagents together but leaves forks behind', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-parent-3' })
  const child = await addSession({ home, id: 'session-child-3', origin: 'subagent', parentSession: 'session-parent-3' })
  const grandchild = await addSession({ home, id: 'session-grandchild-3', origin: 'subagent', parentSession: 'session-child-3' })
  const fork = await addSession({ home, id: 'session-fork-3', parentSession: 'session-parent-3' })
  const { ctx } = makeCtx({ snapshots: [parent, child, grandchild, fork] })
  const service = makeService(ctx, home)
  await service.init()

  const estimate = await service.estimate({ sessionId: 'session-parent-3' })
  assert.equal(estimate.ok, true)
  assert.equal(estimate.targetCount, 3)
  assert.deepEqual([...estimate.descendants].sort(), ['session-child-3', 'session-grandchild-3'])

  const deleted = await service.trashSession({ sessionId: 'session-parent-3' })
  assert.equal(deleted.entries.length, 3)
  assert.equal(await pathExists(parent.dir), false)
  assert.equal(await pathExists(child.dir), false)
  assert.equal(await pathExists(grandchild.dir), false)
  assert.equal(await pathExists(fork.dir), true, 'a fork is an independent conversation')
})

test('live but idle session: evicted from the live store, write handle closed, row removed', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-live-idle-1' })
  const header = { version: 4, id: 'session-live-idle-1', createdAt: 1700000000000, cwd: 'C:\\proj\\app', isSeeded: false }
  const { ctx, events, liveMap, writers } = makeCtx({
    snapshots: [session],
    lives: [{ id: 'session-live-idle-1', header }],
  })
  const writer = { closed: false, async close() { this.closed = true } }
  writers.set('session-live-idle-1', writer)
  const service = makeService(ctx, home)
  await service.init()

  const result = await service.trashSession({ sessionId: 'session-live-idle-1' })
  assert.equal(result.entries.length, 1)
  assert.equal(liveMap.has('session-live-idle-1'), false, 'the live store must no longer hold the session')
  assert.equal(writer.closed, true, 'the persistence write handle must be closed before the move')
  assert.equal(await pathExists(session.dir), false)
  assert.ok(events.some(([event, id]) => event === 'api-session/removed' && id === 'session-live-idle-1'))
})

test('live session we cannot evict is refused (fail closed)', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-live-stuck-1' })
  const { ctx, liveMap } = makeCtx({ snapshots: [session], lives: [{ id: 'session-live-stuck-1', header: { version: 4, id: 'session-live-stuck-1' } }] })
  ctx.sessions.liveEntryFor = () => undefined // no detach path exposed
  const service = makeService(ctx, home)
  await service.init()

  await expectRejectCode(service.trashSession({ sessionId: 'session-live-stuck-1' }), 'live')
  assert.equal(await pathExists(session.dir), true)
  assert.equal(liveMap.has('session-live-stuck-1'), true)
  assert.equal((await service.listTrash()).length, 0)
})

test('activity gate unavailable: deletion is refused, nothing moved', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-no-gate-1' })
  const { ctx } = makeCtx({ snapshots: [session] })
  ctx.waterfall = undefined
  const service = makeService(ctx, home)
  await service.init()

  await expectRejectCode(service.trashSession({ sessionId: 'session-no-gate-1' }), 'activity-unavailable')
  assert.equal(await pathExists(session.dir), true)
  assert.equal((await service.listTrash()).length, 0)
})

test('failure mid-batch rolls the already-moved member back and re-attaches it', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-parent-rb' })
  const child = await addSession({ home, id: 'session-child-rb', origin: 'subagent', parentSession: 'session-parent-rb' })
  const workspace = makeWorkspace('ws-rb', ['session-parent-rb', 'session-child-rb'])
  const { ctx, events } = makeCtx({ snapshots: [parent, child], workspaces: [workspace] })
  let injected = false
  const moveDirectory = async (from, to) => {
    if (!injected && from === child.dir) {
      injected = true
      throw new Error('simulated rename failure')
    }
    return moveDirectoryWithRetry(from, to)
  }
  const service = makeService(ctx, home, { moveDirectory })
  await service.init()

  const error = await expectRejectCode(service.trashSession({ sessionId: 'session-parent-rb' }), 'internal')
  assert.equal(error.code, 'internal')
  assert.equal(await pathExists(parent.dir), true, 'the moved parent must be back')
  assert.equal(await pathExists(child.dir), true, 'the child never moved')
  assert.ok(workspace.sessionIds.includes('session-parent-rb'), 'workspace accounting is restored')
  assert.equal((await service.listTrash()).length, 0)
  assert.equal((await unfinishedOperations(home)).length, 0)
  assert.equal(events.some(([event]) => event === 'api-session/removed'), false, 'a rolled-back operation announces nothing as deleted')
})

test('crash replay: an executing journal is rolled back on the next startup', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-crash-1' })
  const workspace = makeWorkspace('ws-crash', [])
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })

  // Simulate a crash right after the move + manifest row were written:
  const entryId = 'tr_manual_0001'
  const entryDir = join(trashEntriesRoot(home), entryId)
  await mkdir(trashEntriesRoot(home), { recursive: true })
  await rename(session.dir, entryDir)
  await mkdir(join(pluginRoot(home), 'trash'), { recursive: true })
  await writeFile(manifestPath(home), JSON.stringify({
    schemaVersion: 1,
    entries: [{
      entryId, sessionId: 'session-crash-1', projectDir: '--C-proj-app--',
      sessionDirName: 'session-crash-1', workspaceId: 'ws-crash', sizeBytes: 5,
      deletedAt: Date.now(), origin: 'user',
    }],
  }), 'utf8')
  await mkdir(journalDir(home), { recursive: true })
  const crashed = {
    schemaVersion: 1, operationId: 'op_crash_0001', kind: 'trash', phase: 'executing',
    startedAt: Date.now(), updatedAt: Date.now(),
    targets: [{ sessionId: 'session-crash-1', directory: session.dir, bytes: 5, files: 1, entryId }],
    steps: [
      { key: 'detach-workspace', target: 'session-crash-1', state: 'done', undo: { type: 'attach-workspace', workspaceId: 'ws-crash' } },
      { key: 'move-directory', target: 'session-crash-1', state: 'done', undo: { type: 'move-back', from: entryDir, to: session.dir } },
      { key: 'manifest-add', target: 'session-crash-1', state: 'done', undo: { type: 'manifest-remove', entryId } },
    ],
  }
  await writeFile(join(journalDir(home), 'op_crash_0001.json'), JSON.stringify(crashed), 'utf8')

  const service = makeService(ctx, home)
  await service.init()

  assert.equal(await pathExists(session.dir), true, 'replay must put the directory back')
  assert.equal(await pathExists(entryDir), false)
  assert.ok(workspace.sessionIds.includes('session-crash-1'), 'replay must re-attach the workspace')
  assert.equal((await unfinishedOperations(home)).length, 0)
})

test('crash replay: a committed journal without its done marker is settled, not rolled back', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-crash-2' })
  const { ctx } = makeCtx({ snapshots: [session] })
  await mkdir(journalDir(home), { recursive: true })
  await writeFile(join(journalDir(home), 'op_committed_0002.json'), JSON.stringify({
    schemaVersion: 1, operationId: 'op_committed_0002', kind: 'trash', phase: 'committed',
    targets: [], steps: [],
  }), 'utf8')
  const service = makeService(ctx, home)
  await service.init()
  assert.equal((await unfinishedOperations(home)).length, 0)
})

test('estimate reports the family and byte size; refuses politely when active', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-parent-e' })
  const child = await addSession({ home, id: 'session-child-e', origin: 'subagent', parentSession: 'session-parent-e' })
  const activity = new Map([['session-parent-e', [{ kind: 'job' }]]])
  const { ctx } = makeCtx({ snapshots: [parent, child], activity })
  const service = makeService(ctx, home)
  await service.init()

  const active = await service.estimate({ sessionId: 'session-parent-e' })
  assert.equal(active.ok, false)
  assert.equal(active.code, 'live')

  activity.clear()
  const ready = await service.estimate({ sessionId: 'session-parent-e' })
  assert.equal(ready.ok, true)
  assert.equal(ready.targetCount, 2)
  assert.equal(ready.descendants.length, 1)
  assert.ok(ready.bytes > 0)
  assert.ok(ready.files >= 4)
})

test('purge permanently removes trash entries, and refuses unknown ids', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-purge-1' })
  const { ctx } = makeCtx({ snapshots: [session] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-purge-1' })
  const entryId = deleted.entries[0].entryId
  const entryDir = join(trashEntriesRoot(home), entryId)
  assert.equal(await pathExists(entryDir), true)

  const purged = await service.purgeEntries({ entryIds: [entryId] })
  assert.equal(purged.purged, 1)
  assert.ok(purged.freedBytes > 0)
  assert.equal(await pathExists(entryDir), false)
  assert.equal((await service.listTrash()).length, 0)
  await expectRejectCode(service.purgeEntries({ entryIds: ['tr_missing_0001'] }), 'not-found')
})

test('restore refuses to overwrite an existing directory and keeps the trash entry intact', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-conflict-1' })
  const { ctx } = makeCtx({ snapshots: [session] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-conflict-1' })
  const entryId = deleted.entries[0].entryId
  await mkdir(session.dir, { recursive: true })
  await writeFile(join(session.dir, 'foreign.txt'), 'do not overwrite', 'utf8')

  await expectRejectCode(service.restoreEntries({ entryIds: [entryId] }), 'path-refused')
  assert.equal(await pathExists(join(trashEntriesRoot(home), entryId)), true)
  assert.equal((await service.listTrash()).length, 1)
})

test('unknown session, invalid ids and wrong path names are refused', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-known-1' })
  const { ctx } = makeCtx({ snapshots: [session] })
  const service = makeService(ctx, home)
  await service.init()

  await expectRejectCode(service.trashSession({ sessionId: 'session-nope' }), 'not-found')
  await expectRejectCode(service.trashSession({ sessionId: '../escape' }), 'bad-request')
  await expectRejectCode(service.trashSession({}), 'bad-request')
})

test('a snapshot whose log path does not match the encoded id is refused', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-real-1' })
  const forged = {
    snapshot: {
      header: { ...session.snapshot.header, id: 'session-forged-1' },
      location: { kind: 'jsonl', path: session.logPath },
      revision: 'x',
    },
  }
  const { ctx } = makeCtx({ snapshots: [forged] })
  const service = makeService(ctx, home)
  await service.init()

  const error = await expectRejectCode(service.trashSession({ sessionId: 'session-forged-1' }), 'path-refused')
  assert.equal(error.code, 'path-refused')
  assert.equal(await pathExists(session.dir), true)
})

test('a second operation while one is running gets busy', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const first = await addSession({ home, id: 'session-busy-1' })
  const second = await addSession({ home, id: 'session-busy-2' })
  const { ctx } = makeCtx({ snapshots: [first, second] })
  let release
  const gate = new Promise(resolve => { release = resolve })
  const moveDirectory = async (from, to) => {
    await gate
    return moveDirectoryWithRetry(from, to)
  }
  const service = makeService(ctx, home, { moveDirectory })
  await service.init()

  const running = service.trashSession({ sessionId: 'session-busy-1' })
  await new Promise(resolve => setTimeout(resolve, 30))
  await expectRejectCode(service.trashSession({ sessionId: 'session-busy-2' }), 'busy')
  await expectRejectCode(service.listTrash(), 'busy')
  release()
  const result = await running
  assert.equal(result.entries.length, 1)
  assert.equal(await pathExists(second.dir), true)
})

test('reconcile adopts an orphan trash directory and refuses to restore it (unknown original path)', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const { ctx } = makeCtx({ snapshots: [] })
  const service = makeService(ctx, home)
  await service.init()

  const entryId = 'tr_orphan_0009'
  const entryDir = join(trashEntriesRoot(home), entryId)
  await mkdir(entryDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-1' })
  // Move the session directory into the orphan entry so its header is readable.
  await rename(session.dir, entryDir + '-tmp')
  await writeFile(join(entryDir, 'session.v4.jsonl'), await readFile(join(entryDir + '-tmp', 'session.v4.jsonl')))
  await (await import('node:fs/promises')).rm(entryDir + '-tmp', { recursive: true, force: true })

  const rows = await service.listTrash()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].unreadable, true)
  await expectRejectCode(service.restoreEntries({ entryIds: [entryId] }), 'unreadable')
})
test('fast header path: sessionQuery.listSessions is used instead of scanning persistence.list', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-fast-parent' })
  const child = await addSession({ home, id: 'session-fast-child', origin: 'subagent', parentSession: 'session-fast-parent' })
  const { ctx } = makeCtx({ snapshots: [parent, child] })
  let persistedListCalls = 0
  ctx.sessionPersistence.list = async () => { persistedListCalls += 1; throw new Error('slow scan must not be used') }
  const sessionQuery = {
    listSessions: async () => [{ header: parent.snapshot.header }, { header: child.snapshot.header }],
  }
  const baseGet = ctx.get
  ctx.get = name => (name === 'sessionQuery' ? sessionQuery : baseGet(name))

  const service = makeService(ctx, home)
  await service.init()
  const estimate = await service.estimate({ sessionId: 'session-fast-parent' })
  assert.equal(estimate.ok, true)
  assert.equal(estimate.targetCount, 2)
  assert.equal(persistedListCalls, 0)

  const deleted = await service.trashSession({ sessionId: 'session-fast-parent' })
  assert.equal(deleted.entries.length, 2)
  assert.equal(persistedListCalls, 0)
  assert.equal(await pathExists(parent.dir), false)
  assert.equal(await pathExists(child.dir), false)
})

test('family restore from a child entry normalises to the root and restores every generation', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-famrestore-parent' })
  const child = await addSession({ home, id: 'session-famrestore-child', origin: 'subagent', parentSession: 'session-famrestore-parent' })
  const grandchild = await addSession({ home, id: 'session-famrestore-grandchild', origin: 'subagent', parentSession: 'session-famrestore-child' })
  const workspace = makeWorkspace('ws-famrestore', [
    'session-famrestore-parent', 'session-famrestore-child', 'session-famrestore-grandchild',
  ])
  const { ctx } = makeCtx({ snapshots: [parent, child, grandchild], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-famrestore-parent' })
  assert.equal(deleted.entries.length, 3)
  const childEntry = deleted.entries.find(entry => entry.sessionId === 'session-famrestore-child')
  assert.equal(childEntry.parentSessionId, 'session-famrestore-parent')

  const restoredByChild = await service.restoreEntries({ entryIds: [childEntry.entryId] })
  assert.equal(restoredByChild.restored.length, 3)
  assert.equal(await pathExists(parent.dir), true)
  assert.equal(await pathExists(child.dir), true)
  assert.equal(await pathExists(grandchild.dir), true)
  assert.equal((await service.listTrash()).length, 0)
  assert.ok(workspace.sessionIds.includes('session-famrestore-parent'))
  assert.ok(workspace.sessionIds.includes('session-famrestore-child'))
  assert.ok(workspace.sessionIds.includes('session-famrestore-grandchild'))
  assert.deepEqual(
    [...(await auditRecords(home)).at(-1).sessions].sort(),
    ['session-famrestore-child', 'session-famrestore-grandchild', 'session-famrestore-parent'],
  )

  // Now name only the root; it must still restore the entire family.
  const again = await service.trashSession({ sessionId: 'session-famrestore-parent' })
  assert.equal(again.entries.length, 3)
  const restoredByRoot = await service.restoreEntries({
    entryIds: [again.entries.find(entry => entry.sessionId === 'session-famrestore-parent').entryId],
  })
  assert.equal(restoredByRoot.restored.length, 3)
  assert.equal(await pathExists(parent.dir), true)
  assert.equal(await pathExists(child.dir), true)
  assert.equal(await pathExists(grandchild.dir), true)
  assert.equal((await service.listTrash()).length, 0)
})

test('family purge from either root or child updates and removes the whole family', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parentA = await addSession({ home, id: 'session-fampurge-parent-a' })
  const childA = await addSession({ home, id: 'session-fampurge-child-a', origin: 'subagent', parentSession: 'session-fampurge-parent-a' })
  const parentB = await addSession({ home, id: 'session-fampurge-parent-b' })
  const grandchildB = await addSession({ home, id: 'session-fampurge-grandchild-b', origin: 'subagent', parentSession: 'session-fampurge-parent-b' })
  const { ctx } = makeCtx({ snapshots: [parentA, childA, parentB, grandchildB] })
  const service = makeService(ctx, home)
  await service.init()

  const deletedA = await service.trashSession({ sessionId: 'session-fampurge-parent-a' })
  assert.equal(deletedA.entries.length, 2)
  const childEntryA = deletedA.entries.find(entry => entry.sessionId === 'session-fampurge-child-a')
  const purgedByChild = await service.purgeEntries({ entryIds: [childEntryA.entryId] })
  assert.equal(purgedByChild.purged, 2)
  for (const entry of deletedA.entries) {
    assert.equal(await pathExists(join(trashEntriesRoot(home), entry.entryId)), false)
  }
  await expectRejectCode(service.restoreEntries({ entryIds: [childEntryA.entryId] }), 'not-found')

  const deletedB = await service.trashSession({ sessionId: 'session-fampurge-parent-b' })
  assert.equal(deletedB.entries.length, 2)
  const parentEntryB = deletedB.entries.find(entry => entry.sessionId === 'session-fampurge-parent-b')
  const purgedByRoot = await service.purgeEntries({ entryIds: [parentEntryB.entryId] })
  assert.equal(purgedByRoot.purged, 2)
  for (const entry of deletedB.entries) {
    assert.equal(await pathExists(join(trashEntriesRoot(home), entry.entryId)), false)
  }
  assert.equal((await service.listTrash()).length, 0)
  assert.equal((await auditRecords(home)).at(-1).action, 'purge')
  assert.equal((await auditRecords(home)).at(-1).sessions.length, 2)
})

test('trash listing enriches entries with workspace identity or original project path from the moved log', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const alpha = await addSession({ home, id: 'session-project-alpha', cwd: 'C:\\work\\alpha', projectKey: '--C-work-alpha--' })
  const beta = await addSession({ home, id: 'session-project-beta', cwd: 'D:\\work\\beta', projectKey: '--D-work-beta--' })
  const unassigned = await addSession({ home, id: 'session-project-unassigned', cwd: '', projectKey: '_no-cwd' })
  // Current DSH writes session.v4.jsonl.zstd; a moved log whose workspace is
  // gone must still yield its original project from the compressed header.
  const gamma = await addSession({
    home, id: 'session-project-gamma', cwd: 'E:\\work\\gamma', projectKey: '--E-work-gamma--', compressed: true,
  })
  const workspace = makeWorkspace('ws-project-alpha', ['session-project-alpha'], 'C:\\work\\alpha')
  workspace.title = 'Alpha app'
  const { ctx } = makeCtx({ snapshots: [alpha, beta, unassigned, gamma], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  for (const sessionId of ['session-project-alpha', 'session-project-beta', 'session-project-unassigned', 'session-project-gamma']) {
    await service.trashSession({ sessionId })
  }
  const rows = await service.listTrash()
  const row = sessionId => rows.find(entry => entry.sessionId === sessionId)
  assert.equal(row('session-project-alpha').projectKey, 'path:c:/work/alpha')
  assert.equal(row('session-project-alpha').projectName, 'Alpha app')
  assert.equal(row('session-project-alpha').projectPath, 'C:\\work\\alpha')
  assert.equal(row('session-project-beta').projectKey, 'path:d:/work/beta')
  assert.equal(row('session-project-beta').projectName, 'beta', 'a removed workspace falls back to the original header cwd basename')
  assert.equal(row('session-project-beta').projectPath, 'D:\\work\\beta')
  assert.equal(row('session-project-beta').title, '')
  assert.equal(row('session-project-unassigned').projectKey, 'unassigned:_no-cwd')
  assert.equal(row('session-project-unassigned').projectName, '')
  assert.equal(row('session-project-unassigned').projectPath, '')
  assert.equal(row('session-project-gamma').projectKey, 'path:e:/work/gamma')
  assert.equal(row('session-project-gamma').projectName, 'gamma',
    'a compressed log header is decoded when its workspace is gone')
  assert.equal(row('session-project-gamma').projectPath, 'E:\\work\\gamma')
  assert.equal(row('session-project-gamma').title, '')

  workspace.title = 'Alpha renamed'
  assert.equal((await service.listTrash()).find(entry => entry.sessionId === 'session-project-alpha').projectName, 'Alpha renamed',
    'a workspace rename is reflected without moving or rewriting trash')
})

test('concurrent listing keeps each entry paired with its own header (shared read buffer regression)', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  // Enough rows that project resolution runs them through one Promise.all: a
  // shared read buffer would let one entry's bytes leak into another's header.
  const ids = []
  const snapshots = []
  for (let index = 0; index < 8; index += 1) {
    const id = `session-parallel-${index}`
    ids.push(id)
    snapshots.push(await addSession({
      home,
      id,
      cwd: `C:\\work\\p${index}`,
      projectKey: `--C-work-p${index}--`,
    }))
  }
  const { ctx } = makeCtx({ snapshots })
  const service = makeService(ctx, home)
  await service.init()
  for (const sessionId of ids) await service.trashSession({ sessionId })

  for (let round = 0; round < 3; round += 1) {
    const rows = await service.listTrash()
    assert.equal(rows.length, ids.length)
    for (const row of rows) {
      const index = ids.indexOf(row.sessionId)
      assert.equal(row.projectKey, `path:c:/work/p${index}`, `${row.sessionId} must keep its own project on round ${round}`)
      assert.equal(row.projectPath, `C:\\work\\p${index}`)
    }
  }
})

test('crash mid-purge: the next startup finishes removing the leftovers and clears the journal', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const first = await addSession({ home, id: 'session-resume-1' })
  const second = await addSession({ home, id: 'session-resume-2' })
  const { ctx } = makeCtx({ snapshots: [first, second] })
  const service = makeService(ctx, home)
  await service.init()
  await service.trashSession({ sessionId: 'session-resume-1' })
  await service.trashSession({ sessionId: 'session-resume-2' })
  const rows = await service.listTrash()
  assert.equal(rows.length, 2)

  // Rewrite the journal as a purge that died after the first directory was
  // removed but before the commit marker landed: entry one is already gone,
  // entry two is still on disk and the manifest still lists both.
  const [gone, leftover] = rows
  const leftoverDir = join(trashEntriesRoot(home), leftover.entryId)
  assert.equal(await pathExists(join(trashEntriesRoot(home), gone.entryId)), true)
  await rm(join(trashEntriesRoot(home), gone.entryId), { recursive: true, force: true })
  assert.equal(await pathExists(leftoverDir), true)

  const crashed = {
    schemaVersion: 1, operationId: 'op_resume_purge', kind: 'purge', phase: 'executing',
    startedAt: Date.now(), updatedAt: Date.now(),
    targets: rows.map(row => ({ sessionId: row.sessionId, entryId: row.entryId })),
    steps: [],
  }
  await mkdir(journalDir(home), { recursive: true })
  await writeFile(join(journalDir(home), 'op_resume_purge.json'), JSON.stringify(crashed), 'utf8')

  const restarted = makeService(ctx, home)
  await restarted.init()

  assert.equal(await pathExists(leftoverDir), false, 'resume must remove the remaining trash directory')
  assert.equal((await unfinishedOperations(home)).length, 0, 'resume must clear the journal')
  const manifest = JSON.parse(await readFile(manifestPath(home), 'utf8'))
  assert.deepEqual(manifest.entries, [], 'resume must drop every purged row from the manifest')
  assert.equal((await restarted.listTrash()).length, 0)
})

test('workspace directory resolves through the DSH 0.4 environment store, with a legacy path fallback', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({
    home, id: 'session-env-live', cwd: 'C:\\work\\header-cwd', projectKey: '--C-work-header-cwd--',
  })
  // DSH 0.4 shape: the workspace entity has no `path` or `status`. Its main
  // directory is the default environment's first resource, served only by the
  // registry's environment store.
  const workspace = makeWorkspace('ws-env-live', ['session-env-live'], 'F:\\work\\main')
  workspace.title = 'Environment project'
  assert.equal('path' in workspace, false, 'fixture must mirror DSH 0.4: Workspace no longer carries path')
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()
  await service.trashSession({ sessionId: 'session-env-live' })

  let rows = await service.listTrash()
  assert.equal(rows[0].projectPath, 'F:\\work\\main', 'the environment main directory wins over the session header cwd')
  assert.equal(rows[0].projectKey, 'path:f:/work/main')
  assert.equal(rows[0].projectName, 'Environment project')
  workspace.title = 'Renamed environment project'
  rows = await service.listTrash()
  assert.equal(rows[0].projectName, 'Renamed environment project', 'the workspace title is still resolved live')

  // Legacy registry (0.3): no environment store, directory on the entity.
  const legacy = { id: 'ws-legacy', path: 'G:\\work\\legacy', title: 'Legacy project', sessionIds: [] }
  assert.equal(workspaceDirectory({ get: () => ({ get: () => legacy }) }, legacy), 'G:\\work\\legacy')
  // A failing environment lookup must not hide the legacy field.
  const brokenStore = {
    environments: { mainDirectory() { throw new Error('environment store unavailable') } },
  }
  assert.equal(
    workspaceDirectory({ get: () => brokenStore }, { ...legacy, defaultEnvironmentId: 'env-legacy' }),
    'G:\\work\\legacy',
  )
  // With neither source the caller must get '' and fall back to the log header.
  assert.equal(workspaceDirectory({ get: () => ({}) }, { id: 'ws-no-path', title: 'No path' }), '')
  assert.equal(workspaceDirectory({ get: () => ({}) }, undefined), '')
})

test('restore reports a removed workspace and reattach recreates it from the recorded folder', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-1', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan', ['session-orphan-1'], projectDir)
  workspace.title = 'My Project'
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-1', title: 'Orphan chat' })
  const entryId = deleted.entries[0].entryId
  // The trash entry remembers the project it came from.
  assert.equal(deleted.entries[0].workspaceTitle, 'My Project')
  assert.equal(deleted.entries[0].workspacePath, projectDir)

  // The user removes the project from DSH while the session is in the trash.
  workspaces.splice(0, workspaces.length)

  const restored = await service.restoreEntries({ entryIds: [entryId] })
  assert.equal(restored.restored.length, 1)
  assert.deepEqual(restored.restored[0].workspace, {
    status: 'missing', workspaceId: 'ws-orphan', title: 'My Project', path: projectDir, canRecreate: true,
  })
  assert.equal(await pathExists(session.dir), true, 'the session files are restored')
  assert.equal((await service.listTrash()).length, 0)
  assert.equal(workspaces.length, 0, 'restore does not silently resurrect the workspace')

  // The explicit user action recreates the workspace and attaches the session.
  const attached = await service.reattachWorkspace({
    sessionId: 'session-orphan-1', workspaceId: 'ws-orphan', path: projectDir, title: 'My Project',
  })
  assert.equal(attached.workspace.title, 'My Project')
  assert.equal(workspaces.length, 1)
  assert.ok(workspaces[0].sessionIds.includes('session-orphan-1'))
  assert.deepEqual(workspaces[0].calls, [['attach', 'session-orphan-1']])
})

test('restore reports a removed workspace whose folder is gone and reattach refuses to recreate it', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-2', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan-2', ['session-orphan-2'], projectDir)
  workspace.title = 'Gone Project'
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-2', title: 'Gone chat' })
  workspaces.splice(0, workspaces.length)
  await rm(projectDir, { recursive: true, force: true })

  const restored = await service.restoreEntries({ entryIds: [deleted.entries[0].entryId] })
  assert.deepEqual(restored.restored[0].workspace, {
    status: 'missing', workspaceId: 'ws-orphan-2', title: 'Gone Project', path: projectDir, canRecreate: false,
  })
  await expectRejectCode(
    service.reattachWorkspace({ sessionId: 'session-orphan-2', path: projectDir, title: 'Gone Project' }),
    'project-folder-missing',
  )
  assert.equal(workspaces.length, 0, 'no workspace is resurrected')
})

test('restore still reports attached when the workspace exists, and reattach is idempotent', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-orphan-3' })
  const workspace = makeWorkspace('ws-still', ['session-orphan-3'])
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-3', title: 'Still chat' })
  const restored = await service.restoreEntries({ entryIds: [deleted.entries[0].entryId] })
  assert.deepEqual(restored.restored[0].workspace, { status: 'attached', workspaceId: 'ws-still' })
  assert.ok(workspace.sessionIds.includes('session-orphan-3'))

  // A second attach to the same live workspace keeps one membership and one workspace.
  const again = await service.reattachWorkspace({ sessionId: 'session-orphan-3', workspaceId: 'ws-still' })
  assert.equal(again.workspace.id, 'ws-still')
  assert.equal(workspaces.length, 1)
  assert.equal(workspace.sessionIds.filter(id => id === 'session-orphan-3').length, 1)
})

test('reattach reports workspace-unavailable when the registry cannot create or attach', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-4', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan-4', ['session-orphan-4'], projectDir)
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-4', title: 'Unavailable chat' })
  workspaces.splice(0, workspaces.length)

  // A registry whose create() throws is reported as retryable unavailable.
  const originalCreate = ctx.workspaceRegistry.create
  ctx.workspaceRegistry.create = async () => { throw new Error('registry is read-only') }
  await expectRejectCode(
    service.reattachWorkspace({ sessionId: 'session-orphan-4', path: projectDir, title: 'Project' }),
    'workspace-unavailable',
  )
  ctx.workspaceRegistry.create = originalCreate

  // A created workspace that refuses the attach is also reported, not swallowed.
  ctx.workspaceRegistry.create = async (path) => {
    const created = makeWorkspace('ws-refusing', [], path)
    created.attachSession = async () => { throw new Error('owned by another workspace') }
    workspaces.push(created)
    return created
  }
  await expectRejectCode(
    service.reattachWorkspace({ sessionId: 'session-orphan-4', path: projectDir, title: 'Project' }),
    'workspace-unavailable',
  )
  await expectRejectCode(
    service.reattachWorkspace({ sessionId: 'bad/id', path: projectDir }),
    'bad-request',
  )
  void deleted
})

test('restore reports failed when the surviving workspace refuses the attach', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-5', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan-5', ['session-orphan-5'], projectDir)
  workspace.title = 'Busy Project'
  workspace.attachSession = async () => { throw new Error('owned by another workspace') }
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-5', title: 'Failed chat' })
  const restored = await service.restoreEntries({ entryIds: [deleted.entries[0].entryId] })
  assert.deepEqual(restored.restored[0].workspace, {
    status: 'failed', workspaceId: 'ws-orphan-5', title: 'Busy Project', path: projectDir, canRecreate: false,
  })
  assert.equal(await pathExists(session.dir), true, 'a refused reattach never loses the restored session')
})

test('a legacy trash entry without the workspace snapshot falls back to the moved log header', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'legacy-project')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-6', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan-6', ['session-orphan-6'], projectDir)
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-6', title: 'Legacy chat' })
  const entryId = deleted.entries[0].entryId
  // Simulate a manifest written by v0.3.0, before workspaceTitle/workspacePath existed.
  const raw = JSON.parse(await readFile(manifestPath(home), 'utf8'))
  delete raw.entries[0].workspaceTitle
  delete raw.entries[0].workspacePath
  await writeFile(manifestPath(home), JSON.stringify(raw, null, 2), 'utf8')
  workspaces.splice(0, workspaces.length)

  const restored = await service.restoreEntries({ entryIds: [entryId] })
  assert.equal(restored.restored[0].workspace.title, 'legacy-project')
  assert.equal(restored.restored[0].workspace.path, projectDir)
  assert.equal(restored.restored[0].workspace.canRecreate, true)
})

test('reattach reports session-owned when another workspace already accounts the restored session', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-folder')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-orphan-7', cwd: projectDir })
  const workspace = makeWorkspace('ws-orphan-7', ['session-orphan-7'], projectDir)
  workspace.title = 'Old Project'
  const workspaces = [workspace]
  const { ctx } = makeCtx({ snapshots: [session], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const deleted = await service.trashSession({ sessionId: 'session-orphan-7', title: 'Moved chat' })
  workspaces.splice(0, workspaces.length)
  await service.restoreEntries({ entryIds: [deleted.entries[0].entryId] })
  // The user assigns the restored session to another project before retrying.
  const other = makeWorkspace('ws-other', ['session-orphan-7'], join(home, 'other-project'))
  workspaces.push(other)

  await expectRejectCode(
    service.reattachWorkspace({ sessionId: 'session-orphan-7', path: projectDir, title: 'Old Project' }),
    'session-owned',
  )
  assert.equal(other.sessionIds.filter(id => id === 'session-orphan-7').length, 1, 'the other workspace keeps the session')
})

test('deleteWorkspaceSessions deletes workspace members only and keeps the workspace, its environment, and project files', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'project-files')
  await mkdir(projectDir, { recursive: true })
  await writeFile(join(projectDir, 'keep.txt'), 'project file', 'utf8')

  const root = await addSession({ home, id: 'session-ws-root', cwd: projectDir })
  const child = await addSession({ home, id: 'session-ws-child', cwd: projectDir, origin: 'subagent', parentSession: 'session-ws-root' })
  const side = await addSession({ home, id: 'session-ws-side', cwd: projectDir, origin: 'side', parentSession: 'session-ws-root' })
  const fork = await addSession({ home, id: 'session-ws-fork', cwd: projectDir, parentSession: 'session-ws-root' })
  const otherSession = await addSession({ home, id: 'session-other', cwd: join(home, 'other-project') })
  const headers = [
    { id: 'session-ws-root' },
    { id: 'session-ws-child', origin: 'subagent', parentSession: 'session-ws-root' },
    { id: 'session-ws-side', origin: 'side', parentSession: 'session-ws-root' },
    { id: 'session-ws-fork', parentSession: 'session-ws-root' },
  ]
  const workspace = makeWorkspace(
    'ws-target',
    ['session-ws-root', 'session-ws-child', 'session-ws-side', 'session-ws-fork'],
    projectDir,
    headers,
  )
  workspace.title = 'Target Workspace'
  const other = makeWorkspace('ws-other', ['session-other'], join(home, 'other-project'), [{ id: 'session-other' }])
  const { ctx, calls, events } = makeCtx({
    snapshots: [root, child, side, fork, otherSession],
    workspaces: [workspace, other],
  })
  let workspaceDeleted = false
  ctx.workspaceRegistry.delete = async () => {
    workspaceDeleted = true
    return true
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-target' })

  assert.equal(outcome.deleted, 4)
  assert.equal(outcome.remaining, 0)
  assert.deepEqual(outcome.failed, [])
  assert.deepEqual(
    [...outcome.deletedSessionIds].sort(),
    ['session-ws-child', 'session-ws-fork', 'session-ws-root', 'session-ws-side'],
  )
  // Subagent and side descendants are removed by their creator's deletion;
  // the ordinary fork is a separate root and must be deleted explicitly.
  assert.deepEqual(
    calls.filter(call => call[0] === 'delete-session'),
    [['delete-session', 'session-ws-root'], ['delete-session', 'session-ws-fork']],
  )
  assert.equal(workspaceDeleted, false, 'the workspace registration must never be deleted')
  assert.equal(ctx.workspaceRegistry.get('ws-target'), workspace)
  assert.equal(workspace.title, 'Target Workspace')
  assert.equal(workspaceDirectory(ctx, workspace), projectDir)
  assert.deepEqual(workspace.sessionIds, [])
  assert.deepEqual(
    events.filter(event => event[0] === 'api-session/removed').map(event => event[1]).sort(),
    ['session-ws-child', 'session-ws-fork', 'session-ws-root', 'session-ws-side'],
  )
  assert.deepEqual(other.sessionIds, ['session-other'])
  assert.equal(await pathExists(join(projectDir, 'keep.txt')), true)
  assert.equal(await pathExists(root.logPath), true, 'the plugin must not remove files itself')

  const audit = await auditRecords(home)
  assert.equal(audit.at(-1).action, 'delete-workspace-sessions')
  assert.equal(audit.at(-1).ok, true)
  assert.equal(audit.at(-1).workspaceId, 'ws-target')
  assert.equal(audit.at(-1).failed, 0)
})

test('deleteWorkspaceSessions reports a partial failure without hiding deleted roots', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const first = await addSession({ home, id: 'session-partial-1' })
  const second = await addSession({ home, id: 'session-partial-2' })
  const workspace = makeWorkspace('ws-partial', ['session-partial-1', 'session-partial-2'], 'C:\\proj\\app', [
    { id: 'session-partial-1' },
    { id: 'session-partial-2' },
  ])
  const { ctx } = makeCtx({ snapshots: [first, second], workspaces: [workspace] })
  const originalDeleteSession = ctx.workspaceRegistry.deleteSession
  ctx.workspaceRegistry.deleteSession = async (sessionId) => {
    if (sessionId === 'session-partial-1') {
      throw Object.assign(new Error('session is still owned by another process'), { code: 'session-owned' })
    }
    return originalDeleteSession(sessionId)
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-partial' })

  assert.equal(outcome.deleted, 1)
  assert.equal(outcome.remaining, 1)
  assert.deepEqual(outcome.deletedSessionIds, ['session-partial-2'])
  assert.equal(outcome.failed.length, 1)
  assert.equal(outcome.failed[0].sessionId, 'session-partial-1')
  assert.equal(outcome.failed[0].code, 'session-owned')
  assert.deepEqual(workspace.sessionIds, ['session-partial-1'])
  const audit = await auditRecords(home)
  assert.equal(audit.at(-1).ok, false)
  assert.equal(audit.at(-1).failed, 1)
})

test('deleteWorkspaceSessions refuses an unknown workspace and a host without permanent deletion', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const workspace = makeWorkspace('ws-supported', [])
  const { ctx } = makeCtx({ snapshots: [], workspaces: [workspace] })
  const service = makeService(ctx, home)
  await service.init()

  await expectRejectCode(service.deleteWorkspaceSessions({ workspaceId: 'ws-missing' }), 'workspace-not-found')
  delete ctx.workspaceRegistry.deleteSession
  await expectRejectCode(service.deleteWorkspaceSessions({ workspaceId: 'ws-supported' }), 'delete-unsupported')
})

test('deleteWorkspaceSessions re-reads the workspace after deletion when sessionIds is replaced immutably', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const first = await addSession({ home, id: 'session-imm-1' })
  const second = await addSession({ home, id: 'session-imm-2' })
  let current = makeWorkspace('ws-immutable', ['session-imm-1', 'session-imm-2'], 'C:\\proj\\imm', [
    { id: 'session-imm-1' },
    { id: 'session-imm-2' },
  ])
  const { ctx } = makeCtx({ snapshots: [first, second], workspaces: [current] })
  ctx.workspaceRegistry.get = (id) => (id === 'ws-immutable' ? current : undefined)
  ctx.workspaceRegistry.deleteSession = async (sessionId) => {
    current = {
      ...current,
      sessionIds: current.sessionIds.filter(id => id !== sessionId),
    }
    return [sessionId]
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-immutable' })
  assert.equal(outcome.deleted, 2)
  assert.equal(outcome.remaining, 0)
  assert.equal(outcome.failed.length, 0)
})

test('deleteWorkspaceSessions promotes a root when subagent/side headers form a parent cycle', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const first = await addSession({ home, id: 'session-cyc-a' })
  const second = await addSession({ home, id: 'session-cyc-b' })
  const workspace = makeWorkspace('ws-cycle', ['session-cyc-a', 'session-cyc-b'], 'C:\\proj\\cyc', [
    { id: 'session-cyc-a', origin: 'subagent', parentSession: 'session-cyc-b' },
    { id: 'session-cyc-b', origin: 'side', parentSession: 'session-cyc-a' },
  ])
  const { ctx } = makeCtx({ snapshots: [first, second], workspaces: [workspace] })
  const called = []
  ctx.workspaceRegistry.deleteSession = async (sessionId) => {
    called.push(sessionId)
    workspace.sessionIds = []
    return ['session-cyc-a', 'session-cyc-b']
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-cycle' })
  assert.equal(called.length, 1)
  assert.equal(outcome.deleted, 2)
  assert.equal(outcome.remaining, 0)
  assert.equal(outcome.failed.length, 0)
})

test('deleteWorkspaceSessions refuses to delete an active session reported by the activity gate', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const active = await addSession({ home, id: 'session-live-ws' })
  const idle = await addSession({ home, id: 'session-idle-ws' })
  const workspace = makeWorkspace('ws-activity', ['session-live-ws', 'session-idle-ws'], 'C:\\proj\\act', [
    { id: 'session-live-ws' },
    { id: 'session-idle-ws' },
  ])
  const { ctx } = makeCtx({
    snapshots: [active, idle],
    workspaces: [workspace],
    activity: new Map([['session-live-ws', [{ kind: 'turn' }]]]),
  })
  const deleted = []
  ctx.workspaceRegistry.deleteSession = async (sessionId) => {
    deleted.push(sessionId)
    workspace.sessionIds = workspace.sessionIds.filter(id => id !== sessionId)
    return [sessionId]
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-activity' })
  assert.deepEqual(deleted, ['session-idle-ws'])
  assert.equal(outcome.deleted, 1)
  assert.equal(outcome.remaining, 1)
  assert.equal(outcome.failed.length, 1)
  assert.equal(outcome.failed[0].sessionId, 'session-live-ws')
  assert.equal(outcome.failed[0].code, 'live')
  const audit = await auditRecords(home)
  assert.equal(audit.at(-1).failed, 1)
  assert.equal(audit.at(-1).failures[0].code, 'live')
})

test('deleteWorkspaceSessions evicts an idle live handle and retries transient Windows locks', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const recent = await addSession({ home, id: 'session-recent-idle' })
  const live = { id: 'session-recent-idle', header: recent.header }
  const workspace = makeWorkspace('ws-recent', ['session-recent-idle'], 'C:\\proj\\rec', [
    { id: 'session-recent-idle' },
  ])
  const { ctx, liveMap, writers } = makeCtx({ snapshots: [recent], lives: [live], workspaces: [workspace] })
  const writer = { closed: false, async close() { this.closed = true } }
  writers.set('session-recent-idle', writer)
  let attempts = 0
  ctx.workspaceRegistry.deleteSession = async (sessionId) => {
    attempts += 1
    if (attempts === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    workspace.sessionIds = []
    return [sessionId]
  }
  const service = makeService(ctx, home)
  await service.init()

  const outcome = await service.deleteWorkspaceSessions({ workspaceId: 'ws-recent' })
  assert.equal(liveMap.has('session-recent-idle'), false)
  assert.equal(writer.closed, true)
  assert.equal(attempts, 2)
  assert.equal(outcome.deleted, 1)
  assert.equal(outcome.remaining, 0)
  assert.equal(outcome.failed.length, 0)
})

test('reattachWorkspace reuses an existing workspace with the same path instead of creating a duplicate', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'existing-project')
  await mkdir(projectDir, { recursive: true })
  const session = await addSession({ home, id: 'session-reuse-ws', cwd: projectDir })
  const existing = makeWorkspace('ws-new-id', [], projectDir)
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [existing] })
  let created = 0
  ctx.workspaceRegistry.create = async () => {
    created += 1
    return makeWorkspace('ws-dup', [], projectDir)
  }
  const service = makeService(ctx, home)
  await service.init()

  const res = await service.reattachWorkspace({
    sessionId: 'session-reuse-ws',
    workspaceId: 'ws-old-deleted',
    path: projectDir,
    title: 'Existing',
  })
  assert.equal(created, 0)
  assert.equal(res.workspace.id, 'ws-new-id')
  assert.deepEqual(existing.sessionIds, ['session-reuse-ws'])
})

test('restoreEntries auto-attaches to a recreated workspace with the same path instead of reporting missing', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const projectDir = join(home, 'recreated-project')
  await mkdir(projectDir, { recursive: true })
  const first = await addSession({ home, id: 'session-auto-1', cwd: projectDir })
  const second = await addSession({ home, id: 'session-auto-2', cwd: projectDir })
  const oldWs = makeWorkspace('ws-deleted-old', ['session-auto-1', 'session-auto-2'], projectDir)
  const workspaces = [oldWs]
  const { ctx } = makeCtx({ snapshots: [first, second], workspaces })
  const service = makeService(ctx, home)
  await service.init()

  const trashed = await service.trashSession({ sessionId: 'session-auto-2' })
  // Simulate deleting the old workspace and recreating a new one at the same path.
  const newWs = makeWorkspace('ws-recreated-new', [], projectDir)
  workspaces.splice(0, workspaces.length, newWs)

  const outcome = await service.restoreEntries({ entryIds: [trashed.entries[0].entryId] })
  assert.equal(outcome.restored[0].workspace.status, 'attached')
  assert.equal(outcome.restored[0].workspace.workspaceId, 'ws-recreated-new')
  assert.deepEqual(newWs.sessionIds, ['session-auto-2'])
})

test('estimate and trashSession include side children while keeping ordinary forks out', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const root = await addSession({ home, id: 'session-side-root' })
  const side = await addSession({ home, id: 'session-side-child', origin: 'side', parentSession: 'session-side-root' })
  const fork = await addSession({ home, id: 'session-side-fork', origin: 'fork', parentSession: 'session-side-root' })
  const ws = makeWorkspace('ws-side', ['session-side-root', 'session-side-child', 'session-side-fork'])
  const { ctx } = makeCtx({ snapshots: [root, side, fork], workspaces: [ws] })
  const service = makeService(ctx, home)
  await service.init()

  const est = await service.estimate({ sessionId: 'session-side-root' })
  assert.equal(est.ok, true)
  assert.equal(est.targetCount, 2)
  assert.deepEqual(est.descendants, ['session-side-child'])

  // Trash fork independently first, then trash & purge root: fork must stay intact.
  const trashedFork = await service.trashSession({ sessionId: 'session-side-fork' })
  const trashedRoot = await service.trashSession({ sessionId: 'session-side-root' })
  assert.equal(trashedRoot.entries.length, 2)
  const purged = await service.purgeEntries({ entryIds: [trashedRoot.entries[0].entryId] })
  assert.equal(purged.purged, 2)
  assert.equal(await pathExists(join(trashEntriesRoot(home), trashedFork.entries[0].entryId)), true)
  const remaining = await service.listTrash()
  assert.deepEqual(remaining.map(r => r.sessionId), ['session-side-fork'])
})

test('restore rollback detaches already-attached workspace and audits failure', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const parent = await addSession({ home, id: 'session-rb-parent' })
  const child = await addSession({ home, id: 'session-rb-child', origin: 'subagent', parentSession: 'session-rb-parent' })
  const ws = makeWorkspace('ws-rb', ['session-rb-parent', 'session-rb-child'])
  const { ctx } = makeCtx({ snapshots: [parent, child], workspaces: [ws] })
  const service = makeService(ctx, home)
  await service.init()

  const trashed = await service.trashSession({ sessionId: 'session-rb-parent' })
  // Create a conflict on the child target so restore fails after attaching parent.
  await mkdir(child.dir, { recursive: true })
  await expectRejectCode(service.restoreEntries({ entryIds: [trashed.entries[0].entryId] }), 'path-refused')
  assert.deepEqual(ws.sessionIds, [], 'rollback must detach parent from workspace')
  assert.equal(await pathExists(join(trashEntriesRoot(home), trashed.entries[0].entryId)), true)
  const last = (await auditRecords(home)).at(-1)
  assert.equal(last.action, 'restore')
  assert.equal(last.ok, false)
  assert.equal(last.code, 'path-refused')
})

test('crash mid-restore replays before reconcile and keeps the entry restorable', async (t) => {
  const home = await makeHome()
  t.after(() => cleanup(home))
  const session = await addSession({ home, id: 'session-crash-restore' })
  const ws = makeWorkspace('ws-crash', ['session-crash-restore'])
  const { ctx } = makeCtx({ snapshots: [session], workspaces: [ws] })
  const service = makeService(ctx, home)
  await service.init()

  const trashed = await service.trashSession({ sessionId: 'session-crash-restore' })
  const entry = trashed.entries[0]
  const entryDir = join(trashEntriesRoot(home), entry.entryId)
  // Simulate crash right after moving directory back to original path and attaching.
  await mkdir(join(session.dir, '..'), { recursive: true })
  await rename(entryDir, session.dir)
  await ws.attachSession('session-crash-restore')
  const journal = createJournalStore({ dir: journalDir(home), logger: silent })
  const op = await journal.begin({
    operationId: 'op_crash_restore_1',
    kind: 'restore',
    phase: 'executing',
    targets: [{ sessionId: 'session-crash-restore', entryId: entry.entryId, workspaceId: 'ws-crash' }],
  })
  op.steps.push(
    { key: 'restore-directory', target: 'session-crash-restore', state: 'done', undo: { type: 'move-to-trash', from: session.dir, to: entryDir } },
    { key: 'attach-workspace', target: 'session-crash-restore', state: 'done', undo: { type: 'detach-workspace', workspaceId: 'ws-crash' } },
  )
  await journal.update(op)

  const restarted = makeService(ctx, home)
  await restarted.init()
  assert.deepEqual(ws.sessionIds, [], 'replay must detach workspace')
  assert.equal(await pathExists(entryDir), true, 'replay must return directory to trash')
  const rows = await restarted.listTrash()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].entryId, entry.entryId)
  assert.equal(rows[0].unreadable, false, 'manifest row must not be dropped before replay')
})
