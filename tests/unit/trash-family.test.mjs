import test from 'node:test'
import assert from 'node:assert/strict'

import { expandTrashFamilies } from '../../index.js'

function entry(entryId, sessionId, parentSessionId = null) {
  return { entryId, sessionId, parentSessionId }
}
function ids(entries) {
  return entries.map(row => row.sessionId)
}

const root = entry('tr_parent', 'session-parent')
const child = entry('tr_child', 'session-child', 'session-parent')
const grandchild = entry('tr_grandchild', 'session-grandchild', 'session-child')
const family = [root, child, grandchild]

test('selecting the root returns the root, child and grandchild in parent-first order', () => {
  assert.deepEqual(ids(expandTrashFamilies(family, [root])), ['session-parent', 'session-child', 'session-grandchild'])
})

test('selecting a child or grandchild expands to the complete family, root first', () => {
  assert.deepEqual(ids(expandTrashFamilies(family, [child])), ['session-parent', 'session-child', 'session-grandchild'])
  assert.deepEqual(ids(expandTrashFamilies(family, [grandchild])), ['session-parent', 'session-child', 'session-grandchild'])
})

test('selecting root and child together deduplicates members', () => {
  assert.deepEqual(ids(expandTrashFamilies(family, [grandchild, root, child])), ['session-parent', 'session-child', 'session-grandchild'])
})

test('expanding one family never includes entries from another family', () => {
  const otherRoot = entry('tr_other', 'session-other')
  const otherChild = entry('tr_other_child', 'session-other-child', 'session-other')
  const all = [root, child, grandchild, otherRoot, otherChild]
  assert.deepEqual(ids(expandTrashFamilies(all, [otherChild])), ['session-other', 'session-other-child'])
  assert.deepEqual(ids(expandTrashFamilies(all, [root])), ['session-parent', 'session-child', 'session-grandchild'])
})

test('an orphan child whose parent entry is absent stays a standalone restorable member', () => {
  const orphanParent = entry('tr_orphan_parent', 'session-gone-root')
  const orphan = entry('tr_orphan_child', 'session-orphan', 'session-gone-root')
  assert.deepEqual(ids(expandTrashFamilies([orphan], [orphan])), ['session-orphan'])
  assert.deepEqual(ids(expandTrashFamilies([orphanParent, orphan], [orphanParent])), ['session-gone-root', 'session-orphan'])
  assert.deepEqual(ids(expandTrashFamilies([orphanParent, orphan], [orphan])), ['session-gone-root', 'session-orphan'])
})

test('a corrupt self-parent or parent cycle terminates without duplicates', () => {
  const self = entry('tr_self', 'session-self', 'session-self')
  assert.deepEqual(ids(expandTrashFamilies([self], [self])), ['session-self'])
  const a = entry('tr_a', 'session-a', 'session-b')
  const b = entry('tr_b', 'session-b', 'session-a')
  const result = ids(expandTrashFamilies([a, b], [a]))
  assert.equal(result[0], 'session-a')
  assert.equal(result.length, 2)
  assert.equal(new Set(result).size, result.length)
})

test('expansion does not mutate the manifest entries', () => {
  const before = JSON.stringify(family)
  expandTrashFamilies(family, [child])
  assert.equal(JSON.stringify(family), before)
})

test('independently trashed ordinary forks stay isolated while subagent/side children link', () => {
  const parent = { entryId: 'tr_p', sessionId: 's-parent', parentSessionId: null, sessionOrigin: 'user', operationId: 'op_1' }
  const fork = { entryId: 'tr_f', sessionId: 's-fork', parentSessionId: 's-parent', sessionOrigin: 'fork', operationId: 'op_2' }
  const side = { entryId: 'tr_s', sessionId: 's-side', parentSessionId: 's-parent', sessionOrigin: 'side', operationId: 'op_3' }
  const legacyFork = { entryId: 'tr_lf', sessionId: 's-legacy-fork', parentSessionId: 's-parent', operationId: 'op_4' }
  const legacyChild = { entryId: 'tr_lc', sessionId: 's-legacy-child', parentSessionId: 's-parent', operationId: 'op_1' }
  const entries = [parent, fork, side, legacyFork, legacyChild]
  assert.deepEqual(ids(expandTrashFamilies(entries, [parent])), ['s-parent', 's-side', 's-legacy-child'])
  assert.deepEqual(ids(expandTrashFamilies(entries, [fork])), ['s-fork'])
  assert.deepEqual(ids(expandTrashFamilies(entries, [legacyFork])), ['s-legacy-fork'])
})
