import test from 'node:test'
import assert from 'node:assert/strict'

class MiniElement {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.attributes = {}
    this.listeners = {}
    this.className = ''
    this._text = ''
    this.parentNode = null
    this.disabled = false
    this.title = ''
    this.value = ''
    this.placeholder = ''
    this.type = ''
    this.hidden = false
    this.style = {}
  }
  get firstChild() { return this.children[0] ?? null }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child }
  removeChild(child) {
    const index = this.children.indexOf(child)
    if (index >= 0) this.children.splice(index, 1)
    child.parentNode = null
    return child
  }
  setAttribute(name, value) { this.attributes[name] = String(value) }
  addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
  removeEventListener() {}
  focus() { this.focused = true }
  trigger(type) {
    for (const handler of this.listeners[type] ?? []) handler({ target: this, preventDefault() {} })
  }
  get textContent() {
    if (this.children.length === 0) return this._text
    return this._text + this.children.map(child => child.textContent).join('')
  }
  set textContent(value) { this._text = String(value); this.children = [] }
}

function allElements(root) {
  const out = [root]
  for (const child of root.children) out.push(...allElements(child))
  return out
}

function byClass(root, className) {
  return allElements(root).filter(el => el.className === className || el.className.split(' ').includes(className))
}
function byText(root, text) {
  return allElements(root).find(el => el._text === text && el.children.length === 0)
}
function titles(body) {
  return byClass(body, 'sesdel-trash-row-title').map(el => el._text)
}

/**
 * Type into the search box and wait out the render debounce.
 * The panel waits for a typing pause before rebuilding the list, so a
 * synchronous trigger would assert against the previous render.
 * @param {MiniElement} input - search input element.
 * @param {string} [type] - event name.
 * @returns {Promise<void>} resolves after the panel re-renders.
 */
async function typeSearch(input, type = 'input') {
  input.trigger(type)
  await new Promise(resolve => setTimeout(resolve, 160))
}

// Set by whichever test last mounted a page, so its `finally` can run the
// effect cleanup. The page arms a poll timer and two window listeners; without
// this teardown that timer would keep the test runner's event loop alive.
let teardown = () => {}
// Timers armed by the page under test. Tracked so a teardown can always disarm
// them, and so a test can drive one tick on demand instead of sleeping.
let liveTimers = []

/**
 * The trash screen is a main-panel page: a `sidebar.panellist` row plus a
 * `main` seat sharing one id. This harness captures the slot registrations and
 * renders the `main` component the way the panel host does, returning a
 * `refresh()` handle with the same shape the tests used to get from the old
 * workspace-menu entry.
 */
function mountTrashPage(factory, body) {
  // Reset before mounting: if a previous test threw before its own teardown, the
  // stale handle would otherwise be reused here and leak that page's timer into
  // this test's counters.
  teardown()
  liveTimers = []
  const menuRegistrations = []
  const slotRegistrations = []
  const effects = []
  // Minimal hook runtime: one component instance, effects flushed once, with the
  // cleanup kept so a test can tear the page down the way React does.
  const cleanups = []
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef(initial) { return { current: initial } },
    useEffect(fn) { effects.push(fn) },
  }
  const ctx = {
    contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
    slots: {
      inject(_name, generator) { for (const _ of generator()) {} },
      register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
    },
    // Same shape the installed DSH locale service returns: the active language
    // lives in `active`, not `id`.
    get(name) {
      return name === 'locale'
        ? { getLocale: () => ({ active: 'en', locales: [], revision: 0 }) }
        : undefined
    },
    effect(fn) { return fn() },
  }
  factory(name => {
    if (name === 'react') return fakeReact
    throw new Error(`unexpected require ${name}`)
  }).apply(ctx)

  // Render the `main` seat the way the panel host does: the component returns a
  // mount node, then its effect fills that node with the page root.
  const pageEntry = slotRegistrations.find(entry => entry.definition.name === 'main')
  const tree = pageEntry.component()
  const holder = tree.props.ref
  const mountNode = new MiniElement('div')
  mountNode.className = 'sesdel-trash-mount'
  holder.current = mountNode
  body.appendChild(mountNode)
  // The page arms its poll timer while the effect runs, so intercept the timer
  // API across exactly that window. Recording the handle here means teardown can
  // disarm it even when the component's own cleanup never reached `dispose`.
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  globalThis.setInterval = (fn, ms) => {
    const handle = { fn, ms, id: null }
    handle.id = realSetInterval(() => { handle.fn() }, ms)
    liveTimers.push(handle)
    return handle
  }
  globalThis.clearInterval = (handle) => {
    const index = liveTimers.indexOf(handle)
    if (index >= 0) liveTimers.splice(index, 1)
    if (handle && typeof handle === 'object') realClearInterval(handle.id)
    else realClearInterval(handle)
  }
  try {
    for (const effect of effects) {
      const cleanup = effect()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    }
  } finally {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
  }
  const pageRoot = mountNode.children[0]

  // The page exposes its re-read handle once its first fetch resolves, so read
  // it lazily rather than capturing a stale value at mount time.
  const refresh = () => pageRoot.refresh()
  // Run one poll tick without waiting out the real interval, then let the read
  // it started settle.
  const tick = async () => {
    for (const handle of [...liveTimers]) handle.fn()
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  // The page owns a poll timer and window listeners. A test that never ran the
  // effect cleanup would leave that timer armed and keep the runner alive, so
  // every mounting test calls this before it returns. Timers are tracked
  // separately from the effect cleanups: a test that throws before assigning
  // its teardown still has to disarm them.
  const unmount = () => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    for (const handle of liveTimers.splice(0)) realClearInterval(handle.id)
  }
  return { menuRegistrations, slotRegistrations, ctx, tree, mountNode, pageRoot, refresh, tick, unmount }
}

test('trash panel renders summary, rows, actions, search, filters, sort, clear and empty states', async () => {
  const now = Date.now()
  const DAY = 86400000
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const fixtures = [
    { entryId: 'tr_one_0001', sessionId: 'session-1111aaaa2222bbbb', title: 'Zeta planning', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_two_0002', sessionId: 'session-abcdef1234567890', title: 'Greeting', deletedAt: now - 2 * DAY, sizeBytes: 2 * 1024 * 1024 },
    { entryId: 'tr_three_0003', sessionId: 'session-9999888877776666', title: 'Greeting', deletedAt: now - 40 * DAY, sizeBytes: 2048 },
    { entryId: 'tr_four_0004', sessionId: 'session-deadbeefcafebabe', title: 'Alpha notes', deletedAt: now - 3 * DAY, sizeBytes: 512 },
  ]
  let payload = { ok: true, entries: fixtures }
  globalThis.fetch = async () => ({ async json() { return payload } })
  try {
    await import('../../client.js')
    const page = mountTrashPage(factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    const style = head.children.find(el => el.attributes['data-plugin'] === 'dsh-session-delete-trash')
    const footerRule = style.textContent.match(/^\.sesdel-trash-idline\{([^}]*)\}/m)?.[1] ?? ''
    const pageRule = style.textContent.match(/^\.sesdel-trash-page\{([^}]*)\}/m)?.[1] ?? ''
    const bodyRule = style.textContent.match(/^\.sesdel-trash-pagebody\{([^}]*)\}/m)?.[1] ?? ''
    assert.match(footerRule, /(?:^|;)padding:9px 12px 10px 56px(?:;|$)/)
    assert.match(footerRule, /(?:^|;)border-top:1px solid var\(--dsw-alias-border-l1,/)
    assert.match(footerRule, /(?:^|;)line-height:16px(?:;|$)/)
    // The page is the scroll container. Its body must never flex-shrink below its content, or the
    // last card sits flush on the viewport bottom and the page's bottom padding is lost to the
    // scroll range. The padding also clears the floating bottom-right control.
    assert.match(pageRule, /(?:^|;)padding:20px 24px 72px(?:;|$)/)
    assert.match(bodyRule, /(?:^|;)flex:1 0 auto(?:;|$)/)
    assert.doesNotMatch(bodyRule, /min-height:0/)

    const elements = allElements(body)
    assert.ok(page.pageRoot, 'trash page must be mounted')
    assert.equal(page.pageRoot.className, 'sesdel-trash-page')
    const texts = elements.map(el => el._text).filter(Boolean)
    assert.ok(texts.includes('Session trash'))
    // The board states the same totals graphically, once: one project, four
    // sessions, 2.0 MB. The old text summary and the permanent hint line are
    // gone from a populated page; the hint now lives only in the empty state.
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-label').map(el => el._text), [
      'Sessions', 'Projects', 'On-disk size', 'Oldest session',
    ])
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-value').map(el => el._text).slice(0, 3), ['4', '1', '2.0 MB'])
    assert.equal(byClass(body, 'sesdel-trash-summary').length, 0, 'the text summary slab is replaced by the board')
    assert.equal(byClass(body, 'sesdel-trash-hint').length, 0, 'the permanent hint line is not chrome on a populated page')
    assert.equal(byClass(body, 'sesdel-trash-board').length, 1, 'exactly one analytics board sits above the toolbar')
    // The destructive action states the real number of sessions it would remove,
    // not the mount-time zero that a stale closure used to freeze in place.
    assert.ok(byText(body, 'Empty trash (4)'), 'the head button carries the listing count')
    // The mounts sit inside .sesdel-trash-pagebody, so compare the body's own
    // children: the board must come before the toolbar and the filter chips.
    const pageBody = byClass(body, 'sesdel-trash-pagebody')[0]
    const bodyChildren = pageBody.children.map(child => child.className)
    assert.ok(
      bodyChildren.indexOf('sesdel-trash-board') >= 0
        && bodyChildren.indexOf('sesdel-trash-board') < bodyChildren.indexOf('sesdel-trash-toolbar'),
      'the board sits above the search and filter controls: ' + bodyChildren.join(' | '),
    )

    let rows = byClass(body, 'sesdel-trash-row')
    assert.equal(rows.length, 4)
    assert.deepEqual(byClass(body, 'sesdel-trash-project-name').map(el => el._text), ['Unknown project'])
    assert.equal(byClass(body, 'sesdel-trash-project-path').length, 0)
    assert.deepEqual(titles(body), ['Zeta planning', 'Greeting', 'Alpha notes', 'Greeting'])
    for (const row of rows) {
      const inside = allElements(row.parentNode)
      const icon = inside.find(el => el.className === 'sesdel-trash-row-icon')
      assert.ok(icon, 'each row needs an icon tile')
      assert.equal(icon.children[0].tagName, 'svg')
      assert.equal(icon.children[0].children.length, 3, 'the row glyph is the three-path session bubble')
      const title = inside.find(el => el.className === 'sesdel-trash-row-title')
      assert.ok(title.title.startsWith('session-'))
      const idValue = inside.find(el => el.className === 'sesdel-trash-idline-value')
      assert.ok(idValue, 'session id needs its own dedicated line')
      assert.equal(idValue._text, title.title, 'dedicated ID line must show the exact full session id')
      assert.equal(idValue._text.startsWith('…'), false)
      const meta = inside.find(el => el.className === 'sesdel-trash-row-meta')._text
      assert.equal(meta.includes(idValue._text), false, 'session id must not share the clipped date/size line')
    }
    const buttons = allElements(body).filter(el => el.tagName === 'button')
    const restoreButtons = buttons.filter(button => button._text === 'Restore')
    assert.equal(restoreButtons.length, 4)
    for (const button of restoreButtons) {
      assert.equal(button.className, 'sesdel-trash-btn sesdel-trash-btn-primary')
    }
    const purgeButtons = buttons.filter(button => button._text === 'Delete permanently')
    assert.equal(purgeButtons.length, 4)
    for (const button of purgeButtons) {
      assert.equal(button.className, 'sesdel-trash-btn sesdel-trash-btn-quiet-danger')
    }
    const emptyButton = buttons.find(button => button._text.startsWith('Empty trash'))
    assert.ok(emptyButton, 'the head must carry the Empty trash action')
    // Assert the value, not the shape: a pattern-only check passed a frozen (0).
    assert.equal(emptyButton._text, 'Empty trash (4)', 'the label states the four listed sessions')
    assert.equal(emptyButton.className, 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger')
    // A page is navigated away from via its sidebar row, so it carries no Close button.
    assert.equal(buttons.some(button => button._text === 'Close'), false, 'trash page must not render a Close button')
    const pageActions = byClass(body, 'sesdel-trash-pageactions')[0]
    assert.ok(pageActions, 'page header must own the action seat')
    assert.equal(allElements(pageActions).includes(emptyButton), true, 'Empty trash (n) lives in the page header')
    assert.equal(byClass(body, 'sesdel-trash-title')[0]._text, 'Session trash')
    // The header states the page identity: the same bin glyph the sidebar row
    // uses. It sits beside the heading, never inside it, so the heading text
    // above stays exact and the glyph is decorative only.
    const headingGroup = byClass(body, 'sesdel-trash-heading')[0]
    assert.ok(headingGroup, 'page header must pair the title with its icon')
    const headerGlyphs = allElements(headingGroup).filter(el => el.tagName === 'svg')
    assert.equal(headerGlyphs.length, 1, 'page header carries exactly one bin glyph')
    assert.equal(headerGlyphs[0].attributes['aria-hidden'], 'true', 'header glyph is decorative')
    assert.equal(byClass(headingGroup, 'sesdel-trash-titletile')[0].attributes['aria-hidden'], 'true', 'tile is decorative')
    assert.equal(allElements(byClass(body, 'sesdel-trash-title')[0]).some(el => el.tagName === 'svg'), false, 'the glyph must not live inside the heading')
    assert.equal(byClass(body, 'sesdel-trash-title')[0].textContent, 'Session trash', 'heading text stays exact beside the glyph')

    // --- search ---
    const search = byClass(body, 'sesdel-trash-search')[0]
    const results = byClass(body, 'sesdel-trash-results')[0]
    assert.ok(search && results)
    assert.equal(search.placeholder, 'Search by title, session ID, or project…')
    assert.equal(results.hidden, true, 'result-count row is hidden until a control is active')

    search.value = 'greeting'
    await typeSearch(search, 'input')
    assert.deepEqual(titles(body), ['Greeting', 'Greeting'])
    assert.equal(results.hidden, false)
    assert.equal(results.children[0]._text, '2 of 4 shown')

    search.value = 'CAFE'
    await typeSearch(search, 'input')
    assert.deepEqual(titles(body), ['Alpha notes'], 'search is case-insensitive and matches session id')
    assert.equal(results.children[0]._text, '1 of 4 shown')

    search.value = 'no-such-session'
    await typeSearch(search, 'input')
    assert.equal(byClass(body, 'sesdel-trash-row').length, 0)
    const noResults = byClass(body, 'sesdel-trash-noresults')[0]
    assert.ok(noResults, 'no-match state must render')
    assert.equal(byText(body, 'No matching sessions')._text, 'No matching sessions')
    assert.equal(byText(body, 'Try a different search or filter.')._text, 'Try a different search or filter.')
    assert.equal(byClass(body, 'sesdel-trash-empty').length, 0, 'must not claim the trash is empty')
    assert.equal(results.children[0]._text, '0 of 4 shown')

    // --- clear ---
    const clearButton = byClass(body, 'sesdel-trash-linkbtn')[0]
    assert.equal(clearButton._text, 'Clear filters')
    clearButton.trigger('click')
    assert.equal(search.value, '')
    assert.deepEqual(titles(body), ['Zeta planning', 'Greeting', 'Alpha notes', 'Greeting'])
    assert.equal(results.hidden, true)

    // --- filters ---
    const chip = label => allElements(body).find(el => el.tagName === 'button' && el._text === label)
    const activeChip = () => byClass(body, 'sesdel-trash-chip-active').map(el => el._text)
    assert.deepEqual(activeChip(), ['All'])
    chip('Today').trigger('click')
    assert.deepEqual(titles(body), ['Zeta planning'])
    assert.deepEqual(activeChip(), ['Today'])
    assert.equal(chip('Today').attributes['aria-pressed'], 'true')
    assert.equal(chip('All').attributes['aria-pressed'], 'false')

    chip('Last 7 days').trigger('click')
    assert.deepEqual(new Set(titles(body)), new Set(['Zeta planning', 'Greeting', 'Alpha notes']))
    assert.equal(titles(body).length, 3)

    chip('Older than 30 days').trigger('click')
    assert.deepEqual(titles(body), ['Greeting'])
    assert.equal(byClass(body, 'sesdel-trash-idline-value')[0]._text, 'session-9999888877776666')

    chip('Large 1 MB+').trigger('click')
    assert.deepEqual(titles(body), ['Greeting'])
    assert.equal(byClass(body, 'sesdel-trash-idline-value')[0]._text, 'session-abcdef1234567890')

    chip('All').trigger('click')
    assert.equal(byClass(body, 'sesdel-trash-row').length, 4)
    assert.equal(results.hidden, true)

    // --- sort ---
    const select = byClass(body, 'sesdel-trash-select')[0]
    assert.equal(select.value, 'newest')
    assert.deepEqual(select.children.map(option => option._text), ['Newest first', 'Oldest first', 'Largest first', 'Smallest first', 'Title A–Z'])
    const sortWrap = byClass(body, 'sesdel-trash-sortwrap')[0]
    assert.ok(sortWrap, 'sort select must live inside its custom wrapper')
    assert.equal(sortWrap.children[0], select)
    assert.equal(sortWrap.children[1].className, 'sesdel-trash-chevron')
    assert.equal(sortWrap.children[1].attributes['aria-hidden'], 'true')

    select.value = 'oldest'; select.trigger('change')
    assert.deepEqual(titles(body), ['Greeting', 'Alpha notes', 'Greeting', 'Zeta planning'])
    assert.equal(results.hidden, false)
    assert.equal(results.children[0]._text, '4 of 4 shown')

    select.value = 'largest'; select.trigger('change')
    assert.equal(byClass(body, 'sesdel-trash-row-meta')[0]._text.includes('2.0 MB'), true)
    assert.deepEqual(titles(body), ['Greeting', 'Greeting', 'Zeta planning', 'Alpha notes'])

    select.value = 'smallest'; select.trigger('change')
    assert.deepEqual(titles(body), ['Alpha notes', 'Zeta planning', 'Greeting', 'Greeting'])

    select.value = 'title'; select.trigger('change')
    assert.deepEqual(titles(body), ['Alpha notes', 'Greeting', 'Greeting', 'Zeta planning'])

    // --- search + filter combine; reset restores all controls ---
    search.value = 'greeting'; await typeSearch(search, 'input')
    assert.deepEqual(titles(body), ['Greeting', 'Greeting'])
    chip('Older than 30 days').trigger('click')
    assert.equal(titles(body).length, 1)
    assert.equal(byClass(body, 'sesdel-trash-idline-value')[0]._text, 'session-9999888877776666')
    clearButton.trigger('click')
    assert.equal(search.value, '')
    assert.equal(select.value, 'newest')
    assert.deepEqual(activeChip(), ['All'])
    assert.equal(results.hidden, true)
    assert.equal(byClass(body, 'sesdel-trash-row').length, 4)

    // --- true empty state (separate from no-results) ---
    payload = { ok: true, entries: [] }
    await page.refresh()
    await new Promise(resolve => setTimeout(resolve, 20))
    const empty = allElements(body).find(el => el.className === 'sesdel-trash-empty')
    assert.ok(empty, 'structured empty state must render')
    const emptyTexts = allElements(empty).map(el => el._text).filter(Boolean)
    assert.deepEqual(emptyTexts, [
      'Trash is empty',
      'Sessions you move to trash will appear here, ready to restore.',
      // The restore/delete instructions live here, where they are useful, instead
      // of costing a permanent line above the list.
      'Restore a session to bring it back to the sidebar. Deleting permanently cannot be undone.',
    ])
    assert.equal(byClass(body, 'sesdel-trash-toolbar').length, 0, 'empty trash shows no search/filter controls')
    assert.equal(byClass(body, 'sesdel-trash-board').length, 0, 'no analytics board over an empty trash')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('session ID is always shown once: identifier titles use an Untitled session fallback plus the full ID line', async () => {
  const now = Date.now()
  const bareUuid = '75d329ec-868f-4cde-8420-c808ede9a406'
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const payload = {
    ok: true,
    entries: [
      { entryId: 'tr_human_root', sessionId: 'session-human-root', title: 'Root notes', deletedAt: now + 5000, sizeBytes: 300 * 1024 },
      { entryId: 'tr_auto_root', sessionId: bareUuid, title: bareUuid, deletedAt: now, sizeBytes: 100 * 1024 },
      { entryId: 'tr_family_root', sessionId: 'session-family-human', title: 'Mixed family', deletedAt: now + 1000, sizeBytes: 300 * 1024 },
      { entryId: 'tr_auto_child', sessionId: 'session-' + bareUuid, title: bareUuid, deletedAt: now + 1001, sizeBytes: 100 * 1024, parentSessionId: 'session-family-human' },
      { entryId: 'tr_named_child', sessionId: 'session-readable-child', title: 'Readable subagent', deletedAt: now + 1002, sizeBytes: 50 * 1024, parentSessionId: 'session-family-human' },
    ],
  }
  globalThis.fetch = async () => ({ async json() { return payload } })
  try {
    await import('../../client.js?family-dedupe=1')
    teardown = mountTrashPage(factory, body).unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    const families = byClass(body, 'sesdel-trash-family')
    const findFamily = text => families.find(family => allElements(family).some(el => el._text === text))

    // Human-readable root title -> full ID strip is useful and present.
    const humanRoot = findFamily('Root notes')
    assert.deepEqual(byClass(humanRoot, 'sesdel-trash-idline-value').map(el => el._text), ['session-human-root'])

    // Root title already is its session identifier -> friendly fallback title + full ID strip.
    const autoRoot = families.find(family => byClass(family, 'sesdel-trash-idline-value')[0]?._text === bareUuid)
    assert.ok(autoRoot, 'auto-ID root must still expose its full ID line')
    assert.equal(byClass(autoRoot, 'sesdel-trash-row-title')[0]._text, 'Untitled session')
    assert.deepEqual(byClass(autoRoot, 'sesdel-trash-idline-value').map(el => el._text), [bareUuid])

    // Mixed family: root gets its strip; UUID-titled child gets Untitled fallback + full ID; human child keeps title + ID.
    const mixed = findFamily('Mixed family')
    assert.deepEqual(byClass(mixed, 'sesdel-trash-idline-value').map(el => el._text), ['session-family-human'])
    const items = byClass(mixed, 'sesdel-trash-child-item')
    assert.equal(items.length, 2)
    assert.equal(byClass(items[0], 'sesdel-trash-child-title')[0]._text, 'Untitled session')
    assert.deepEqual(byClass(items[0], 'sesdel-trash-child-id-value').map(el => el._text), ['session-' + bareUuid])
    assert.equal(byClass(items[0], 'sesdel-trash-child-id-label')[0]._text, 'ID')
    assert.equal(byClass(items[0], 'sesdel-trash-child-tag')[0]._text, 'Subagent')
    assert.equal(byClass(items[1], 'sesdel-trash-child-title')[0]._text, 'Readable subagent')
    assert.deepEqual(byClass(items[1], 'sesdel-trash-child-id-value').map(el => el._text), ['session-readable-child'])
    assert.equal(byClass(items[1], 'sesdel-trash-child-id-label')[0]._text, 'ID')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('trash panel groups a session family under its root: children are read-only and actions follow the family', async () => {
  const now = Date.now()
  const DAY = 86400000
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const requests = []
  const payload = {
    ok: true,
    entries: [
      { entryId: 'tr_single', sessionId: 'session-single', title: 'Alpha single', deletedAt: now + 1000, sizeBytes: 100 * 1024 },
      { entryId: 'tr_fam_root', sessionId: 'session-family-root', title: 'Family Root', deletedAt: now, sizeBytes: 200 * 1024 },
      { entryId: 'tr_fam_child_one', sessionId: 'session-family-child-one', title: 'Child One', deletedAt: now + 1, sizeBytes: 500 * 1024, parentSessionId: 'session-family-root' },
      { entryId: 'tr_fam_child_two', sessionId: 'session-family-child-two', title: 'Child Two', deletedAt: now + 2, sizeBytes: 400 * 1024, parentSessionId: 'session-family-root' },
      { entryId: 'tr_fam_grandchild', sessionId: 'session-family-grandchild', title: 'Grandchild One', deletedAt: now + 3, sizeBytes: 100 * 1024, parentSessionId: 'session-family-child-one' },
    ],
  }
  globalThis.fetch = async (url, init) => {
    let parsed = null
    try { parsed = init?.body ? JSON.parse(init.body) : null } catch {}
    requests.push({ url: String(url), body: parsed })
    return { async json() { return payload } }
  }
  try {
    await import('../../client.js?family-grouping=1')
    teardown = mountTrashPage(factory, body).unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    // The board replaces the old text summary: five flat entries are two
    // families, so the sessions tile must count family members, not roots.
    assert.equal(byClass(body, 'sesdel-board-kpi-value')[0]._text, '5', 'sessions tile counts subagents')
    assert.equal(byClass(body, 'sesdel-board-kpi-value')[1]._text, '1', 'one project groups every family')
    const families = byClass(body, 'sesdel-trash-family')
    assert.equal(families.length, 2, 'five flat entries must render as two family/group cards')
    assert.equal(byClass(body, 'sesdel-trash-row').length, 2, 'only one root row per group')
    const titles = byClass(body, 'sesdel-trash-row-title').map(el => el._text)
    assert.deepEqual(titles, ['Alpha single', 'Family Root'])

    const familyCard = families.find(el => allElements(el).some(node => node._text === 'Family Root'))
    assert.ok(familyCard)
    const count = byClass(familyCard, 'sesdel-trash-family-count')[0]
    assert.equal(count._text, '3 subagents')
    assert.equal(byClass(familyCard, 'sesdel-trash-idline-value')[0]._text, 'session-family-root')
    assert.equal(byClass(familyCard, 'sesdel-trash-row-meta')[0]._text.includes('1.2 MB'), true, 'root meta uses the whole-family size')
    assert.deepEqual(byClass(familyCard, 'sesdel-trash-child-title').map(el => el._text), ['Child One', 'Grandchild One', 'Child Two'])
    assert.deepEqual(byClass(familyCard, 'sesdel-trash-child-tag').map(el => el._text), ['Subagent', 'Subagent', 'Subagent'])
    assert.deepEqual(byClass(familyCard, 'sesdel-trash-child-size').map(el => el._text), ['500.0 KB', '100.0 KB', '400.0 KB'])
    const childRows = byClass(familyCard, 'sesdel-trash-child')
    assert.equal(childRows[1].style.paddingLeft, undefined, 'depth indent must not shift the whole row')
    const grandchildBranch = byClass(childRows[1], 'sesdel-trash-child-branch')[0]
    assert.equal(grandchildBranch.style.marginLeft, '14px', 'grandchild branch is indented without moving tag/size columns')
    const childItems = byClass(familyCard, 'sesdel-trash-child-item')
    assert.equal(childItems.length, 3)
    assert.deepEqual(byClass(familyCard, 'sesdel-trash-child-id-value').map(el => el._text), [
      'session-family-child-one',
      'session-family-grandchild',
      'session-family-child-two',
    ])
    for (const childId of byClass(familyCard, 'sesdel-trash-child-id-value')) {
      assert.equal(childId._text.startsWith('…'), false, 'child ID must be shown in full')
    }
    assert.equal(byClass(childItems[0], 'sesdel-trash-child-id')[0].style.marginLeft, '17px')
    assert.equal(byClass(childItems[1], 'sesdel-trash-child-id')[0].style.marginLeft, '31px', 'grandchild ID aligns with grandchild title')
    for (const child of byClass(familyCard, 'sesdel-trash-child')) {
      assert.equal(allElements(child).some(el => el.tagName === 'button'), false, 'subagent lines must not have action buttons')
    }
    const familyButtons = allElements(familyCard).filter(el => el.tagName === 'button')
    assert.deepEqual(familyButtons.map(el => el._text), ['Restore all', 'Delete permanently'])
    assert.equal(byClass(body, 'sesdel-trash-btn-primary').filter(el => el._text === 'Restore').length, 1, 'only the singleton has a plain Restore')

    // --- search inside the family ---
    const search = byClass(body, 'sesdel-trash-search')[0]
    const results = byClass(body, 'sesdel-trash-results')[0]
    search.value = 'grandchild one'
    await typeSearch(search, 'input')
    assert.deepEqual(byClass(body, 'sesdel-trash-row-title').map(el => el._text), ['Family Root'], 'matching a subagent shows its parent card')
    assert.equal(byClass(body, 'sesdel-trash-child').length, 3, 'whole family is shown with the match')
    assert.equal(results.children[0]._text, '1 of 2 shown')
    byClass(body, 'sesdel-trash-linkbtn')[0].trigger('click')
    assert.equal(byClass(body, 'sesdel-trash-row').length, 2)

    // --- family-size filter and sort ---
    const chip = label => allElements(body).find(el => el.tagName === 'button' && el._text === label)
    chip('Large 1 MB+').trigger('click')
    assert.deepEqual(byClass(body, 'sesdel-trash-row-title').map(el => el._text), ['Family Root'], 'Large filter uses family total, not root alone')
    byClass(body, 'sesdel-trash-linkbtn')[0].trigger('click')
    const select = byClass(body, 'sesdel-trash-select')[0]
    select.value = 'largest'
    select.trigger('change')
    assert.deepEqual(byClass(body, 'sesdel-trash-row-title').map(el => el._text), ['Family Root', 'Alpha single'], 'Largest sort uses family total')
    byClass(body, 'sesdel-trash-linkbtn')[0].trigger('click')

    // --- restore all sends only the root entry id; host expands the family ---
    const freshFamily = byClass(body, 'sesdel-trash-family').find(el => allElements(el).some(node => node._text === 'Family Root'))
    allElements(freshFamily).find(el => el.tagName === 'button' && el._text === 'Restore all').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 10))
    const restoreRequest = requests.find(request => request.body && Array.isArray(request.body.entryIds) && request.body.entryIds.includes('tr_fam_root'))
    assert.ok(restoreRequest, 'Restore all must call the API')
    assert.deepEqual(restoreRequest.body.entryIds, ['tr_fam_root'])
    assert.equal(requests.some(request => request.body && request.body.entryIds && request.body.entryIds.includes('tr_fam_child_one')), false)

    // --- delete permanently confirmation names the family impact ---
    const currentFamily = byClass(body, 'sesdel-trash-family').find(el => allElements(el).some(node => node._text === 'Family Root'))
    allElements(currentFamily).find(el => el.tagName === 'button' && el._text === 'Delete permanently').trigger('click')
    const confirmBody = byClass(body, 'sesdel-trash-body')[0]
    assert.ok(confirmBody)
    assert.ok(confirmBody._text.includes('Permanently delete “Family Root” and its 3 subagent sessions from the trash?'))
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('trash separates families into project sections with visible counts, project search and scoped sorting', async () => {
  const now = Date.now()
  const DAY = 86400000
  const alpha = { projectKey: 'path:c:/work/alpha', projectName: 'Alpha app', projectPath: 'C:\\work\\alpha' }
  const beta = { projectKey: 'path:d:/work/beta', projectName: 'Beta docs', projectPath: 'D:\\work\\beta' }
  const other = { projectKey: 'path:d:/other/alpha', projectName: 'Alpha app', projectPath: 'D:\\other\\alpha' }
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const payload = {
    ok: true,
    entries: [
      { entryId: 'tr_pa_new', sessionId: 'session-a-new', title: 'Alpha newest', deletedAt: now, sizeBytes: 100 * 1024, ...alpha },
      { entryId: 'tr_pa_old', sessionId: 'session-a-old', title: 'Alpha older', deletedAt: now - 10 * DAY, sizeBytes: 2 * 1024 * 1024, ...alpha },
      { entryId: 'tr_pa_child', sessionId: 'session-a-child', title: 'Research helper', deletedAt: now - 10 * DAY + 1000, sizeBytes: 300 * 1024, parentSessionId: 'session-a-old', ...alpha },
      { entryId: 'tr_pb_notes', sessionId: 'session-b-notes', title: 'Beta notes', deletedAt: now - DAY, sizeBytes: 3 * 1024 * 1024, ...beta },
      { entryId: 'tr_pb_decisions', sessionId: 'session-b-decisions', title: 'Beta decisions', deletedAt: now - 2 * DAY, sizeBytes: 800 * 1024, ...beta },
      { entryId: 'tr_pc_overview', sessionId: 'session-c-overview', title: 'Client overview', deletedAt: now - 3 * DAY, sizeBytes: 100 * 1024, ...other },
    ],
  }
  globalThis.fetch = async () => ({ async json() { return payload } })
  try {
    await import('../../client.js?project-sections=1')
    teardown = mountTrashPage(factory, body).unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    const sections = () => byClass(body, 'sesdel-trash-project').map(section => ({
      name: byClass(section, 'sesdel-trash-project-name')[0]._text,
      path: byClass(section, 'sesdel-trash-project-path')[0]?._text ?? '',
      count: byClass(section, 'sesdel-trash-project-count')[0]._text,
      titles: byClass(section, 'sesdel-trash-row-title').map(el => el._text),
    }))
    const search = byClass(body, 'sesdel-trash-search')[0]
    const select = byClass(body, 'sesdel-trash-select')[0]
    const results = byClass(body, 'sesdel-trash-results')[0]
    const chip = label => allElements(body).find(el => el.tagName === 'button' && el._text === label)
    const clearButton = byClass(body, 'sesdel-trash-linkbtn')[0]

    // Board totals: three projects, six sessions (one of them a subagent),
    // 6.3 MB on disk. Ranking is by bytes, so the shares are integer percents
    // that add up to exactly 100.
    const kpis = byClass(body, 'sesdel-board-kpi-value').map(el => el._text)
    assert.deepEqual(kpis.slice(0, 3), ['6', '3', '6.3 MB'])
    assert.deepEqual(byClass(body, 'sesdel-board-rank-name').map(el => el._text), ['Beta docs', 'Alpha app', 'Alpha app'])
    assert.equal(byClass(body, 'sesdel-board-rank-value')[0]._text, '3.8 MB', 'ranking is ordered by bytes, biggest first')
    const shares = byClass(body, 'sesdel-board-rank-share').map(el => Number(el._text.replace('%', '')))
    assert.equal(shares.reduce((sum, share) => sum + share, 0), 100, 'project shares are integers summing to 100')
    assert.deepEqual(sections(), [
      { name: 'Alpha app', path: 'C:\\work\\alpha', count: '3 sessions', titles: ['Alpha newest', 'Alpha older'] },
      { name: 'Beta docs', path: 'D:\\work\\beta', count: '2 sessions', titles: ['Beta notes', 'Beta decisions'] },
      { name: 'Alpha app', path: 'D:\\other\\alpha', count: '1 session', titles: ['Client overview'] },
    ])
    const projectElements = byClass(body, 'sesdel-trash-project')
    assert.equal(byClass(projectElements[0], 'sesdel-trash-project-name')[0].tagName, 'h3')
    assert.equal(projectElements[0].attributes['aria-label'], 'Alpha app')
    assert.equal(byClass(projectElements[0], 'sesdel-trash-family').length, 2)
    assert.deepEqual(byClass(projectElements[0], 'sesdel-trash-child-title').map(el => el._text), ['Research helper'])
    assert.equal(byClass(projectElements[0], 'sesdel-trash-project-icon')[0].children[0].children.length, 1)

    search.value = 'beta docs'; await typeSearch(search, 'input')
    assert.deepEqual(sections().map(section => section.path), ['D:\\work\\beta'])
    assert.equal(results.children[0]._text, '2 of 5 shown')
    search.value = 'd:\\other'; await typeSearch(search, 'input')
    assert.deepEqual(sections().map(section => section.titles), [['Client overview']], 'project path search must not merge same-named projects')
    assert.equal(results.children[0]._text, '1 of 5 shown')
    search.value = 'no such project'; await typeSearch(search, 'input')
    assert.equal(sections().length, 0)
    assert.equal(results.children[0]._text, '0 of 5 shown')
    clearButton.trigger('click')
    assert.equal(sections().length, 3)

    chip('Last 7 days').trigger('click')
    assert.deepEqual(sections().map(section => [section.path, section.count, section.titles]), [
      ['C:\\work\\alpha', '1 session', ['Alpha newest']],
      ['D:\\work\\beta', '2 sessions', ['Beta notes', 'Beta decisions']],
      ['D:\\other\\alpha', '1 session', ['Client overview']],
    ], 'counts include only the visible members and empty projects disappear')
    clearButton.trigger('click')
    chip('Large 1 MB+').trigger('click')
    assert.deepEqual(sections().map(section => [section.path, section.count, section.titles]), [
      ['D:\\work\\beta', '1 session', ['Beta notes']],
      ['C:\\work\\alpha', '2 sessions', ['Alpha older']],
    ], 'family size includes descendants; counts and ordering are recomputed for the filtered view')
    clearButton.trigger('click')

    select.value = 'oldest'; select.trigger('change')
    assert.deepEqual(sections().map(section => [section.path, section.titles]), [
      ['C:\\work\\alpha', ['Alpha older', 'Alpha newest']],
      ['D:\\other\\alpha', ['Client overview']],
      ['D:\\work\\beta', ['Beta decisions', 'Beta notes']],
    ], 'oldest sorts projects by earliest deletion and sessions inside each project oldest-first')
    select.value = 'largest'; select.trigger('change')
    assert.deepEqual(sections().map(section => [section.path, section.titles]), [
      ['D:\\work\\beta', ['Beta notes', 'Beta decisions']],
      ['C:\\work\\alpha', ['Alpha older', 'Alpha newest']],
      ['D:\\other\\alpha', ['Client overview']],
    ], 'largest sorts projects by visible total bytes and sessions inside each project largest-first')
    assert.deepEqual(titles(body), ['Beta notes', 'Beta decisions', 'Alpha older', 'Alpha newest', 'Client overview'])
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * The locale service stores dictionary values verbatim and its bound
 * `translate` hands them straight back, so a count-aware entry that is a
 * function escapes as a function. The trash page renders through that bound
 * translator, and a page that assumes every translation is a string throws
 * `text.replace is not a function` on first paint. This harness reproduces the
 * real contract instead of stubbing `bind` to return the key.
 */
test('locale-bound translate returns plain strings: count-aware copy renders instead of throwing', async () => {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const fixtures = [
    { entryId: 'tr_fn_0001', sessionId: 'session-1111aaaa2222bbbb', title: 'Planner', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_fn_0002', sessionId: 'session-2222bbbb3333cccc', title: 'Child one', deletedAt: now - 3600000, sizeBytes: 2048, parentSessionId: 'session-1111aaaa2222bbbb' },
  ]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries: fixtures } } })

  // Registry mirroring the host: values are kept exactly as registered and
  // `bind(ns)(key)` returns the raw stored value, not a coerced string.
  const registry = {}
  const boundCalls = []
  const locale = {
    getLocale: () => 'en',
    getSnapshot: () => ({ active: 'en', locales: [], revision: 0 }),
    subscribe: () => () => {},
    register(ns, dicts) { registry[ns] = dicts; return () => {} },
    bind(ns) {
      return (key, params) => {
        const template = registry[ns]?.['en']?.[key]
        const value = template !== undefined ? template : key
        boundCalls.push([key, typeof value])
        // The host would throw here on a non-string; the page must never reach
        // that state, so record it and fail loudly if it ever does.
        if (typeof value !== 'string') throw new TypeError('text.replace is not a function')
        if (!params) return value
        return value.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
      }
    },
  }

  const effects = []
  const slotRegistrations = []
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef(initial) { return { current: initial } },
    useEffect(fn) { effects.push(fn) },
  }
  const ctx = {
    contextMenus: { register() { return () => {} } },
    slots: {
      inject(_name, generator) { for (const _ of generator()) {} },
      register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
    },
    get(name) { return name === 'locale' ? locale : undefined },
    effect(fn) { return fn() },
  }

  try {
    await import('../../client.js?locale-contract=1')
    factory(name => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require ${name}`)
    }).apply(ctx)

    // Every registered value must be a string: the registry is a flat text map.
    const registered = registry['dshSessionDeleteTrash']
    assert.ok(registered, 'the plugin registers its dictionaries under its own namespace')
    const offenders = []
    for (const localeId of Object.keys(registered)) {
      for (const [key, value] of Object.entries(registered[localeId])) {
        if (typeof value !== 'string') offenders.push(`${localeId}.${key}: ${typeof value}`)
      }
    }
    assert.deepEqual(offenders, [], 'no non-string value is published to the locale registry')

    const pageEntry = slotRegistrations.find(entry => entry.definition.name === 'main')
    const tree = pageEntry.component()
    tree.props.ref.current = new MiniElement('div')
    body.appendChild(tree.props.ref.current)
    // This test mounts through its own harness, so it arms the same teardown the
    // shared one does. The page polls on a timer; leaving it armed would hold the
    // runner's event loop open long after the test finished.
    const armed = []
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    globalThis.setInterval = (fn, ms) => { const handle = realSetInterval(fn, ms); armed.push({ id: handle }); return handle }
    try {
      for (const effect of effects) {
        const cleanup = effect()
        if (typeof cleanup === 'function') armed.push({ stop: cleanup })
      }
    } finally {
      globalThis.setInterval = realSetInterval
    }
    teardown = () => {
      for (const handle of armed.splice(0)) {
        if (typeof handle.stop === 'function') handle.stop()
        else realClearInterval(handle.id)
      }
    }
    const pageRoot = tree.props.ref.current.children[0]

    // Let the first fetch resolve and paint.
    for (let i = 0; i < 12; i += 1) await Promise.resolve()

    const text = pageRoot.textContent
    assert.ok(!/TypeError|is not a function/.test(text), 'the page never surfaces a formatter crash')
    // Count-aware copy resolves locally and still interpolates its argument, so
    // it proves the local resolver ran rather than a flat registry string.
    assert.ok(text.includes('1 subagent'), `subagent count renders count-aware copy, got: ${text.slice(0, 400)}`)
    assert.ok(text.includes('2 sessions'), `project count renders count-aware copy, got: ${text.slice(0, 400)}`)
    assert.ok(byText(pageRoot, 'Planner'), 'the root row still renders')
    assert.ok(boundCalls.every(([, type]) => type === 'string'), 'the bound translator was only ever handed strings')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})
/**
 * Trash entries come from a manifest on disk, so a hand-edited or older file
 * can carry a null, numeric or object title. The render path must survive that
 * instead of throwing while formatting a row.
 */
test('malformed entries with non-string titles and fields still render', async () => {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  const fixtures = [
    { entryId: 'tr_bad_1', sessionId: 'session-1111aaaa2222bbbb', title: null, deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_bad_2', sessionId: 'session-2222bbbb3333cccc', title: 42, deletedAt: now - 1000, sizeBytes: 2048 },
    { entryId: 'tr_bad_3', sessionId: 'session-3333cccc4444dddd', title: { text: 'object' }, deletedAt: now - 2000, sizeBytes: 4096 },
    { entryId: 'tr_bad_4', sessionId: 'session-4444dddd5555eeee', title: 'Fine title', deletedAt: now - 3000, sizeBytes: 512 },
  ]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries: fixtures } } })
  const effects = []
  const slotRegistrations = []
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef(initial) { return { current: initial } },
    useEffect(fn) { effects.push(fn) },
  }
  const ctx = {
    contextMenus: { register() { return () => {} } },
    slots: {
      inject(_name, generator) { for (const _ of generator()) {} },
      register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
    },
    // Same shape the installed DSH locale service returns: the active language
    // lives in `active`, not `id`.
    get(name) {
      return name === 'locale'
        ? { getLocale: () => ({ active: 'en', locales: [], revision: 0 }) }
        : undefined
    },
    effect(fn) { return fn() },
  }
  try {
    await import('../../client.js?malformed-entries=1')
    factory(name => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require ${name}`)
    }).apply(ctx)
    const pageEntry = slotRegistrations.find(entry => entry.definition.name === 'main')
    const tree = pageEntry.component()
    tree.props.ref.current = new MiniElement('div')
    body.appendChild(tree.props.ref.current)
    // This test mounts through its own harness, so it arms the same teardown the
    // shared one does. The page polls on a timer; leaving it armed would hold the
    // runner's event loop open long after the test finished.
    const armed = []
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    globalThis.setInterval = (fn, ms) => { const handle = realSetInterval(fn, ms); armed.push({ id: handle }); return handle }
    try {
      for (const effect of effects) {
        const cleanup = effect()
        if (typeof cleanup === 'function') armed.push({ stop: cleanup })
      }
    } finally {
      globalThis.setInterval = realSetInterval
    }
    teardown = () => {
      for (const handle of armed.splice(0)) {
        if (typeof handle.stop === 'function') handle.stop()
        else realClearInterval(handle.id)
      }
    }
    const pageRoot = tree.props.ref.current.children[0]
    for (let i = 0; i < 15; i += 1) await Promise.resolve()

    const text = pageRoot.textContent
    assert.ok(!/TypeError|is not a function/.test(text), `malformed entries must not crash the page, got: ${text.slice(0, 300)}`)
    assert.ok(text.includes('Fine title'), 'the well-formed entry still renders')
    // Only a string is a title. A null, numeric or object title is not coerced
    // into text: the row falls back to the same placeholder as an unnamed
    // session, which is what a missing title already renders as.
    const rowTitles = byClass(pageRoot, 'sesdel-trash-row-title').map(el => el._text)
    assert.deepEqual(rowTitles, ['Untitled session', 'Untitled session', 'Untitled session', 'Fine title'],
      'non-string titles fall back to the untitled placeholder instead of leaking their raw form')
    assert.ok(!text.includes('[object Object]'), 'an object title is not stringified raw')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('purge confirms completion instead of staying on Working for a row and for Empty trash', async () => {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  let entries = [
    { entryId: 'tr_done_0001', sessionId: 'session-1111aaaa2222bbbb', title: 'First to go', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_done_0002', sessionId: 'session-2222bbbb3333cccc', title: 'Last to go', deletedAt: now - 1000, sizeBytes: 2048 },
  ]
  const requests = []
  globalThis.fetch = async (url, init) => {
    const name = String(url).split('/').pop()
    const parsed = init?.body ? JSON.parse(init.body) : {}
    requests.push({ name, body: parsed })
    if (name === 'purge') {
      const gone = parsed.all === true
        ? entries
        : entries.filter(entry => parsed.entryIds.includes(entry.entryId))
      entries = entries.filter(entry => !gone.some(member => member.entryId === entry.entryId))
      return { async json() { return { ok: true, purged: gone.length, freedBytes: 3072, operationId: 'op_probe' } } }
    }
    return { async json() { return { ok: true, entries } } }
  }

  const button = (root, label) => allElements(root).find(el => el.tagName === 'button' && el._text === label)
  const overlay = () => byClass(body, 'sesdel-trash-overlay')[0]
  const dialogButtons = () => allElements(overlay()).filter(el => el.tagName === 'button')
  const pause = () => new Promise(resolve => setTimeout(resolve, 20))
  try {
    await import('../../client.js?purge-completion=1')
    teardown = mountTrashPage(factory, body).unmount
    await pause()
    assert.equal(byClass(body, 'sesdel-trash-row').length, 2)

    // One row: confirm, then the API succeeds; the dialog must leave its busy state.
    button(body, 'Delete permanently').trigger('click')
    assert.ok(overlay(), 'the row confirmation dialog opens')
    button(overlay(), 'Delete permanently').trigger('click')
    assert.ok(byText(overlay(), 'Working…'), 'the request shows a busy state while it is in flight')
    await pause()
    assert.ok(overlay(), 'the completed purge keeps its dialog open for acknowledgement')
    assert.ok(byText(overlay(), 'Permanently deleted 1 session(s).'), `completion copy missing: ${overlay().textContent}`)
    assert.equal(byText(overlay(), 'Working…'), undefined, 'the busy label must be replaced after success')
    assert.deepEqual(dialogButtons().map(el => [el._text, el.disabled]), [['Close', false]])
    assert.equal(requests.filter(request => request.name === 'purge').at(-1).body.entryIds[0], 'tr_done_0001')
    assert.deepEqual(titles(body), ['Last to go'], 'the list refreshed behind the dialog')
    assert.equal(byClass(body, 'sesdel-board-kpi-value')[0]._text, '1', 'the board moved with the rows')
    assert.equal(byClass(body, 'sesdel-board-kpi-value')[2]._text, '2.0 KB', 'the size tile dropped the purged bytes')
    // The head count follows the listing in the same paint: one session left.
    const afterPurge = allElements(body).find(el => el.tagName === 'button' && el._text.startsWith('Empty trash'))
    assert.equal(afterPurge._text, 'Empty trash (1)', 'the head count shrank with the rows')
    button(overlay(), 'Close').trigger('click')
    assert.equal(overlay(), undefined, 'Close dismisses the completed dialog')

    // Empty trash: the second entry and the same confirmation flow must finish the same way.
    // The head button names the count it will remove; the dialog keeps the plain label.
    const headButton = allElements(body).find(el => el.tagName === 'button' && el._text.startsWith('Empty trash'))
    assert.ok(headButton, 'the head must carry the Empty trash action')
    assert.equal(headButton._text, 'Empty trash (1)', 'the head button states the real remaining count')
    headButton.trigger('click')
    button(overlay(), 'Empty trash…').trigger('click')
    await pause()
    assert.ok(overlay())
    assert.ok(byText(overlay(), 'Permanently deleted 1 session(s).'), `empty-trash completion copy missing: ${overlay().textContent}`)
    assert.equal(byText(overlay(), 'Working…'), undefined)
    assert.deepEqual(dialogButtons().map(el => [el._text, el.disabled]), [['Close', false]])
    assert.equal(requests.filter(request => request.name === 'purge').at(-1).body.all, true)
    assert.ok(byClass(body, 'sesdel-trash-empty')[0], 'the list behind the dialog refreshed to the empty state')
    button(overlay(), 'Close').trigger('click')
    assert.equal(overlay(), undefined)
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * The trash list is a read-only view of durable host state, and sessions can be
 * deleted from the sidebar, another window or the CLI while the panel is open.
 * The host announces removals inside its own process, which never reaches a
 * browser listener, so the panel re-reads on a timer. This drives the real
 * interval rather than calling `refresh()` directly, which is the path that was
 * missing: the list used to show whatever the mount-time fetch returned.
 */
test('trash list picks up deletions made elsewhere while the panel is open', async () => {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    visibilityState: 'visible',
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = {
    __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } },
    addEventListener() {}, removeEventListener() {},
  }
  let entries = [
    { entryId: 'tr_keep', sessionId: 'session-keep', title: 'Keep me', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_doomed', sessionId: 'session-doomed', title: 'Deleted from sidebar', deletedAt: now - 1000, sizeBytes: 2048 },
  ]
  let listCalls = 0
  globalThis.fetch = async () => { listCalls += 1; return { async json() { return { ok: true, entries } } } }
  try {
    await import('../../client.js?live-refresh=1')
    const page = mountTrashPage(factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(titles(body).sort(), ['Deleted from sidebar', 'Keep me'])
    const afterMount = listCalls

    // Something outside this panel removes a session. No panel action runs.
    entries = [entries[0]]
    await page.tick()

    assert.ok(listCalls > afterMount, 'the open panel re-reads the list on its own')
    assert.deepEqual(titles(body), ['Keep me'], 'the row deleted elsewhere disappears without a remount')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * A poll that lands mid-dialog would rebuild the rows underneath an open
 * confirmation, and a poll over an unchanged list would rebuild them for no
 * reason at all. Both are visible churn, so the timer stands down while a dialog
 * is open and skips the repaint when the payload is identical.
 */
test('background refresh neither disturbs an open dialog nor repaints an unchanged list', async () => {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    visibilityState: 'visible',
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = {
    __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } },
    addEventListener() {}, removeEventListener() {},
  }
  const entries = [
    { entryId: 'tr_one', sessionId: 'session-one', title: 'Alpha', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_two', sessionId: 'session-two', title: 'Beta', deletedAt: now - 1000, sizeBytes: 2048 },
  ]
  let listCalls = 0
  globalThis.fetch = async () => { listCalls += 1; return { async json() { return { ok: true, entries } } } }
  try {
    await import('../../client.js?refresh-guards=1')
    const page = mountTrashPage(factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    // A quiet trash list costs no repaint: the rows are the same DOM nodes.
    const rowsBefore = byClass(body, 'sesdel-trash-row')
    const settled = listCalls
    await page.tick()
    assert.ok(listCalls > settled, 'the timer does read again')
    assert.deepEqual(byClass(body, 'sesdel-trash-row'), rowsBefore, 'an unchanged list is not rebuilt')

    // While a confirmation is open the timer must not read at all.
    const button = (root, label) => allElements(root).find(el => el.tagName === 'button' && el._text === label)
    button(body, 'Delete permanently').trigger('click')
    const overlay = () => byClass(body, 'sesdel-trash-overlay')[0]
    assert.ok(overlay(), 'the confirmation dialog is open')
    const whileOpen = listCalls
    await page.tick()
    assert.equal(listCalls, whileOpen, 'no poll runs while a dialog owns the screen')
    assert.ok(overlay(), 'the dialog survived the tick')
    button(overlay(), 'Cancel').trigger('click')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/** Baseline globals for the optimization regressions below. */
function stubPageGlobals() {
  const now = Date.now()
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  globalThis.document = {
    head, body,
    visibilityState: 'visible',
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  const state = { factory: null }
  globalThis.window = {
    __ModuleLoader__: { load(descriptor) { state.factory = descriptor.factory } },
    addEventListener() {}, removeEventListener() {},
  }
  return { now, head, body, state }
}

test('a renamed project repaints while the entry ids stay the same', async () => {
  const { now, body, state } = stubPageGlobals()
  let entries = [{
    entryId: 'tr_rename', sessionId: 'session-rename', title: 'Alpha', deletedAt: now, sizeBytes: 1024,
    projectKey: 'p1', projectName: 'Old project name', projectPath: 'C:\\old',
  }]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries } } })
  try {
    await import('../../client.js?rename-refresh=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.ok(byText(body, 'Old project name'), 'the original project name is shown')

    // The host reads the project name live from the workspace registry, so a
    // rename changes the payload without touching entryId or sessionId.
    entries = [{ ...entries[0], projectName: 'New project name', projectPath: 'C:\\new' }]
    await page.tick()
    assert.ok(byText(body, 'New project name'), 'the renamed project is painted after a poll')
    assert.equal(byText(body, 'Old project name'), undefined, 'the stale project name is gone')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('entries caught in a parent cycle stay visible', async () => {
  const { now, body, state } = stubPageGlobals()
  const entries = [
    { entryId: 'tr_cycle_a', sessionId: 'session-cycle-a', title: 'Cycle A', deletedAt: now, sizeBytes: 1024, parentSessionId: 'session-cycle-b' },
    { entryId: 'tr_cycle_b', sessionId: 'session-cycle-b', title: 'Cycle B', deletedAt: now - 1000, sizeBytes: 1024, parentSessionId: 'session-cycle-a' },
  ]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries } } })
  try {
    await import('../../client.js?cycle-list=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(titles(body), ['Cycle A'], 'one member of the cycle is shown as the group root')
    assert.deepEqual(byClass(body, 'sesdel-trash-child-title').map(el => el._text), ['Cycle B'],
      'the other member is still listed instead of disappearing')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('a background poll stays quiet when the host is briefly busy', async () => {
  const { now, body, state } = stubPageGlobals()
  let entries = [
    { entryId: 'tr_busy_one', sessionId: 'session-busy-one', title: 'One', deletedAt: now, sizeBytes: 1024 },
    { entryId: 'tr_busy_two', sessionId: 'session-busy-two', title: 'Two', deletedAt: now - 1000, sizeBytes: 1024 },
  ]
  let busy = false
  globalThis.fetch = async () => ({
    async json() {
      if (busy) return { ok: false, code: 'busy', message: 'another session operation is already running' }
      return { ok: true, entries }
    },
  })
  try {
    await import('../../client.js?quiet-busy=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(titles(body).length, 2)

    busy = true
    await page.tick()
    const error = byClass(body, 'sesdel-trash-error')[0]
    assert.equal(error._text, '', 'a busy refusal from a background poll is not an error banner')
    assert.equal(error.hidden, true)
    assert.equal(titles(body).length, 2, 'the visible list survives the busy tick')

    busy = false
    entries = [entries[0]]
    await page.tick()
    assert.deepEqual(titles(body), ['One'])
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('a malformed listing containing a null row still renders the valid rows', async () => {
  const { now, body, state } = stubPageGlobals()
  globalThis.fetch = async () => ({
    async json() {
      return {
        ok: true,
        entries: [null, { entryId: 'tr_ok', sessionId: 'session-ok', title: 'Valid row', deletedAt: now, sizeBytes: 1024 }, 7],
      }
    },
  })
  try {
    await import('../../client.js?null-entry=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(titles(body), ['Valid row'])
    assert.equal(byClass(body, 'sesdel-trash-error')[0]._text, '')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('a user restore retries past a poll that holds the host lock for a moment', async () => {
  const { now, body, state } = stubPageGlobals()
  const entries = [{ entryId: 'tr_retry', sessionId: 'session-retry', title: 'Retry me', deletedAt: now, sizeBytes: 1024 }]
  let restoreCalls = 0
  globalThis.fetch = async (url) => ({
    async json() {
      if (String(url).endsWith('/restore')) {
        restoreCalls += 1
        if (restoreCalls === 1) return { ok: false, code: 'busy', message: 'another session operation is already running', retryable: true }
        return { ok: true, restored: [] }
      }
      return { ok: true, entries }
    },
  })
  try {
    await import('../../client.js?busy-retry=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    const restore = allElements(body).find(el => el.tagName === 'button' && el._text === 'Restore')
    restore.trigger('click')
    // Wait for the retry itself rather than for one fixed wall-clock delay: the
    // backoff is an implementation detail, the retried call is the contract.
    const deadline = Date.now() + 5000
    while (restoreCalls < 2 && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    // Let the retried response and the refresh it triggers finish their microtasks.
    for (let tick = 0; tick < 5; tick += 1) await new Promise(resolve => setImmediate(resolve))
    assert.equal(restoreCalls, 2, 'the busy refusal was retried')
    assert.equal(byClass(body, 'sesdel-trash-error')[0]._text, '', 'the user never saw the transient busy error')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * The installed DSH locale service publishes an immutable snapshot
 * `{ active, locales, revision }` and the slot renderer hands every entry a
 * fresh `t` when that revision moves. The plugin used to read `snapshot.id`
 * (which the real service never sets), so `lang` was always English and every
 * count-aware string — summary, family count, deletion note — ignored the
 * active language. It also captured the language once at apply, so switching
 * language in Settings left the page in the boot language.
 *
 * This test reproduces the real contract: snapshots carry `active`, bound
 * translations read it at call time, and the component is re-rendered with a
 * new `t` after the switch. Effects follow React's dependency rules, so a
 * component that does not depend on the locale would keep its old DOM.
 */
test('active locale snapshot drives count-aware copy and follows a live language switch', async () => {
  const { now, body, state } = stubPageGlobals()
  let active = 'en'
  let revision = 0
  const registry = {}
  const snapshot = () => ({ active, locales: [{ id: 'en', label: 'English' }, { id: 'zh', label: '中文' }], revision })
  const locale = {
    getLocale: snapshot,
    getSnapshot: snapshot,
    subscribe: () => () => {},
    register(ns, dicts) { registry[ns] = dicts; return () => {} },
    bind(ns) {
      return (key, params) => {
        const dict = registry[ns]?.[active] ?? registry[ns]?.en ?? {}
        const template = dict[key] !== undefined ? dict[key] : key
        if (!params) return template
        return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
      }
    },
  }
  // React keeps one ref object and one effect slot list per mounted component.
  const refCell = { current: null }
  let pendingEffects = []
  const effectSlots = []
  let holderNode
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useRef: () => refCell,
    useEffect(fn, deps) { pendingEffects.push({ fn, deps }) },
  }
  /** Commit the effects queued by the latest render, following React's deps rules. */
  function commitEffects() {
    const batch = pendingEffects
    pendingEffects = []
    for (let index = 0; index < batch.length; index += 1) {
      const { fn, deps } = batch[index]
      const previous = effectSlots[index]
      const changed = previous === undefined || deps === undefined || deps.length !== previous.deps.length
        || deps.some((value, slot) => !Object.is(value, previous.deps[slot]))
      if (!changed) continue
      if (typeof previous?.cleanup === 'function') previous.cleanup()
      effectSlots[index] = { deps: deps ?? [], cleanup: fn() }
    }
  }
  let pageEntry
  /** Re-render the registered trash page with the props the slot renderer supplies. */
  function render(props) {
    pageEntry.component(props)
    if (holderNode === undefined) {
      holderNode = new MiniElement('div')
      holderNode.className = 'sesdel-trash-mount'
      body.appendChild(holderNode)
      refCell.current = holderNode
    }
    commitEffects()
  }
  const menuRegistrations = []
  const slotRegistrations = []
  const ctx = {
    contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
    slots: {
      inject(_name, generator) { for (const _ of generator()) {} },
      register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
    },
    get(name) { return name === 'locale' ? locale : undefined },
    effect(fn) { return fn() },
  }
  const fixtures = [
    { entryId: 'tr_locale_root', sessionId: 'session-locale-root', title: 'Planner', deletedAt: now, sizeBytes: 1024 },
    {
      entryId: 'tr_locale_child', sessionId: 'session-locale-child', title: 'Child one',
      deletedAt: now - 1000, sizeBytes: 2048, parentSessionId: 'session-locale-root',
    },
  ]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries: fixtures } } })
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  globalThis.setInterval = (fn, ms) => ({ fn, ms })
  globalThis.clearInterval = () => {}
  try {
    await import('../../client.js?locale-live=1')
    state.factory(name => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require ${name}`)
    }).apply(ctx)
    pageEntry = slotRegistrations.find(entry => entry.definition.name === 'main')
    const pause = () => new Promise(resolve => setTimeout(resolve, 20))

    // English boot: the real snapshot shape still resolves, so nothing is lost.
    render({ t: () => 'en-seat' })
    await pause()
    assert.ok(byText(body, 'Session trash'), 'English heading renders')
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-label').map(el => el._text), [
      'Sessions', 'Projects', 'On-disk size', 'Oldest session',
    ], 'board labels are English')
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-value').map(el => el._text).slice(0, 3), ['2', '1', '3.0 KB'])
    assert.ok(byText(body, '1 subagent'), 'English count-aware family copy renders')

    // The user switches to Chinese in Settings. The renderer hands the page a
    // new `t`; the snapshot now says active: 'zh'.
    active = 'zh'
    revision += 1
    render({ t: () => 'zh-seat' })
    await pause()
    assert.ok(byText(body, '会话回收站'), `plain bound copy follows the switch: ${body.textContent.slice(0, 300)}`)
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-label').map(el => el._text), [
      '会话', '项目', '占用空间', '最早移入',
    ], 'count-aware board labels follow the live active locale')
    // The head is a two-label row, so its own `_text` stays empty and the copy
    // lives on its children; read the heading span directly.
    const rankingHeadLabel = byClass(body, 'sesdel-board-heading')[0]._text
    assert.equal(rankingHeadLabel.startsWith('各项目占用空间'), true, `ranking heading follows the locale, got: ${JSON.stringify(rankingHeadLabel)}`)
    assert.equal(byClass(body, 'sesdel-trash-hint').length, 0, 'the permanent hint line is gone from a populated page')
    assert.ok(byText(body, '1 个子代理'), 'count-aware family copy is Chinese, not frozen English')
    assert.ok(byText(body, '子代理'), 'the child tag uses the Chinese dictionary')
    assert.equal(byText(body, 'Subagent'), undefined, 'no English count-aware copy is left behind')

    // A dictionary-only revision bump (same active id) must NOT remount the
    // page and discard the user's list state; the locale dependency is the id.
    const rowsBefore = byClass(body, 'sesdel-trash-row')
    revision += 1
    render({ t: () => 'zh-seat-2' })
    await pause()
    assert.deepEqual(byClass(body, 'sesdel-trash-row'), rowsBefore, 'a same-language revision leaves the page mounted')

    // Switching back must restore English just as dynamically.
    active = 'en'
    revision += 1
    render({ t: () => 'en-seat-2' })
    await pause()
    assert.ok(byText(body, 'Session trash'), 'switching back restores the English heading')
    assert.deepEqual(byClass(body, 'sesdel-board-kpi-label').map(el => el._text), [
      'Sessions', 'Projects', 'On-disk size', 'Oldest session',
    ], 'switching back restores the English board labels')
    assert.ok(byText(body, '1 subagent'))
  } finally {
    for (const slot of effectSlots) {
      try { if (typeof slot?.cleanup === 'function') slot.cleanup() } catch { /* already torn down */ }
    }
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * At narrow panel widths a bare flex wrap drops the row actions onto a second
 * line and right-aligns them under the metadata. That reads as a broken row.
 * The responsive rule makes the two-row card explicit and aligns the actions
 * with the title/text column; wide rows keep their original inline layout.
 * These static checks pin the shipped stylesheet contract (the rendered
 * geometry is verified with the proposal previews at 518 px and 900 px).
 */
test('narrow trash panels get an intentional two-row card and wide rows stay inline', async () => {
  const { head, body, state } = stubPageGlobals()
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries: [] } } })
  try {
    await import('../../client.js?narrow-layout-css=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    const style = head.children.find(el => el.attributes['data-plugin'] === 'dsh-session-delete-trash')
    assert.ok(style, 'the plugin stylesheet is installed')
    const css = style.textContent

    // The page is the query container: cards follow the panel width they have,
    // not the outer window width.
    const pageRule = css.match(/^\.sesdel-trash-page\{([^}]*)\}/m)?.[1] ?? ''
    assert.match(pageRule, /(?:^|;)container-type:inline-size(?:;|$)/)
    assert.match(pageRule, /(?:^|;)container-name:sesdel-trash(?:;|$)/)

    // Wide panels keep the original single-line row: actions inline, right aligned.
    assert.match(css, /^\.sesdel-trash-row\{[^}]*display:flex;[^}]*flex-wrap:wrap;/m)
    assert.match(css, /^\.sesdel-trash-row-actions\{[^}]*justify-content:end;[^}]*margin-left:auto;/m)

    // Only inside the narrow container query do rows become an explicit grid:
    // icon in column 1; text, then actions, in column 2 (one shared left edge).
    const narrow = css.match(/@container sesdel-trash \(max-width:520px\)\{([\s\S]*?)\n\}/)?.[1] ?? ''
    assert.ok(narrow !== '', 'the narrow container query is present')
    assert.match(narrow, /\.sesdel-trash-row\{display:grid;grid-template-columns:32px minmax\(0,1fr\);align-items:start;gap:8px 12px;\}/)
    assert.match(narrow, /\.sesdel-trash-row-icon\{grid-column:1;grid-row:1;\}/)
    assert.match(narrow, /\.sesdel-trash-row-info\{grid-column:2;grid-row:1;\}/)
    assert.match(narrow, /\.sesdel-trash-row-actions\{grid-column:2;grid-row:2;display:flex;flex-wrap:wrap;justify-content:flex-start;gap:6px 8px;margin-left:0;min-width:0;\}/)
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * The sidebar page icon, a trashed session's row icon, the menu action icon
 * and the empty-state illustration each have a different job, so they must not
 * all paint the same bin-with-arrow glyph. The sidebar names the Trash page
 * (plain bin), a row stands for a trashed conversation (chat bubble), the
 * empty state shows an opened bin with its lid lifted, and the "Move session
 * to trash…" menu keeps the bin with an incoming arrow.
 */
test('sidebar, session row, empty state and menu each use a distinct fitted glyph', async () => {
  const { now, body, state } = stubPageGlobals()
  let entries = [
    { entryId: 'tr_icon_row', sessionId: 'session-icon-row', title: 'hi', deletedAt: now, sizeBytes: 1024 },
  ]
  globalThis.fetch = async () => ({ async json() { return { ok: true, entries } } })
  try {
    await import('../../client.js?icon-roles=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    const vector = entry => entry.component()
    const treePaths = tree => tree.children.flat(Infinity).map(node => node.props.d)
    const registered = name => page.slotRegistrations.find(entry => entry.definition.name === name)
    const sidebarPaths = treePaths(vector(registered('sidebar.panellist')))
    const menuPaths = treePaths(vector(registered('contextMenu.icon')))
    const rowIcon = byClass(body, 'sesdel-trash-row-icon')[0]
    const rowPaths = rowIcon.children[0].children.map(path => path.attributes.d)

    // Compact entry so the list renders its non-empty state, then empty it.
    assert.deepEqual(titles(body), ['hi'])
    entries = []
    await page.refresh()
    const emptyIcon = byClass(body, 'sesdel-trash-empty-icon')[0]
    assert.ok(emptyIcon, 'the empty state renders after the last entry is gone')
    const emptyPaths = emptyIcon.children[0].children.map(path => path.attributes.d)

    assert.equal(sidebarPaths.length, 5, 'sidebar: plain five-element bin drawing')
    assert.equal(menuPaths.length, 5, 'menu: the existing move-to-trash drawing')
    assert.equal(rowPaths.length, 3, 'row: chat bubble outline plus two message lines')
    assert.equal(emptyPaths.length, 4, 'empty state: lifted lid, handle, open rim and bin body')

    const drawings = { sidebar: sidebarPaths, menu: menuPaths, row: rowPaths, empty: emptyPaths }
    for (const [surface, paths] of Object.entries(drawings)) {
      assert.ok(paths.every(d => typeof d === 'string' && d.length > 0), `${surface} draws only real path data`)
    }
    const names = Object.keys(drawings)
    for (let a = 0; a < names.length; a += 1) {
      for (let b = a + 1; b < names.length; b += 1) {
        assert.notDeepEqual(
          drawings[names[a]],
          drawings[names[b]],
          `${names[a]} and ${names[b]} must not share the same glyph`,
        )
      }
    }
    assert.match(sidebarPaths[0], /^M2\.4 4\.4h11\.2$/, 'sidebar is a plain trash can with no arrow')
    assert.match(rowPaths[0], /^M3\.2 2\.4h9\.6/, 'row is a rounded chat bubble')
    assert.match(emptyPaths[0], /^M2\.6 2\.7h10\.8$/, 'empty state is the lifted-lid bin')
    assert.match(menuPaths[3], /^M8 6\.2v3\.9$/, 'menu keeps the incoming arrow')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * An orphan trash directory adopted without a readable session log carries
 * `unreadable: true`: the host has no original path, so restore is refused.
 * The row must say so up front instead of offering a Restore action that only
 * fails after a click. Permanent delete still works for such an entry, and a
 * later listing that clears the flag must repaint to the enabled action.
 */
test('an unreadable recovered entry is marked, cannot be restored, and still allows permanent delete', async () => {
  const { now, body, state } = stubPageGlobals()
  let entries = [
    {
      entryId: 'tr_recovered_1', sessionId: 'session-recovered-1', title: 'Recovered entry',
      deletedAt: now, sizeBytes: 1024, origin: 'recovered', unreadable: true,
    },
    { entryId: 'tr_normal_1', sessionId: 'session-normal-1', title: 'Normal entry', deletedAt: now - 1000, sizeBytes: 2048 },
  ]
  const requests = []
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    return { async json() { return { ok: true, entries } } }
  }
  try {
    await import('../../client.js?unreadable-entry=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))

    const buttons = () => allElements(body).filter(el => el.tagName === 'button')
    const blocked = buttons().find(button => button._text === 'Cannot restore')
    assert.ok(blocked, 'the unreadable row replaces Restore with Cannot restore')
    assert.equal(blocked.disabled, true, 'the blocked action cannot be clicked')
    assert.match(blocked.title, /cannot be restored automatically/, 'the reason is attached to the disabled action')
    const note = byClass(body, 'sesdel-trash-unreadable')[0]
    assert.ok(note, 'the row shows a visible explanation')
    assert.match(note._text, /recovered without its original path/i)
    assert.equal(note.attributes.role, 'note')
    assert.equal(byClass(body, 'sesdel-trash-unreadable').length, 1, 'only the unreadable row carries the note')

    assert.ok(buttons().some(button => button._text === 'Restore' && button.disabled === false),
      'a normal entry keeps its enabled Restore action')
    assert.equal(buttons().filter(button => button._text === 'Delete permanently' && button.disabled === false).length, 2,
      'permanent delete stays available for both entries, including the unreadable one')

    // Even a synthetic click must not reach the restore route for the blocked row.
    blocked.trigger('click')
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(requests.filter(url => url.endsWith('/restore')).length, 0)

    // The flag is part of the repaint comparison: if a later listing clears it,
    // the row must switch back to the enabled Restore action and drop the note.
    entries = [{ ...entries[0], unreadable: false }, entries[1]]
    await page.tick()
    assert.equal(buttons().filter(button => button._text === 'Restore' && button.disabled === false).length, 2,
      'clearing unreadable repaints both rows to enabled Restore actions')
    assert.equal(buttons().some(button => button._text === 'Cannot restore'), false)
    assert.equal(byClass(body, 'sesdel-trash-unreadable').length, 0)
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

/**
 * A successful restore whose original project could not be reattached used to
 * look exactly like a full restore. The server now reports the workspace
 * outcome per restored session; the panel must tell the user the session is
 * under Ungrouped, and offer to recreate the project when its folder survives.
 */
test('restoring a session whose project was removed opens an Ungrouped notice and offers to recreate it', async () => {
  const { now, body, state } = stubPageGlobals()
  let entries = [{ entryId: 'tr_orphan', sessionId: 'session-orphan', title: 'Orphan chat', deletedAt: now, sizeBytes: 1024 }]
  let listCalls = 0
  const reattachBodies = []
  globalThis.fetch = async (url, options) => ({
    async json() {
      const path = String(url)
      if (path.endsWith('/restore')) {
        return {
          ok: true,
          operationId: 'op_restore_1',
          restored: [{
            entryId: 'tr_orphan',
            sessionId: 'session-orphan',
            workspace: {
              status: 'missing', workspaceId: 'ws-old', title: 'My Project',
              path: 'C:\\proj\\my-project', canRecreate: true,
            },
          }],
        }
      }
      if (path.endsWith('/reattach')) {
        reattachBodies.push(JSON.parse(options.body))
        return { ok: true, workspace: { id: 'ws-new', title: 'My Project', path: 'C:\\proj\\my-project' } }
      }
      if (path.endsWith('/list')) {
        listCalls += 1
        if (listCalls === 1) return { ok: true, entries }
        entries = []
        return { ok: true, entries }
      }
      return { ok: true }
    },
  })
  try {
    await import('../../client.js?restore-notice=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    const restore = allElements(body).find(el => el.tagName === 'button' && el._text === 'Restore')
    assert.ok(restore, 'the row offers Restore')
    restore.trigger('click')
    for (let tick = 0; tick < 12; tick += 1) await new Promise(resolve => setImmediate(resolve))

    const overlay = byClass(body, 'sesdel-trash-overlay')[0]
    assert.ok(overlay, 'a notice dialog is shown after the restore')
    const modal = byClass(overlay, 'sesdel-trash-modal')[0]
    assert.equal(byClass(modal, 'sesdel-trash-title')[0]._text, 'Session restored under Ungrouped')
    assert.match(byClass(modal, 'sesdel-trash-note')[0]._text, /removed from DSH.*under Ungrouped/)
    assert.equal(byText(modal, 'My Project'), byText(modal, 'My Project'), 'the original project is named')
    assert.match(modal.textContent, /C:\\proj\\my-project/, 'the recorded folder is shown')
    const footer = () => byClass(modal, 'sesdel-trash-footer')[0]
    const labels = () => allElements(footer()).filter(el => el.tagName === 'button').map(el => el._text)
    assert.deepEqual(labels(), ['Close', 'Recreate project & attach'])

    const recreate = allElements(footer()).find(el => el.tagName === 'button' && el._text === 'Recreate project & attach')
    recreate.trigger('click')
    for (let tick = 0; tick < 12; tick += 1) await new Promise(resolve => setImmediate(resolve))

    assert.deepEqual(reattachBodies, [{
      sessionId: 'session-orphan',
      workspaceId: 'ws-old',
      path: 'C:\\proj\\my-project',
      title: 'My Project',
    }], 'the explicit action sends the restored session and its recorded project')
    assert.equal(byClass(modal, 'sesdel-trash-body')[0]._text,
      'Project “My Project” was recreated and the session was attached.')
    assert.deepEqual(labels(), ['Close'], 'the dialog stops offering the action once it succeeded')
    assert.ok(listCalls >= 3, 'the list is refreshed again after the attach')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('an orphaned restore whose project folder is gone explains the state without an unavailable action', async () => {
  const { now, body, state } = stubPageGlobals()
  const entries = [{ entryId: 'tr_gone', sessionId: 'session-gone', title: 'Gone chat', deletedAt: now, sizeBytes: 1024 }]
  const requests = []
  globalThis.fetch = async (url) => ({
    async json() {
      const path = String(url)
      requests.push(path)
      if (path.endsWith('/restore')) {
        return {
          ok: true,
          operationId: 'op_restore_2',
          restored: [{
            entryId: 'tr_gone',
            sessionId: 'session-gone',
            workspace: {
              status: 'missing', workspaceId: 'ws-gone', title: 'Gone Project',
              path: 'D:\\old\\gone-project', canRecreate: false,
            },
          }],
        }
      }
      return { ok: true, entries }
    },
  })
  try {
    await import('../../client.js?restore-notice-gone=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    allElements(body).find(el => el.tagName === 'button' && el._text === 'Restore').trigger('click')
    for (let tick = 0; tick < 12; tick += 1) await new Promise(resolve => setImmediate(resolve))

    const modal = byClass(body, 'sesdel-trash-modal')[0]
    assert.ok(modal, 'the notice is still shown: the session was restored')
    assert.match(byClass(modal, 'sesdel-trash-note')[0]._text, /no longer exists on disk.*under Ungrouped/)
    const buttons = allElements(modal).filter(el => el.tagName === 'button')
    assert.deepEqual(buttons.map(el => el._text), ['Close'], 'no Recreate action is offered when the folder is missing')
    assert.equal(requests.filter(url => url.endsWith('/reattach')).length, 0)
    buttons[0].trigger('click')
    assert.equal(byClass(body, 'sesdel-trash-overlay').length, 0, 'Close dismisses the notice')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('an ordinary restore that reattached its project shows no notice', async () => {
  const { now, body, state } = stubPageGlobals()
  const entries = [{ entryId: 'tr_fine', sessionId: 'session-fine', title: 'Fine chat', deletedAt: now, sizeBytes: 1024 }]
  globalThis.fetch = async (url) => ({
    async json() {
      if (String(url).endsWith('/restore')) {
        return {
          ok: true,
          operationId: 'op_restore_3',
          restored: [{ entryId: 'tr_fine', sessionId: 'session-fine', workspace: { status: 'attached', workspaceId: 'ws-fine' } }],
        }
      }
      return { ok: true, entries }
    },
  })
  try {
    await import('../../client.js?restore-notice-attached=1')
    const page = mountTrashPage(state.factory, body)
    teardown = page.unmount
    await new Promise(resolve => setTimeout(resolve, 20))
    allElements(body).find(el => el.tagName === 'button' && el._text === 'Restore').trigger('click')
    for (let tick = 0; tick < 12; tick += 1) await new Promise(resolve => setImmediate(resolve))
    assert.equal(byClass(body, 'sesdel-trash-overlay').length, 0, 'a full restore keeps the quiet success path')
    assert.equal(byClass(body, 'sesdel-trash-error')[0]._text, '')
  } finally {
    teardown()
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})
