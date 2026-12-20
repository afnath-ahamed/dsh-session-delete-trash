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

test('trash panel renders header summary, row icon, short id, safe action hierarchy, and structured empty state', async () => {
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
  let payload = {
    ok: true,
    entries: [
      { entryId: 'tr_one_0001', sessionId: 'session-1234567890abcdef', title: 'Greeting', deletedAt: 1700000000000, sizeBytes: 1024 },
      { entryId: 'tr_two_0002', sessionId: 'session-abcdef1234567890', title: 'Greeting', deletedAt: 1699999999000, sizeBytes: 1024 },
    ],
  }
  globalThis.fetch = async () => ({ async json() { return payload } })
  try {
    await import('../../src/client.js')
    const client = factory(name => {
      if (name === 'react') return { createElement: () => null }
      throw new Error(`unexpected require ${name}`)
    })
    client.apply({
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      slots: { inject(_name, generator) { for (const _ of generator()) {} }, register() { return () => {} } },
      get(name) { return name === 'locale' ? { getLocale: () => 'en' } : undefined },
      effect(fn) { return fn() },
    })

    const workspace = menuRegistrations.find(entry => entry.target === 'workspace')
    workspace.resolve({ workspaceId: 'ws-1' })[0].run()
    await new Promise(resolve => setTimeout(resolve, 20))

    const elements = allElements(body)
    const overlay = elements.find(el => el.className === 'sesdel-trash-overlay')
    assert.ok(overlay, 'panel overlay must be mounted')
    const texts = elements.map(el => el._text).filter(Boolean)
    assert.ok(texts.includes('Session trash'))
    assert.ok(texts.includes('2 sessions · 2.0 KB'), `summary text missing: ${texts.join(' | ')}`)
    assert.ok(texts.includes('Restore a session to bring it back to the sidebar. Deleting permanently cannot be undone.'))

    const rows = elements.filter(el => el.className === 'sesdel-trash-row')
    assert.equal(rows.length, 2)
    for (const row of rows) {
      const inside = allElements(row)
      const icon = inside.find(el => el.className === 'sesdel-trash-row-icon')
      assert.ok(icon, 'each row needs an icon tile')
      assert.equal(icon.children[0].tagName, 'svg')
      assert.equal(icon.children[0].children.length, 5)
      const title = inside.find(el => el.className === 'sesdel-trash-row-title')
      assert.equal(title._text, 'Greeting')
      assert.ok(title.title.startsWith('session-'))
      const meta = inside.find(el => el.className === 'sesdel-trash-row-meta')._text
      assert.match(meta, /…[0-9a-f]{8}/)
    }
    const buttons = elements.filter(el => el.tagName === 'button')
    const restoreButtons = buttons.filter(button => button._text === 'Restore')
    assert.equal(restoreButtons.length, 2)
    for (const button of restoreButtons) {
      assert.equal(button.className, 'sesdel-trash-btn sesdel-trash-btn-primary')
    }
    const purgeButtons = buttons.filter(button => button._text === 'Delete permanently')
    assert.equal(purgeButtons.length, 2)
    for (const button of purgeButtons) {
      assert.equal(button.className, 'sesdel-trash-btn sesdel-trash-btn-quiet-danger')
    }
    const emptyButton = buttons.find(button => button._text === 'Empty trash…')
    assert.equal(emptyButton.className, 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger')
    const closeButton = buttons.find(button => button._text === 'Close')
    assert.equal(closeButton.className, 'sesdel-trash-btn')

    // Reopen with an empty trash: structured empty state.
    payload = { ok: true, entries: [] }
    workspace.resolve({ workspaceId: 'ws-1' })[0].run()
    await new Promise(resolve => setTimeout(resolve, 20))
    const empty = allElements(body).find(el => el.className === 'sesdel-trash-empty')
    assert.ok(empty, 'structured empty state must render')
    const emptyTexts = allElements(empty).map(el => el._text).filter(Boolean)
    assert.deepEqual(emptyTexts, [
      'Trash is empty',
      'Sessions you move to trash will appear here, ready to restore.',
    ])
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})
