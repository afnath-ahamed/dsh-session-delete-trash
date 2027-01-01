// @vitest-environment node
import { expect, test } from 'vitest'
import {
  buildTrashBoard, buildTrashGroups, largestRemainder, projectColor, sameBoard,
  BOARD_PALETTE_LIMIT, AGE_TICK_MS,
} from '../../src/client/model.js'
import { formatBytes } from '../../src/client/format.js'

const DAY = 86400000

function fixture(now) {
  return [
    { entryId: 'e1', sessionId: 's1', title: 'Root one', deletedAt: now - 3600000, sizeBytes: 25.8 * 1024, projectKey: 'p1', projectName: 'default-workspace' },
    { entryId: 'e2', sessionId: 's2', title: 'Root two', deletedAt: now - 10 * DAY, sizeBytes: 23.2 * 1024, projectKey: 'p2', projectName: 'NeuroCore' },
    { entryId: 'e3', sessionId: 's3', title: 'Root three', deletedAt: now - 40 * DAY, sizeBytes: 23.1 * 1024, projectKey: 'p3', projectName: 'New folder' },
    { entryId: 'e4', sessionId: 's4', title: 'Child one', deletedAt: now - 1000, sizeBytes: 1024, parentSessionId: 's1', projectKey: 'p1', projectName: 'default-workspace' },
  ]
}

test('board totals, ranking and allocation come from the same groups as the list', () => {
  const now = 1_800_000_000_000
  const groups = buildTrashGroups(fixture(now), 'Unknown project')
  const board = buildTrashBoard(groups, now, (key, ...args) => `${key}(${args.join(',')})`)
  expect(board.sessions).toBe(4)
  expect(board.roots).toBe(3)
  expect(board.subagents).toBe(1)
  expect(board.projects).toBe(3)
  expect(board.ranking).toHaveLength(3)
  // Bytes per project: 25.8+1 KB, 23.2 KB, 23.1 KB. Ranking is biggest first.
  expect(board.ranking.map(row => row.name)).toEqual(['default-workspace', 'NeuroCore', 'New folder'])
  expect(board.ranking.reduce((sum, row) => sum + row.share, 0)).toBe(100)
})

test('largest-remainder shares are integers that always sum to 100', () => {
  expect(largestRemainder([1, 1, 1])).toEqual([34, 33, 33])
  expect(largestRemainder([1])).toEqual([100])
  expect(largestRemainder([0, 0, 0])).toEqual([0, 0, 0])
  const shares = largestRemainder([25.8, 23.2, 23.1])
  expect(shares.every(Number.isInteger)).toBe(true)
  expect(shares.reduce((sum, value) => sum + value, 0)).toBe(100)
  // 1/3 · 1/3 · 1/3 never shows the 99.9 that made the old chart look generated.
  expect(shares).not.toContain(33.3)
  // Property: random partitions of random sizes still land on 100.
  for (let run = 0; run < 200; run += 1) {
    const count = 1 + Math.floor(Math.random() * 12)
    const values = Array.from({ length: count }, () => Math.floor(Math.random() * 5000))
    if (values.every(value => value === 0)) continue
    const out = largestRemainder(values)
    expect(out.reduce((sum, value) => sum + value, 0)).toBe(100)
    expect(out.every(value => Number.isInteger(value) && value >= 0)).toBe(true)
  }
})

test('palette is stable per index and folds past the eighth project', () => {
  expect(projectColor(0)).toBe(projectColor(0))
  expect(new Set(Array.from({ length: BOARD_PALETTE_LIMIT }, (_, index) => projectColor(index))).size).toBe(BOARD_PALETTE_LIMIT)
  expect(projectColor(BOARD_PALETTE_LIMIT)).toBe(projectColor(BOARD_PALETTE_LIMIT + 3))
})

test('sameBoard detects a moved number and ignores an identical payload', () => {
  const now = 1_800_000_000_000
  const t = (key, ...args) => `${key}(${args.join(',')})`
  const entries = fixture(now)
  const first = buildTrashBoard(buildTrashGroups(entries, 'Unknown'), now, t)
  const second = buildTrashBoard(buildTrashGroups(entries.map(entry => ({ ...entry })), 'Unknown'), now, t)
  expect(sameBoard(first, second)).toBe(true)
  const changed = buildTrashBoard(buildTrashGroups(entries.slice(1), 'Unknown'), now, t)
  expect(sameBoard(first, changed)).toBe(false)
  expect(sameBoard(null, first)).toBe(false)
  expect(sameBoard(first, null)).toBe(false)
})

test('an empty listing yields a zeroed board rather than NaN or Infinity', () => {
  const board = buildTrashBoard([], 1_800_000_000_000, key => key)
  expect(board.sessions).toBe(0)
  expect(board.projects).toBe(0)
  expect(board.totalBytes).toBe(0)
  expect(board.averageBytes).toBe(0)
  expect(board.oldest).toBe(0)
  expect(board.ranking).toEqual([])
})

test('a board is a function of the minute: same minute is the same board, next minute is not', () => {
  const now = 1_800_000_000_000
  const t = (key, ...args) => `${key}(${args.join(',')})`
  const groups = buildTrashGroups(fixture(now), 'Unknown')
  const first = buildTrashBoard(groups, now, t)
  // Inside the same minute nothing visible can have moved: the diff stays true.
  expect(sameBoard(first, buildTrashBoard(groups, now + 1000, t))).toBe(true)
  expect(sameBoard(first, buildTrashBoard(groups, now + AGE_TICK_MS - 1, t))).toBe(true)
  // Crossing the minute is a different board even with the listing untouched.
  expect(sameBoard(first, buildTrashBoard(groups, now + AGE_TICK_MS, t))).toBe(false)
  expect(first.ageTick).toBe(Math.floor(now / AGE_TICK_MS))
})

test('oldestDays moves at the 24-hour boundary the age tile shows', () => {
  const now = 1_800_000_000_000
  const t = key => key
  const entries = [{ entryId: 'e1', sessionId: 's1', title: 'A', deletedAt: now - 24 * 3600 * 1000 + 60000, sizeBytes: 1024, projectKey: 'p1', projectName: 'Alpha' }]
  const groups = buildTrashGroups(entries, 'Unknown')
  expect(buildTrashBoard(groups, now, t).oldestDays).toBe(0)
  expect(buildTrashBoard(groups, now + 2 * 60000, t).oldestDays).toBe(1)
  // A listing with no sessions stays at 0 rather than NaN.
  expect(buildTrashBoard([], now, t).oldestDays).toBe(0)
})

test('formatBytes rounds sub-kilobyte averages to whole bytes', () => {
  expect(formatBytes(1321 / 3)).toBe('440 B')
  expect(formatBytes(1326 / 3)).toBe('442 B')
  expect(formatBytes(0)).toBe('0 B')
})
