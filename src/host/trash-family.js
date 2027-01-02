/**
 * Resolve trash entries to complete session families.
 *
 * A family is linked only through the persisted `parentSessionId` references:
 * parent -> subagent -> grandchild. Restore, undo and purge use this helper so
 * a caller that names one member (normally the root) always acts on the whole
 * family and can never leave half a family in the trash.
 *
 * @param {object[]} entries - current trash manifest entries.
 * @param {object[]} selectedEntries - entries already validated by the caller.
 * @returns {object[]} deduplicated members, each family's root before its descendants.
 */
function expandTrashFamilies(entries, selectedEntries) {
  const bySession = new Map()
  for (const entry of entries) {
    if (!bySession.has(entry.sessionId)) bySession.set(entry.sessionId, entry)
  }

  function isFamilyLink(entry, parent) {
    if (entry.sessionOrigin === 'subagent' || entry.sessionOrigin === 'side') return true
    if (entry.sessionOrigin === 'fork') return false
    if (typeof entry.operationId === 'string' && typeof parent.operationId === 'string') {
      return entry.operationId === parent.operationId
    }
    return true
  }

  function findRoot(entry) {
    let current = entry
    const seen = new Set()
    while (current.parentSessionId && bySession.has(current.parentSessionId) && !seen.has(current.entryId)) {
      seen.add(current.entryId)
      const parent = bySession.get(current.parentSessionId)
      if (parent.entryId === current.entryId || !isFamilyLink(current, parent)) break
      current = parent
    }
    return current
  }

  const selectedRoots = new Map()
  for (const entry of selectedEntries) {
    const root = findRoot(entry)
    selectedRoots.set(root.entryId, root)
  }

  const childrenByParent = new Map()
  for (const entry of entries) {
    if (!entry.parentSessionId) continue
    const parent = bySession.get(entry.parentSessionId)
    if (parent === undefined || !isFamilyLink(entry, parent)) continue
    const list = childrenByParent.get(entry.parentSessionId)
    if (list === undefined) childrenByParent.set(entry.parentSessionId, [entry])
    else list.push(entry)
  }

  const members = new Map()
  for (const root of selectedRoots.values()) {
    if (members.has(root.entryId)) continue
    members.set(root.entryId, root)
    const queue = [root]
    for (let head = 0; head < queue.length; head += 1) {
      const parent = queue[head]
      const kids = childrenByParent.get(parent.sessionId)
      if (kids === undefined) continue
      for (const entry of kids) {
        if (members.has(entry.entryId)) continue
        members.set(entry.entryId, entry)
        queue.push(entry)
      }
    }
  }
  return [...members.values()]
}

export { expandTrashFamilies }
