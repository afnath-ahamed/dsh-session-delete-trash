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
  const collect = (entry, depth, seen) => {
    const out = [{ entry, depth }]
    seen.add(entry.entryId)
    const kids = (childrenByParent.get(entry.sessionId) ?? []).slice()
      .sort((a, b) => (a.deletedAt || 0) - (b.deletedAt || 0) || String(a.title || '').localeCompare(String(b.title || '')))
    for (const kid of kids) {
      if (!seen.has(kid.entryId)) out.push(...collect(kid, depth + 1, seen))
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

export { buildTrashGroups, trashSearchFields, trashMatches, trashSort, buildProjectSections, sameTrashListing }
