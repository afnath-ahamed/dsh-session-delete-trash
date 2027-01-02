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
function buttons(root) {
  return allElements(root).filter(el => el.tagName === 'button')
}
function click(button) {
  assert.equal(typeof button.listeners.click?.[0], 'function', `button "${button.textContent}" must be clickable`)
  button.listeners.click[0]({ target: button })
}

test('workspace menu action confirms before permanently deleting all workspace sessions', async () => {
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
  const menuRegistrations = []
  const requests = []
  let response = { ok: true, deleted: 2, remaining: 0, failed: [] }
  const deleteRequests = () => requests.filter(r => r.url.endsWith('/delete-workspace-sessions'))
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    requests.push({ url, method: init.method, body })
    if (String(url).endsWith('/workspace-counts')) {
      return { async json() { return { ok: true, counts: { 'ws-alpha': 2 } } } }
    }
    return { async json() { return response } }
  }
  try {
    await import('../../client.js')
    const client = factory(name => {
      if (name === 'react') return { createElement: () => null }
      throw new Error(`unexpected require ${name}`)
    })
    client.apply({
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      slots: { inject() {}, register() { return () => {} } },
      get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
      effect(fn) { return fn() },
    })

    const workspaceMenu = menuRegistrations.find(entry => entry.target === 'workspace')
    const item = workspaceMenu.resolve({
      workspaceId: 'ws-alpha', path: 'C:\\work\\alpha', displayTitle: 'Project Alpha',
    })[0]

    item.run()
    assert.equal(deleteRequests().length, 0, 'opening the menu action must not delete anything')
    assert.equal(byClass(body, 'sesdel-trash-title')[0].textContent, 'Delete all sessions')
    assert.match(byClass(body, 'sesdel-trash-body')[0].textContent, /Permanently delete every session in “Project Alpha”\?/)
    assert.match(byClass(body, 'sesdel-trash-body')[0].textContent, /workspace, its settings, and your project files will be kept/)
    const confirm = buttons(body).find(button => button.textContent === 'Delete all sessions')
    assert.ok(confirm, 'the confirmation must offer an explicit Delete all sessions action')
    assert.ok(buttons(body).some(button => button.textContent === 'Cancel'))

    click(confirm)
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(deleteRequests().length, 1)
    assert.equal(deleteRequests()[0].url, '/api/dsh-session-delete-trash/delete-workspace-sessions')
    assert.equal(deleteRequests()[0].method, 'POST')
    assert.deepEqual(deleteRequests()[0].body, { workspaceId: 'ws-alpha' })
    assert.equal(byClass(body, 'sesdel-trash-body')[0].textContent, 'Permanently deleted 2 sessions.')
    assert.equal(byClass(body, 'sesdel-trash-error')[0].textContent, '')
    const close = buttons(body).find(button => button.textContent === 'Close')
    assert.ok(close)
    click(close)

    response = {
      ok: true,
      deleted: 1,
      remaining: 2,
      failed: [{ sessionId: 'session-left', code: 'internal', message: 'locked' }],
    }
    item.run()
    click(buttons(body).find(button => button.textContent === 'Delete all sessions'))
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(deleteRequests().length, 2)
    assert.equal(byClass(body, 'sesdel-trash-body')[0].textContent, 'Permanently deleted 1 session.')
    assert.equal(
      byClass(body, 'sesdel-trash-error')[0].textContent,
      'Some sessions could not be deleted. 2 sessions remain in the workspace; try again. (locked)',
    )
    click(buttons(body).find(button => button.textContent === 'Close'))

    item.run()
    assert.equal(deleteRequests().length, 2)
    click(buttons(body).find(button => button.textContent === 'Cancel'))
    assert.equal(deleteRequests().length, 2, 'Cancel must close the dialog without deleting')
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('workspace menu disables Delete all sessions when the workspace is empty', async () => {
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
  const menuRegistrations = []
  let deleteCalls = 0
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/workspace-counts')) {
      return { async json() { return { ok: true, counts: { 'ws-cached-empty': 0, 'ws-cached-full': 3 } } } }
    }
    deleteCalls += 1
    return { async json() { return { ok: true } } }
  }
  const registry = {
    get: id => {
      if (id === 'ws-reg-empty') return { sessionIds: [] }
      if (id === 'ws-reg-full') return { sessionIds: ['s1'] }
      return undefined
    },
  }
  try {
    await import('../../client.js?t=empty')
    const client = factory(name => {
      if (name === 'react') return { createElement: () => null }
      throw new Error(`unexpected require ${name}`)
    })
    client.apply({
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      slots: { inject() {}, register() { return () => {} } },
      get(name) {
        if (name === 'locale') return { getLocale: () => 'en' }
        if (name === 'workspaceRegistry') return registry
        return undefined
      },
      effect(fn) { return fn() },
    })

    const workspaceMenu = menuRegistrations.find(entry => entry.target === 'workspace')
    const emptyTargets = [
      { workspaceId: 'ws-count-0', sessionCount: 0 },
      { workspaceId: 'ws-ids-0', sessionIds: [] },
      { workspaceId: 'ws-sessions-0', sessions: [] },
      { workspaceId: 'ws-flag-empty', isEmpty: true },
      { workspaceId: 'ws-reg-empty', path: 'C:\\work\\empty', displayTitle: 'Empty' },
    ]
    for (const target of emptyTargets) {
      const item = workspaceMenu.resolve(target)[0]
      assert.equal(item.disabled, true, `expected disabled for ${target.workspaceId}`)
      item.run()
      assert.equal(body.children.length, 0, 'disabled item must not open a dialog')
      assert.equal(deleteCalls, 0, 'disabled item must not call the host')
    }
    assert.equal(workspaceMenu.resolve({ workspaceId: 'ws-nonempty', sessionCount: 2 })[0].disabled, false)
    assert.equal(workspaceMenu.resolve({ workspaceId: 'ws-reg-full' })[0].disabled, false)
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(workspaceMenu.resolve({ workspaceId: 'ws-cached-empty', path: 'C:\\work\\empty', displayTitle: 'Cached Empty' })[0].disabled, true)
    assert.equal(workspaceMenu.resolve({ workspaceId: 'ws-cached-full', path: 'C:\\work\\full', displayTitle: 'Cached Full' })[0].disabled, false)
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('wake events respect the 2000ms offline workspace-counts cooldown', async () => {
  const head = new MiniElement('head')
  const body = new MiniElement('body')
  const winListeners = {}
  globalThis.document = {
    head, body, visibilityState: 'visible',
    createElement: tag => new MiniElement(tag),
    createElementNS: (_ns, tag) => new MiniElement(tag),
    addEventListener() {}, removeEventListener() {},
  }
  let factory = null
  globalThis.window = {
    __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } },
    addEventListener(type, fn) { (winListeners[type] ??= []).push(fn) },
    removeEventListener() {},
  }
  let countCalls = 0
  globalThis.fetch = async () => { countCalls += 1; throw new Error('offline') }
  try {
    await import('../../client.js?t=cooldown')
    const client = factory(name => {
      if (name === 'react') return { createElement: () => null }
      throw new Error(`unexpected require ${name}`)
    })
    client.apply({
      contextMenus: { register() { return () => {} } },
      slots: { inject() {}, register() { return () => {} } },
      get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
      effect(fn) { return fn() },
    })
    await new Promise(resolve => setTimeout(resolve, 15))
    assert.equal(countCalls, 1)
    for (const fn of winListeners.focus ?? []) { fn(); fn() }
    await new Promise(resolve => setTimeout(resolve, 15))
    assert.equal(countCalls, 1, 'focus wake events inside TTL must not re-fetch while offline')
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})

test('prefers-reduced-motion rule appears after spinner and skeleton animations', async () => {
  const { readFile } = await import('node:fs/promises')
  const css = await readFile(new URL('../../src/client/styles.css', import.meta.url), 'utf8')
  const spinnerAt = css.indexOf('.sesdel-trash-spinner{')
  const skelAt = css.indexOf('.sesdel-trash-skel-row{')
  const reducedAt = css.lastIndexOf('@media (prefers-reduced-motion:reduce)')
  assert.ok(spinnerAt >= 0 && skelAt >= 0 && reducedAt > spinnerAt && reducedAt > skelAt)
})
