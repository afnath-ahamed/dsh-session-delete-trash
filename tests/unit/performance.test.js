// @vitest-environment node
import { expect, test } from 'vitest'
import { buildTrashGroups, buildProjectSections, sameTrashListing, trashMatches, trashSearchFields } from '../../src/client/model.js'

const entries = Array.from({ length: 10000 }, (_, i) => ({
  sessionId: 's' + i, entryId: 'e' + i, title: 'Notes ' + i,
  projectKey: 'project-' + (i % 100), deletedAt: i, sizeBytes: 1024,
}))

// Allow cold CI workers some headroom. A median keeps one GC pause from failing a run.
function median(run) {
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now()
    run()
    return performance.now() - start
  })
  return samples.sort((a, b) => a - b)[2]
}

test('group and index 10,000 sessions across 100 projects', () => {
  let groups, sections, fields
  const time = median(() => {
    groups = buildTrashGroups(entries, 'Unknown')
    sections = buildProjectSections(groups, 'newest')
    fields = groups.map(trashSearchFields)
  })
  expect(sections).toHaveLength(100)
  expect(sections.every(section => section.totalSessions === 100)).toBe(true)
  expect(time).toBeLessThan(500)
  let found
  const search = median(() => {
    found = groups.filter((group, i) => trashMatches(group, 'all', 'notes 9999', fields[i], 0, 0))
  })
  expect(found.map(group => group.root.sessionId)).toEqual(['s9999'])
  expect(search).toBeLessThan(100)
})

test('unchanged listing polls read a bounded number of fields per row', () => {
  let reads = 0
  const next = entries.map(entry => new Proxy({ ...entry }, {
    get(target, key) { reads++; return target[key] },
  }))
  expect(sameTrashListing(entries, next)).toBe(true)
  expect(reads).toBeLessThanOrEqual(entries.length * 20)
  next.at(-1).title = 'Changed'
  expect(sameTrashListing(entries, next)).toBe(false)
})
