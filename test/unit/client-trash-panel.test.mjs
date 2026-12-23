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

/**
 * The trash screen is a main-panel page: a `sidebar.panellist` row plus a
 * `main` seat sharing one id. This harness captures the slot registrations and
 * renders the `main` component the way the panel host does, returning a
 * `refresh()` handle with the same shape the tests used to get from the old
 * workspace-menu entry.
 */
function mountTrashPage(factory, body) {
  const menuRegistrations = []
  const slotRegistrations = []
  const effects = []
  // Minimal hook runtime: one component instance, effects flushed once.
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
    get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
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
  for (const effect of effects) effect()
  const pageRoot = mountNode.children[0]

  // The page exposes its re-read handle once its first fetch resolves, so read
  // it lazily rather than capturing a stale value at mount time.
  const refresh = () => pageRoot.refresh()
  return { menuRegistrations, slotRegistrations, ctx, tree, mountNode, pageRoot, refresh }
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
    await import('../../src/client.js')
    const page = mountTrashPage(factory, body)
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
    assert.ok(texts.includes('1 project · 4 sessions · 2.0 MB'), `summary text missing: ${texts.join(' | ')}`)
    assert.ok(texts.includes('Restore a session to bring it back to the sidebar. Deleting permanently cannot be undone.'))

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
      assert.equal(icon.children[0].children.length, 5)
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
    const emptyButton = buttons.find(button => button._text === 'Empty trash…')
    assert.equal(emptyButton.className, 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger')
    // A page is navigated away from via its sidebar row, so it carries no Close button.
    assert.equal(buttons.some(button => button._text === 'Close'), false, 'trash page must not render a Close button')
    const pageActions = byClass(body, 'sesdel-trash-pageactions')[0]
    assert.ok(pageActions, 'page header must own the action seat')
    assert.equal(allElements(pageActions).includes(emptyButton), true, 'Empty trash… lives in the page header')
    assert.equal(byClass(body, 'sesdel-trash-title')[0]._text, 'Session trash')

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
    ])
    assert.equal(byClass(body, 'sesdel-trash-toolbar').length, 0, 'empty trash shows no search/filter controls')
  } finally {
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
    await import('../../src/client.js?family-dedupe=1')
    mountTrashPage(factory, body)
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
    await import('../../src/client.js?family-grouping=1')
    mountTrashPage(factory, body)
    await new Promise(resolve => setTimeout(resolve, 20))

    assert.ok(byClass(body, 'sesdel-trash-summary')[0]._text.includes('2 groups · 5 sessions · 1.3 MB'))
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
    await import('../../src/client.js?project-sections=1')
    mountTrashPage(factory, body)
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

    assert.equal(byClass(body, 'sesdel-trash-summary')[0]._text, '3 projects · 5 groups · 6 sessions · 6.3 MB')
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
    await import('../../src/client.js?locale-contract=1')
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
    for (const effect of effects) effect()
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
    get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
    effect(fn) { return fn() },
  }
  try {
    await import('../../src/client.js?malformed-entries=1')
    factory(name => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require ${name}`)
    }).apply(ctx)
    const pageEntry = slotRegistrations.find(entry => entry.definition.name === 'main')
    const tree = pageEntry.component()
    tree.props.ref.current = new MiniElement('div')
    body.appendChild(tree.props.ref.current)
    for (const effect of effects) effect()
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
    await import('../../src/client.js?purge-completion=1')
    mountTrashPage(factory, body)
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
    button(overlay(), 'Close').trigger('click')
    assert.equal(overlay(), undefined, 'Close dismisses the completed dialog')

    // Empty trash: the second entry and the same confirmation flow must finish the same way.
    button(body, 'Empty trash…').trigger('click')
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
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})
