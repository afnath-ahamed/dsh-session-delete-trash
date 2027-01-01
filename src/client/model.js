// Whether two listings would paint identically: every field the rows and
// section headers display, in order. A poll that matches the last paint is
// skipped entirely; a renamed project or changed title still repaints.
// Comparing fields allocates nothing, unlike hashing the whole payload.
function sameTrashListing(previous, next) {
  if (!Array.isArray(previous) || !Array.isArray(next) || previous.length !== next.length) return false
  for (let index = 0; index < previous.length; index += 1) {
    const left = previous[index]
    const right = next[index]
    if (left === right) continue
    if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false
    if (left.entryId !== right.entryId || left.sessionId !== right.sessionId || left.title !== right.title
      || left.deletedAt !== right.deletedAt || left.sizeBytes !== right.sizeBytes
      || (left.parentSessionId ?? null) !== (right.parentSessionId ?? null)
      || (left.unreadable === true) !== (right.unreadable === true)
      || left.projectKey !== right.projectKey || left.projectName !== right.projectName
      || left.projectPath !== right.projectPath) return false
  }
  return true
}

function buildTrashGroups(entries, unknownProject) {
  const bySession = new Map()
  for (const entry of entries) {
    if (!bySession.has(entry.sessionId)) bySession.set(entry.sessionId, entry)
  }
  const childrenByParent = new Map()
  const roots = []
  for (const entry of entries) {
    const parent = entry.parentSessionId ? bySession.get(entry.parentSessionId) : undefined
    if (parent !== undefined && parent.entryId !== entry.entryId) {
      const list = childrenByParent.get(parent.sessionId)
      if (list) list.push(entry)
      else childrenByParent.set(parent.sessionId, [entry])
    } else {
      roots.push(entry)
    }
  }
  const collect = (entry, depth, seen, out = []) => {
    out.push({ entry, depth })
    seen.add(entry.entryId)
    const kids = childrenByParent.get(entry.sessionId)
    if (kids !== undefined) {
      const sorted = kids.length > 1
        ? kids.slice().sort((a, b) => (a.deletedAt || 0) - (b.deletedAt || 0) || String(a.title || '').localeCompare(String(b.title || '')))
        : kids
      for (const kid of sorted) {
        if (!seen.has(kid.entryId)) collect(kid, depth + 1, seen, out)
      }
    }
    return out
  }
  const covered = new Set()
  const makeGroup = root => {
    const members = collect(root, 0, new Set())
    for (const item of members) covered.add(item.entry.entryId)
    return {
      root,
      children: members.slice(1),
      totalBytes: members.reduce((sum, item) => sum + (Number(item.entry.sizeBytes) || 0), 0),
      totalSessions: members.length,
      // Resolved once per listing; matching and section building reuse it.
      project: projectOf(root, unknownProject),
    }
  }
  const groups = roots.map(makeGroup)
  // A parent cycle has no root, which would otherwise hide every entry in
  // it from the list. Adopt the first uncovered entry as the cycle's root.
  for (const entry of entries) {
    if (!covered.has(entry.entryId)) groups.push(makeGroup(entry))
  }
  return groups.sort((a, b) => (b.root.deletedAt || 0) - (a.root.deletedAt || 0))
}

// Lower-cased, query-ready text for one group. Built only while a search
// is active, once per listing instead of once per keystroke.
function trashSearchFields(group) {
  const fields = [group.project.name.toLowerCase(), group.project.path.toLowerCase()]
  fields.push(String(group.root.title || '').toLowerCase(), String(group.root.sessionId || '').toLowerCase())
  for (const item of group.children) {
    fields.push(String(item.entry.title || '').toLowerCase(), String(item.entry.sessionId || '').toLowerCase())
  }
  return fields
}

function trashMatches(group, filter, query, fields, now, todayStart) {
  if (query !== '' && !fields.some(field => field.includes(query))) return false
  const deletedAt = Number(group.root.deletedAt) || 0
  const size = Number(group.totalBytes) || 0
  switch (filter) {
    case 'today': return deletedAt >= todayStart
    case '7d': return deletedAt >= now - 7 * 86400000
    case '30d': return deletedAt < now - 30 * 86400000
    case 'large': return size >= 1024 * 1024
    default: return true
  }
}

function trashSort(groups, mode) {
  const sorted = groups.slice()
  switch (mode) {
    case 'oldest': sorted.sort((a, b) => (a.root.deletedAt || 0) - (b.root.deletedAt || 0)); break
    case 'largest': sorted.sort((a, b) => (b.totalBytes || 0) - (a.totalBytes || 0)); break
    case 'smallest': sorted.sort((a, b) => (a.totalBytes || 0) - (b.totalBytes || 0)); break
    case 'title': sorted.sort((a, b) => String(a.root.title || '').localeCompare(String(b.root.title || '')) || (b.root.deletedAt || 0) - (a.root.deletedAt || 0)); break
    default: sorted.sort((a, b) => (b.root.deletedAt || 0) - (a.root.deletedAt || 0))
  }
  return sorted
}

const UNKNOWN_PROJECT = '\u0000unknown'

// Integer shares that add up to exactly 100, no matter how the totals split.
// Plain rounding leaves 33.3 × 3 = 99.9 on screen, which is the fastest way to
// make a dashboard look generated; the largest-remainder method hands the odd
// points to the rows that were rounded down hardest. Ties keep input order.
function largestRemainder(values) {
  const total = values.reduce((sum, value) => sum + (Number(value) || 0), 0)
  if (!(total > 0)) return values.map(() => 0)
  const parts = values.map((value, index) => {
    const exact = (Number(value) || 0) / total * 100
    return { index, floor: Math.floor(exact), rest: exact - Math.floor(exact) }
  })
  let missing = 100 - parts.reduce((sum, part) => sum + part.floor, 0)
  const order = parts.slice().sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (let step = 0; step < order.length && missing > 0; step += 1) {
    order[step].floor += 1
    missing -= 1
  }
  const out = new Array(values.length).fill(0)
  for (const part of parts) out[part.index] = part.floor
  return out
}

// Age buckets of the allocation strip. The first two mirror the filter chips
// (Today / Last 7 days) so the strip and the chips talk about the same thing;
// the remainder is everything older, which is what "Older than 30 days" means.
const BOARD_AGE_BUCKETS = [
  { key: 'week', label: 'boardAgeWeek' },
  { key: 'month', label: 'boardAgeMonth' },
  { key: 'older', label: 'boardAgeOlder' },
]
const DAY_MS = 86400000
// Every visible age label moves at most once a minute (minutes are the finest
// unit shown) and the bucket edges sit on exact 7- and 30-day boundaries. A
// board is therefore a function of (listing, minute): the minute is part of
// its identity, so a quiet page still repaints when the clock crosses one.
const AGE_TICK_MS = 60000

function relativeAge(deletedAt, now, t) {
  const age = Math.max(0, Number(now) - (Number(deletedAt) || 0))
  if (age < 3600000) return t('boardAgeMinutes', Math.max(1, Math.round(age / 60000)))
  if (age < DAY_MS) return t('boardAgeHours', Math.round(age / 3600000))
  return t('boardAgeDays', Math.floor(age / DAY_MS))
}

// Everything the analytics board shows, derived from the same groups the list
// already builds. No host call, no second fetch: one pass over the listing.
function buildTrashBoard(groups, now, t, prebuiltSections) {
  const sections = prebuiltSections ?? buildProjectSections(groups, 'newest')
  const sessions = groups.reduce((sum, group) => sum + group.totalSessions, 0)
  const subagents = groups.reduce((sum, group) => sum + group.children.length, 0)
  const totalBytes = groups.reduce((sum, group) => sum + (Number(group.totalBytes) || 0), 0)
  let oldest = Infinity
  let newest = 0
  const buckets = BOARD_AGE_BUCKETS.map(bucket => ({ ...bucket, bytes: 0, sessions: 0 }))
  for (const group of groups) {
    const deletedAt = Number(group.root.deletedAt) || 0
    oldest = Math.min(oldest, deletedAt)
    newest = Math.max(newest, deletedAt)
    const age = Math.max(0, now - deletedAt)
    const bucket = age < 7 * DAY_MS ? buckets[0] : age < 30 * DAY_MS ? buckets[1] : buckets[2]
    bucket.bytes += Number(group.totalBytes) || 0
    bucket.sessions += group.totalSessions
  }
  // The ranking is a size chart, so it is ordered by bytes, biggest first. The
  // list below keeps its own sort; the board states one order and never mixes
  // "most recent" with "takes the most space".
  const byBytes = sections.slice().sort((left, right) => (
    right.totalBytes - left.totalBytes || left.name.localeCompare(right.name) || left.path.localeCompare(right.path)
  ))
  const shares = largestRemainder(byBytes.map(section => section.totalBytes))
  const largest = byBytes.reduce((best, section) => (
    best === null || section.totalBytes > best.totalBytes ? section : best
  ), null)
  return {
    sessions,
    subagents,
    roots: sessions - subagents,
    projects: sections.length,
    totalBytes,
    averageBytes: sessions > 0 ? totalBytes / sessions : 0,
    oldest: oldest === Infinity ? 0 : oldest,
    newest,
    // The one field that makes a board with the same listing and a different
    // minute a different board. Everything else here is listing-derived.
    ageTick: Math.floor(now / AGE_TICK_MS),
    oldestDays: oldest === Infinity ? 0 : Math.floor(Math.max(0, now - oldest) / DAY_MS),
    oldestLabel: oldest === Infinity ? '' : relativeAge(oldest, now, t),
    newestLabel: newest === 0 ? '' : relativeAge(newest, now, t),
    largestName: largest === null ? '' : largest.name,
    largestBytes: largest === null ? 0 : largest.totalBytes,
    ranking: byBytes.map((section, index) => ({
      key: section.key,
      name: section.name,
      bytes: section.totalBytes,
      share: shares[index],
      sessions: section.totalSessions,
      subagents: section.groups.reduce((sum, group) => sum + group.children.length, 0),
    })),
    buckets: buckets.map(bucket => ({
      key: bucket.key,
      label: bucket.label,
      bytes: bucket.bytes,
      sessions: bucket.sessions,
      share: totalBytes > 0 ? Math.round(bucket.bytes / totalBytes * 1000) / 10 : 0,
    })),
  }
}

// The board repaints only when one of these fields actually moved. Every
// comparison is against primitives, so a quiet poll costs a handful of reads
// per row and never touches the DOM.
function sameBoard(previous, next) {
  if (previous === null || next === null) return previous === next
  for (const key of ['sessions', 'subagents', 'roots', 'projects', 'totalBytes', 'averageBytes',
    'oldest', 'newest', 'oldestLabel', 'newestLabel', 'largestName', 'largestBytes', 'ageTick', 'oldestDays']) {
    if (previous[key] !== next[key]) return false
  }
  if (previous.ranking.length !== next.ranking.length || previous.buckets.length !== next.buckets.length) return false
  for (let index = 0; index < previous.ranking.length; index += 1) {
    const left = previous.ranking[index]
    const right = next.ranking[index]
    if (left.key !== right.key || left.name !== right.name || left.bytes !== right.bytes
      || left.share !== right.share || left.sessions !== right.sessions || left.subagents !== right.subagents) return false
  }
  for (let index = 0; index < previous.buckets.length; index += 1) {
    const left = previous.buckets[index]
    const right = next.buckets[index]
    if (left.key !== right.key || left.bytes !== right.bytes || left.sessions !== right.sessions || left.share !== right.share) return false
  }
  return true
}

// Fixed palette: the first eight projects get a hue each, everything after that
// shares one neutral tone and is folded into "Other" in the donut, so the
// legend never recycles a colour and never lies about two projects being one.
const PROJECT_COLORS = [
  '#4f8ef7', '#34c38f', '#a78bfa', '#f5a524', '#f06d6d', '#22b8cf', '#e879f9', '#94a3b8',
]
const OTHER_COLOR = '#64748b'
const BOARD_PALETTE_LIMIT = 8

function projectColor(index) {
  return index < BOARD_PALETTE_LIMIT ? PROJECT_COLORS[index] : OTHER_COLOR
}

function projectOf(root, unknownProject) {
  const key = typeof root.projectKey === 'string' && root.projectKey !== '' ? root.projectKey : UNKNOWN_PROJECT
  const name = typeof root.projectName === 'string' && root.projectName.trim() !== '' ? root.projectName : unknownProject
  const path = typeof root.projectPath === 'string' ? root.projectPath : ''
  return { key, name, path }
}

function buildProjectSections(groups, mode) {
  const byProject = new Map()
  for (const group of groups) {
    const project = group.project
    let section = byProject.get(project.key)
    if (section === undefined) {
      section = { ...project, groups: [], totalSessions: 0, totalBytes: 0, latest: 0, earliest: Infinity }
      byProject.set(project.key, section)
    }
    const deletedAt = Number(group.root.deletedAt) || 0
    section.groups.push(group)
    section.totalSessions += group.totalSessions
    section.totalBytes += Number(group.totalBytes) || 0
    section.latest = Math.max(section.latest, deletedAt)
    section.earliest = Math.min(section.earliest, deletedAt)
  }
  return [...byProject.values()].sort((a, b) => {
    const aUnknown = a.key === UNKNOWN_PROJECT
    const bUnknown = b.key === UNKNOWN_PROJECT
    if (aUnknown !== bUnknown) return aUnknown ? 1 : -1
    let order = 0
    if (mode === 'oldest') order = a.earliest - b.earliest
    else if (mode === 'largest') order = b.totalBytes - a.totalBytes
    else if (mode === 'smallest') order = a.totalBytes - b.totalBytes
    else if (mode !== 'title') order = b.latest - a.latest
    return order || a.name.localeCompare(b.name) || a.path.localeCompare(b.path) || b.latest - a.latest
  })
}

export {
  buildTrashGroups, trashSearchFields, trashMatches, trashSort, buildProjectSections, sameTrashListing,
  buildTrashBoard, sameBoard, largestRemainder, projectColor, BOARD_PALETTE_LIMIT, OTHER_COLOR,
  AGE_TICK_MS,
}
