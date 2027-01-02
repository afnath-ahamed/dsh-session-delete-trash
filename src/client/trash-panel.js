import { ICONS, domGlyph } from './icons.js'
import {
  buildProjectSections, buildTrashBoard, buildTrashGroups, sameTrashListing,
  trashMatches, trashSearchFields, trashSort,
} from './model.js'
import { entryText, formatBytes, formatDate, sameSessionIdentifier } from './format.js'
import { createBoard } from './board.js'

export function createTrashPanel({ t, openConfirm, callApiWithRetry, messageFor, openRestoredNotice, callApi, state }) {
  // The trash page is a read-only view of durable host state, and sessions can
  // leave the list from anywhere — this plugin's own menu, another plugin, a
  // second window, or the CLI. The host announces `api-session/removed` inside
  // its own process, which never reaches a browser listener, so the page stays
  // current by re-reading on a timer and on wake-up instead of trusting one
  // mount-time read. Nothing on the page is refreshed by hand: the analytics
  // board and the rows both ride this same read.
  const TRASH_POLL_MS = 3000
  const TRASH_FILTERS = [
    ['all', 'filterAll'], ['today', 'filterToday'], ['7d', 'filter7d'],
    ['30d', 'filter30d'], ['large', 'filterLarge'],
  ]
  const TRASH_SORTS = [
    ['newest', 'sortNewest'], ['oldest', 'sortOldest'], ['largest', 'sortLargest'],
    ['smallest', 'sortSmallest'], ['title', 'sortTitle'],
  ]
  /** Pause before a search keystroke triggers a full re-render. */
  const SEARCH_DEBOUNCE_MS = 120
  function renderTrashEmpty(host, clearBody) {
    clearBody()
    const empty = document.createElement('div')
    empty.className = 'sesdel-trash-empty'
    const emptyIcon = document.createElement('div')
    emptyIcon.className = 'sesdel-trash-empty-icon'
    emptyIcon.appendChild(domGlyph(ICONS.trashEmpty))
    const emptyTitle = document.createElement('div')
    emptyTitle.className = 'sesdel-trash-empty-title'
    emptyTitle.textContent = t('trashEmptyTitle')
    const emptyBody = document.createElement('div')
    emptyBody.className = 'sesdel-trash-empty-body'
    emptyBody.textContent = t('trashEmptyBody')
    const emptyHint = document.createElement('div')
    emptyHint.className = 'sesdel-trash-empty-hint'
    emptyHint.textContent = t('trashHint')
    empty.appendChild(emptyIcon)
    empty.appendChild(emptyTitle)
    empty.appendChild(emptyBody)
    empty.appendChild(emptyHint)
    host.body.appendChild(empty)
    // A page has no Close button: the sidebar row is the way back.
    if (host.actions !== undefined) {
      while (host.actions.firstChild !== null) host.actions.removeChild(host.actions.firstChild)
    }
  }

  function mountTrashView(host, refresh, clearBody) {
    clearBody()
    const viewState = { query: '', filter: 'all', sort: 'newest' }
    let lastDayKey = ''
    let lastHourKey = ''
    function dayKeyOf(now) {
      const date = new Date(now)
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
    }
    function hourKeyOf(now) {
      return `${dayKeyOf(now)}-${new Date(now).getHours()}`
    }
    let entries = []
    // Grouping is the expensive part of a render and depends only on the
    // listing, not on search/filter/sort. Built once per refresh and reused
    // until the next listing arrives.
    let groupsCache = null
    let defaultSectionsCache = null
    let searchIndex = null
    function grouped() {
      if (groupsCache === null) {
        groupsCache = buildTrashGroups(entries, t('unknownProject'))
        defaultSectionsCache = null
        searchIndex = null
      }
      return groupsCache
    }

    // The board replaces the old text summary and the permanent hint line: one
    // region that states the totals graphically, once, and stays current by
    // itself. There is deliberately no refresh control anywhere on this page.
    const board = createBoard({ t })

    const toolbar = document.createElement('div')
    toolbar.className = 'sesdel-trash-toolbar'
    const search = document.createElement('input')
    search.type = 'search'
    search.className = 'sesdel-trash-search'
    search.placeholder = t('searchPlaceholder')
    search.setAttribute('aria-label', t('searchPlaceholder'))
    toolbar.appendChild(search)

    const sortWrap = document.createElement('div')
    sortWrap.className = 'sesdel-trash-sortwrap'
    const sortSelect = document.createElement('select')
    sortSelect.className = 'sesdel-trash-select'
    sortSelect.setAttribute('aria-label', t('sortLabel'))
    for (const [value, key] of TRASH_SORTS) {
      const option = document.createElement('option')
      option.value = value
      option.textContent = t(key)
      sortSelect.appendChild(option)
    }
    sortSelect.value = viewState.sort
    sortWrap.appendChild(sortSelect)
    const chevron = document.createElement('span')
    chevron.className = 'sesdel-trash-chevron'
    chevron.setAttribute('aria-hidden', 'true')
    sortWrap.appendChild(chevron)

    const sortMenu = document.createElement('div')
    sortMenu.className = 'sesdel-trash-sortmenu'
    sortMenu.setAttribute('role', 'listbox')
    sortMenu.setAttribute('aria-label', t('sortLabel'))
    sortMenu.hidden = true
    const sortOptions = []
    for (const [value, key] of TRASH_SORTS) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'sesdel-trash-sortopt'
      item.setAttribute('role', 'option')
      item.setAttribute('data-value', value)
      item.setAttribute('aria-selected', value === viewState.sort ? 'true' : 'false')
      item.textContent = t(key)
      sortOptions.push({ value, item })
      sortMenu.appendChild(item)
    }
    sortWrap.appendChild(sortMenu)
    toolbar.appendChild(sortWrap)

    let sortOpen = false
    function syncSortMenu() {
      for (const { value, item } of sortOptions) {
        const selected = value === viewState.sort
        item.className = 'sesdel-trash-sortopt' + (selected ? ' sesdel-trash-sortopt-active' : '')
        item.setAttribute('aria-selected', selected ? 'true' : 'false')
      }
    }
    function setSortOpen(open) {
      sortOpen = open
      sortMenu.hidden = !open
      sortWrap.className = 'sesdel-trash-sortwrap' + (open ? ' sesdel-trash-sortwrap-open' : '')
      sortSelect.setAttribute('aria-expanded', open ? 'true' : 'false')
      if (open) syncSortMenu()
    }
    function chooseSort(value) {
      if (viewState.sort !== value) {
        viewState.sort = value
        sortSelect.value = value
        syncSortMenu()
        apply()
      }
      setSortOpen(false)
      if (typeof sortSelect.focus === 'function') sortSelect.focus()
    }
    sortSelect.setAttribute('aria-haspopup', 'listbox')
    sortSelect.setAttribute('aria-expanded', 'false')
    sortSelect.addEventListener('mousedown', (event) => {
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof sortSelect.focus === 'function') sortSelect.focus()
      setSortOpen(!sortOpen)
    })
    sortWrap.addEventListener('keydown', (event) => {
      const focusedIndex = sortOptions.findIndex(({ item }) => item === document.activeElement)
      if (event.key === 'Escape' && sortOpen) {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        setSortOpen(false)
        if (typeof sortSelect.focus === 'function') sortSelect.focus()
        return
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        if (!sortOpen) {
          setSortOpen(true)
          return
        }
        const base = focusedIndex >= 0 ? focusedIndex : TRASH_SORTS.findIndex(([v]) => v === viewState.sort)
        const nextIndex = event.key === 'ArrowDown'
          ? (base + 1) % TRASH_SORTS.length
          : (base - 1 + TRASH_SORTS.length) % TRASH_SORTS.length
        if (focusedIndex >= 0) sortOptions[nextIndex].item.focus?.()
        else chooseSort(TRASH_SORTS[nextIndex][0])
        return
      }
      if ((event.key === ' ' || event.key === 'Enter') && focusedIndex < 0) {
        if (typeof event.preventDefault === 'function') event.preventDefault()
        setSortOpen(!sortOpen)
      }
    })
    for (const { value, item } of sortOptions) {
      item.addEventListener('click', (event) => {
        if (typeof event.stopPropagation === 'function') event.stopPropagation()
        chooseSort(value)
      })
    }
    const onSortOutside = (event) => {
      if (!sortOpen) return
      if (typeof sortWrap.contains === 'function' && sortWrap.contains(event.target)) return
      setSortOpen(false)
    }
    const hasDocListeners = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
    if (hasDocListeners) document.addEventListener('mousedown', onSortOutside)
    syncSortMenu()

    const filters = document.createElement('div')
    filters.className = 'sesdel-trash-filters'
    const chips = []
    for (const [key, labelKey] of TRASH_FILTERS) {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'sesdel-trash-chip'
      chip.textContent = t(labelKey)
      chip.setAttribute('aria-pressed', key === viewState.filter ? 'true' : 'false')
      chip.addEventListener('click', () => { viewState.filter = key; apply() })
      chips.push({ key, chip })
      filters.appendChild(chip)
    }

    const results = document.createElement('div')
    results.className = 'sesdel-trash-results'
    const resultsText = document.createElement('span')
    resultsText.setAttribute('aria-live', 'polite')
    const clearButton = document.createElement('button')
    clearButton.type = 'button'
    clearButton.className = 'sesdel-trash-linkbtn'
    clearButton.textContent = t('clearFilters')
    results.appendChild(resultsText)
    results.appendChild(clearButton)

    const listHost = document.createElement('div')
    listHost.className = 'sesdel-trash-list'

    host.body.appendChild(board.root)
    host.body.appendChild(toolbar)
    host.body.appendChild(filters)
    host.body.appendChild(results)
    host.body.appendChild(listHost)

    // A purge is irreversible, so its confirmation is also where the result is reported.
    // Replace the busy state with the outcome and a single Close action; the list refreshes
    // behind the dialog. Purging a family counts every removed member in `result.purged`.
    function finishPurge(result, modal) {
      state.trashCache = null
      refresh()
      modal.setBody(t('purgeDone', result.purged))
      modal.setError('')
      modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
    }

    // A page has no footer: its only action sits in the page head, next to the title.
    while (host.actions.firstChild !== null) host.actions.removeChild(host.actions.firstChild)
    const emptyButton = document.createElement('button')
    emptyButton.type = 'button'
    emptyButton.className = 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger'
    // The head states how much the destructive action will remove. One writer
    // owns that number: `setEmptyLabel` runs from `setEntries`, so the label is
    // only ever painted from a listing that actually arrived. Reading `entries`
    // at build time froze the mount-time zero and nothing rewrote it later.
    function setEmptyLabel(listing) {
      emptyButton.textContent = t('emptyTrashCount', Array.isArray(listing) ? listing.length : 0)
    }
    setEmptyLabel(entries)
    emptyButton.title = t('emptyTrash')
    emptyButton.addEventListener('click', () => {
      openConfirm({
        title: t('purgeTitle'),
        body: t('purgeAllBody'),
        confirmLabel: t('emptyTrash'),
        run: () => callApiWithRetry('purge', { all: true }),
        onSuccess: finishPurge,
      })
    })
    host.actions.appendChild(emptyButton)

    function buildFamilyCard(group) {
      const entry = group.root
      const hasChildren = group.children.length > 0
      const unreadable = entry.unreadable === true
      const rootTitle = entryText(entry.title) !== '' ? entryText(entry.title) : entryText(entry.sessionId)
      const rootDisplayTitle = sameSessionIdentifier(rootTitle, entry.sessionId) ? t('untitledSession') : rootTitle
      const family = document.createElement('div')
      family.className = 'sesdel-trash-family'
      const row = document.createElement('div')
      row.className = 'sesdel-trash-row'
      const iconTile = document.createElement('div')
      iconTile.className = 'sesdel-trash-row-icon'
      iconTile.appendChild(domGlyph(ICONS.trashRow))
      const info = document.createElement('div')
      info.className = 'sesdel-trash-row-info'
      const titleLine = document.createElement('div')
      titleLine.className = 'sesdel-trash-titleline'
      const name = document.createElement('div')
      name.className = 'sesdel-trash-row-title'
      name.textContent = rootDisplayTitle
      name.title = entry.sessionId || ''
      titleLine.appendChild(name)
      if (hasChildren) {
        const count = document.createElement('span')
        count.className = 'sesdel-trash-family-count'
        count.textContent = t('subagentCount', group.children.length)
        titleLine.appendChild(count)
      }
      const meta = document.createElement('div')
      meta.className = 'sesdel-trash-row-meta'
      meta.textContent = t('trashMeta', formatDate(entry.deletedAt), formatBytes(group.totalBytes))
      info.appendChild(titleLine)
      info.appendChild(meta)
      if (unreadable) {
        const note = document.createElement('div')
        note.className = 'sesdel-trash-unreadable'
        note.setAttribute('role', 'note')
        note.textContent = t('errUnreadable')
        info.appendChild(note)
      }
      const actions = document.createElement('div')
      actions.className = 'sesdel-trash-row-actions'

      const restoreButton = document.createElement('button')
      restoreButton.type = 'button'
      restoreButton.className = 'sesdel-trash-btn sesdel-trash-btn-primary'
      restoreButton.textContent = unreadable
        ? t('cannotRestore')
        : hasChildren ? t('restoreAll') : t('restore')
      if (unreadable) {
        // The host cannot rebuild the original directory without its
        // recorded path; say so on the row instead of failing after a
        // click. Permanent delete stays available.
        restoreButton.disabled = true
        restoreButton.title = t('errUnreadable')
      } else {
        restoreButton.addEventListener('click', async () => {
          restoreButton.disabled = true
          const restored = await callApiWithRetry('restore', { entryIds: [entry.entryId] })
          if (!restored.ok) {
            restoreButton.disabled = false
            host.setError(messageFor(restored))
            return
          }
          host.setError('')
          await refresh()
          openRestoredNotice(restored, refresh)
        })
      }
      actions.appendChild(restoreButton)

      const purgeButton = document.createElement('button')
      purgeButton.type = 'button'
      purgeButton.className = 'sesdel-trash-btn sesdel-trash-btn-quiet-danger'
      purgeButton.textContent = t('deleteForever')
      purgeButton.addEventListener('click', () => {
        openConfirm({
          title: t('purgeTitle'),
          body: hasChildren ? t('purgeFamilyBody', rootTitle, group.children.length) : t('purgeBody', rootTitle),
          confirmLabel: t('deleteForever'),
          run: () => callApiWithRetry('purge', { entryIds: [entry.entryId] }),
          onSuccess: finishPurge,
        })
      })
      actions.appendChild(purgeButton)

      row.appendChild(iconTile)
      row.appendChild(info)
      row.appendChild(actions)
      family.appendChild(row)
      if (typeof entry.sessionId === 'string' && entry.sessionId !== '') {
        const idLine = document.createElement('div')
        idLine.className = 'sesdel-trash-idline'
        const idLabel = document.createElement('span')
        idLabel.className = 'sesdel-trash-idline-label'
        idLabel.textContent = t('sessionIdLabel')
        const idValue = document.createElement('span')
        idValue.className = 'sesdel-trash-idline-value'
        idValue.textContent = entry.sessionId
        idLine.appendChild(idLabel)
        idLine.appendChild(idValue)
        family.appendChild(idLine)
      }
      if (hasChildren) {
        const children = document.createElement('div')
        children.className = 'sesdel-trash-children'
        for (let childIndex = 0; childIndex < group.children.length; childIndex += 1) {
          const item = group.children[childIndex]
          const child = item.entry
          const childRow = document.createElement('div')
          childRow.className = 'sesdel-trash-child'
          const branch = document.createElement('span')
          branch.className = 'sesdel-trash-child-branch'
          branch.setAttribute('aria-hidden', 'true')
          if (item.depth > 1) branch.style.marginLeft = `${(item.depth - 1) * 14}px`
          const childTitle = document.createElement('span')
          childTitle.className = 'sesdel-trash-child-title'
          const rawChildTitle = entryText(child.title)
          const childDisplayTitle = rawChildTitle !== '' && !sameSessionIdentifier(rawChildTitle, child.sessionId)
            ? rawChildTitle
            : t('untitledSession')
          childTitle.textContent = childDisplayTitle
          childTitle.title = child.sessionId || ''
          const tag = document.createElement('span')
          tag.className = 'sesdel-trash-child-tag'
          tag.textContent = t('subagentTag')
          const childSize = document.createElement('span')
          childSize.className = 'sesdel-trash-child-size'
          childSize.textContent = formatBytes(child.sizeBytes)
          childRow.appendChild(branch)
          childRow.appendChild(childTitle)
          childRow.appendChild(tag)
          childRow.appendChild(childSize)
          const childItem = document.createElement('div')
          childItem.className = 'sesdel-trash-child-item'
          if (typeof childItem.style?.setProperty === 'function') childItem.style.setProperty('--sesdel-i', String(childIndex))
          const trunkGlow = document.createElement('span')
          trunkGlow.className = 'sesdel-trash-child-trunk'
          trunkGlow.setAttribute('aria-hidden', 'true')
          childItem.appendChild(trunkGlow)
          childItem.appendChild(childRow)
          if (typeof child.sessionId === 'string' && child.sessionId !== '') {
            const childIdLine = document.createElement('div')
            childIdLine.className = 'sesdel-trash-child-id'
            childIdLine.style.marginLeft = `${17 + (item.depth - 1) * 14}px`
            const childIdLabel = document.createElement('span')
            childIdLabel.className = 'sesdel-trash-child-id-label'
            childIdLabel.textContent = t('sessionIdLabel')
            const childIdValue = document.createElement('span')
            childIdValue.className = 'sesdel-trash-child-id-value'
            childIdValue.textContent = child.sessionId
            childIdLine.appendChild(childIdLabel)
            childIdLine.appendChild(childIdValue)
            childItem.appendChild(childIdLine)
          }
          children.appendChild(childItem)
        }
        family.appendChild(children)
      }
      return family
    }

    function buildProjectSection(section) {
      const element = document.createElement('section')
      element.className = 'sesdel-trash-project'
      element.setAttribute('aria-label', section.name)
      const header = document.createElement('div')
      header.className = 'sesdel-trash-project-header'
      const icon = document.createElement('span')
      icon.className = 'sesdel-trash-project-icon'
      icon.setAttribute('aria-hidden', 'true')
      icon.appendChild(domGlyph(ICONS.project))
      const identity = document.createElement('div')
      identity.className = 'sesdel-trash-project-identity'
      const name = document.createElement('h3')
      name.className = 'sesdel-trash-project-name'
      name.textContent = section.name
      name.title = section.name
      identity.appendChild(name)
      if (section.path !== '') {
        const path = document.createElement('div')
        path.className = 'sesdel-trash-project-path'
        path.textContent = section.path
        path.title = section.path
        identity.appendChild(path)
      }
      const count = document.createElement('span')
      count.className = 'sesdel-trash-project-count'
      count.textContent = t('projectSessions', section.totalSessions)
      header.appendChild(icon)
      header.appendChild(identity)
      header.appendChild(count)
      element.appendChild(header)
      for (const group of section.groups) element.appendChild(buildFamilyCard(group))
      return element
    }

    function apply() {
      const active = viewState.query.trim() !== '' || viewState.filter !== 'all' || viewState.sort !== 'newest'
      results.hidden = !active
      const groups = grouped()
      const query = viewState.query.trim().toLowerCase()
      // One clock read for the whole pass instead of one Date per group.
      const now = Date.now()
      const today = new Date(now)
      today.setHours(0, 0, 0, 0)
      lastDayKey = dayKeyOf(now)
      lastHourKey = hourKeyOf(now)
      if (query !== '' && searchIndex === null) {
        searchIndex = new Map(groups.map(group => [group, trashSearchFields(group)]))
      }
      const matched = groups.filter(group => trashMatches(
        group, viewState.filter, query, query === '' ? null : searchIndex.get(group), now, today.getTime()))
      resultsText.textContent = t('showingCount', matched.length, groups.length)
      for (const { key, chip } of chips) {
        const selected = key === viewState.filter
        chip.className = 'sesdel-trash-chip' + (selected ? ' sesdel-trash-chip-active' : '')
        chip.setAttribute('aria-pressed', selected ? 'true' : 'false')
      }

      while (listHost.firstChild !== null) listHost.removeChild(listHost.firstChild)
      const visible = trashSort(matched, viewState.sort)
      if (visible.length === 0) {
        const box = document.createElement('div')
        box.className = 'sesdel-trash-noresults'
        const title = document.createElement('div')
        title.className = 'sesdel-trash-noresults-title'
        title.textContent = t('noResultsTitle')
        const body = document.createElement('div')
        body.textContent = t('noResultsBody')
        box.appendChild(title)
        box.appendChild(body)
        listHost.appendChild(box)
        return
      }
      // Build into a fragment so the browser lays the new list out once,
      // after every section is attached, instead of after each section.
      const target = typeof document.createDocumentFragment === 'function'
        ? document.createDocumentFragment()
        : listHost
      const sections = !active && defaultSectionsCache !== null
        ? defaultSectionsCache
        : buildProjectSections(visible, viewState.sort)
      for (const section of sections) target.appendChild(buildProjectSection(section))
      if (target !== listHost) listHost.appendChild(target)
    }

    function clearFilters() {
      viewState.query = ''
      viewState.filter = 'all'
      viewState.sort = 'newest'
      search.value = ''
      sortSelect.value = 'newest'
      syncSortMenu()
      setSortOpen(false)
      clearTimeout(searchTimer)
      apply()
    }

    // Typing re-renders every section; wait for a pause instead of one full
    // rebuild per keystroke. Filter chips and sort stay synchronous.
    let searchTimer
    search.addEventListener('input', () => {
      viewState.query = search.value
      clearTimeout(searchTimer)
      searchTimer = setTimeout(apply, SEARCH_DEBOUNCE_MS)
    })
    sortSelect.addEventListener('change', () => { viewState.sort = sortSelect.value; syncSortMenu(); apply() })
    clearButton.addEventListener('click', clearFilters)

    return {
      setEntries(nextEntries) {
        entries = Array.isArray(nextEntries) ? nextEntries : []
        groupsCache = null
        // The head count is refreshed from the same listing that feeds the rows
        // and the board, so it can never disagree with what is on screen, and a
        // purge shrinks it in the same paint instead of leaving the old number.
        setEmptyLabel(entries)
        const groups = grouped()
        defaultSectionsCache = buildProjectSections(groups, 'newest')
        // Rebuilt from the same groups the list uses, then patched in place by
        // the board: an unchanged payload is skipped, a changed one writes the
        // moved numbers without rebuilding any node or disturbing the scroll.
        board.update(buildTrashBoard(groups, Date.now(), t, defaultSectionsCache))
        apply()
      },
      // The listing did not move, but the clock did: re-evaluate the
      // time-derived parts of the board only. `board.update` diffs on the
      // minute key, so a tick inside the same minute touches nothing, and a
      // tick that crosses one repaints the age labels and bucket chips in
      // place without rebuilding the list or disturbing the scroll.
      tick() {
        if (groupsCache === null) return
        const now = Date.now()
        board.update(buildTrashBoard(groupsCache, now, t, defaultSectionsCache))
        if (viewState.filter === 'today' && dayKeyOf(now) !== lastDayKey) apply()
        else if ((viewState.filter === '7d' || viewState.filter === '30d') && hourKeyOf(now) !== lastHourKey) apply()
      },
      destroy() {
        clearTimeout(searchTimer)
        if (hasDocListeners) document.removeEventListener('mousedown', onSortOutside)
        board.destroy()
      },
    }
  }

  function renderTrashPending(host, clearBody) {
    const body = host.body
    clearBody()
    const progress = document.createElement('div')
    progress.className = 'sesdel-trash-progress'
    progress.setAttribute('role', 'status')
    const spinner = document.createElement('span')
    spinner.className = 'sesdel-trash-spinner'
    const label = document.createElement('span')
    label.textContent = t('loading')
    progress.appendChild(spinner)
    progress.appendChild(label)
    body.appendChild(progress)
    const skeleton = document.createElement('div')
    skeleton.className = 'sesdel-trash-skeleton'
    skeleton.setAttribute('aria-hidden', 'true')
    for (let index = 0; index < 3; index += 1) {
      const row = document.createElement('div')
      row.className = 'sesdel-trash-skel-row'
      skeleton.appendChild(row)
    }
    body.appendChild(skeleton)
  }

  function createTrashPageHost() {
    const root = document.createElement('div')
    root.className = 'sesdel-trash-page'
    const head = document.createElement('div')
    head.className = 'sesdel-trash-pagehead'
    // The page and the sidebar row that opens it share one identity, so the header
    // carries the same bin glyph the row does. The tile is a sibling of the heading,
    // never a child: the `h2` keeps its exact text (and its accessible name), and
    // only the wrapper takes the free space, which keeps the title column aligned
    // with the first tile of the board below it.
    const headingGroup = document.createElement('div')
    headingGroup.className = 'sesdel-trash-heading'
    const titleTile = document.createElement('span')
    titleTile.className = 'sesdel-trash-titletile'
    titleTile.setAttribute('aria-hidden', 'true')
    titleTile.appendChild(domGlyph(ICONS.trashPanel))
    const heading = document.createElement('h2')
    heading.className = 'sesdel-trash-title'
    heading.textContent = t('trashTitle')
    headingGroup.appendChild(titleTile)
    headingGroup.appendChild(heading)
    head.appendChild(headingGroup)
    const actions = document.createElement('div')
    actions.className = 'sesdel-trash-pageactions'
    head.appendChild(actions)
    const error = document.createElement('p')
    error.className = 'sesdel-trash-error'
    error.hidden = true
    const body = document.createElement('div')
    body.className = 'sesdel-trash-pagebody'
    root.appendChild(head)
    root.appendChild(error)
    root.appendChild(body)
    return { root, actions, body, error, host: { body, actions, setError: (message) => {
      // A poll restates the same (usually empty) error every tick; only an
      // actual change is worth touching the DOM.
      if (error.textContent === message && error.hidden === (message === '')) return
      error.textContent = message
      error.hidden = message === ''
    } } }
  }

  async function mountTrashPage(page) {
    let view = null
    // A poll can land while the previous read is still in flight. Only the
    // newest read is allowed to paint, so a slow earlier response can never
    // overwrite fresher rows.
    let readSeq = 0
    let inFlightCount = 0
    let disposed = false

    function clearBody() {
      while (page.body.firstChild !== null) page.body.removeChild(page.body.firstChild)
    }

    // Rebuilding the list discards every row, so the scroll offset has to be
    // carried across a poll by hand or the page would jump to the top every
    // few seconds. The scroller is the page root, not the list host, and a
    // list that shrank simply lets the browser clamp the restored offset.
    function keepScroll(run) {
      const top = page.root.scrollTop
      run()
      if (top > 0) page.root.scrollTop = top
    }

    // `quiet` marks a background read: a busy host (a user operation owns
    // the lock) is not an error worth showing and the next tick retries.
    const refresh = async ({ quiet = false } = {}) => {
      if (disposed) return
      const seq = ++readSeq
      inFlightCount += 1
      let res
      try {
        res = await callApi('list', {})
      } finally {
        inFlightCount -= 1
      }
      // Unmounted, or a newer read already answered: neither may paint.
      if (disposed || seq !== readSeq) return
      if (!res.ok) {
        if (quiet && (res.code === 'busy' || res.code === 'in-flight')) return
        page.host.setError(messageFor(res))
        if (state.trashCache === null) clearBody()
        return
      }
      page.host.setError('')
      // A malformed response must not throw inside the render path.
      const entries = Array.isArray(res.entries)
        ? res.entries.filter(entry => entry !== null && typeof entry === 'object')
        : []
      // An unchanged payload needs no list repaint, which keeps a poll over a
      // quiet trash list free of layout work and scroll churn. The board is
      // still ticked: its age labels and bucket chips move with the clock, and
      // its own diff decides whether that minute actually changed anything.
      if (state.trashCache !== null && sameTrashListing(state.trashCache, entries)) {
        if (view !== null) view.tick()
        return
      }
      state.trashCache = entries
      keepScroll(() => {
        if (entries.length === 0) {
          if (view !== null) {
            view.destroy()
            view = null
          }
          renderTrashEmpty(page.host, clearBody)
          return
        }
        if (view === null) view = mountTrashView(page.host, refresh, clearBody)
        view.setEntries(entries)
      })
    }

    // A background refresh must never pull rows out from under an open
    // confirmation, and a hidden tab has nobody looking at the list, so both
    // stand the read down. Returning to the tab or the window is treated as
    // "probably stale" and does read, because that is exactly when the user
    // has come back to look.
    const canRead = () => inFlightCount === 0
      && state.currentClose === null
      && !(typeof document !== 'undefined' && document.visibilityState === 'hidden')
    const poll = () => {
      if (canRead()) refresh({ quiet: true }).catch(() => { /* the next tick retries */ })
    }

    const timer = setInterval(poll, TRASH_POLL_MS)
    // Both wake-ups are cheap to answer immediately rather than waiting out
    // the rest of a tick. The panel runs against whatever host mounted it, so
    // a missing or partial listener API must not break the page.
    const onWake = () => {
      if (canRead()) refresh({ quiet: true }).catch(() => { /* the timer still retries */ })
    }
    const onDocument = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
    const onWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
    if (onDocument) document.addEventListener('visibilitychange', onWake)
    if (onWindow) window.addEventListener('focus', onWake)

    function dispose() {
      disposed = true
      clearInterval(timer)
      if (view !== null) {
        view.destroy()
        view = null
      }
      if (onDocument) document.removeEventListener('visibilitychange', onWake)
      if (onWindow) window.removeEventListener('focus', onWake)
    }

    // Exposed on both the host object and the DOM root so the panel host (and
    // tests) can force a re-read without remounting; `refresh` is defined above.
    page.refresh = refresh
    page.root.refresh = refresh
    page.dispose = dispose
    page.root.dispose = dispose
    if (state.trashCache !== null) {
      if (state.trashCache.length === 0) {
        renderTrashEmpty(page.host, clearBody)
      } else {
        view = mountTrashView(page.host, refresh, clearBody)
        view.setEntries(state.trashCache)
      }
    } else {
      renderTrashPending(page.host, clearBody)
    }
    await refresh()
  }

  return { createTrashPageHost, mountTrashPage }
}
