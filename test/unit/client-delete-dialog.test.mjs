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
function classTexts(root, className) {
  return byClass(root, className).map(el => el._text)
}

test('move-to-trash confirmation shows labeled stats, count-aware copy, and a subagent warning callout', async () => {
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
  let estimate = { ok: true, sessionId: 'session-parent', targetCount: 2, descendants: ['session-child'], bytes: 667136, files: 2 }
  globalThis.fetch = async () => ({ async json() { return estimate } })
  try {
    await import('../../src/client.js')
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

    const sessionMenu = menuRegistrations.find(entry => entry.target === 'session')
    const item = sessionMenu.resolve({ sessionId: 'session-parent', displayTitle: 'is there nay plugin for' })[0]

    // --- family estimate ---
    item.run()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(classTexts(body, 'sesdel-trash-stat-label'), ['Total size', 'Sessions', 'Files'])
    assert.deepEqual(classTexts(body, 'sesdel-trash-stat-value'), ['651.5 KB', '2', '2'])
    assert.deepEqual(classTexts(body, 'sesdel-trash-session'), ['is there nay plugin for'])
    assert.deepEqual(classTexts(body, 'sesdel-trash-note'), [
      'These 2 sessions move to Trash together. You can restore them from Trash, or with Undo right after.',
    ])
    const callouts = byClass(body, 'sesdel-trash-callout')
    assert.equal(callouts.length, 1)
    assert.equal(callouts[0].attributes.role, 'note')
    assert.equal(byClass(callouts[0], 'sesdel-trash-callout-icon')[0]._text, '!')
    assert.equal(byClass(callouts[0], 'sesdel-trash-callout-icon')[0].attributes['aria-hidden'], 'true')
    assert.deepEqual(classTexts(callouts[0], 'sesdel-trash-callout-title'), ['Includes 1 subagent session'])
    assert.equal(byClass(callouts[0], 'sesdel-trash-callout-body')[0]._text,
      'Part of this session’s subagent family. Forks are not included and will stay in the sidebar.')
    assert.equal(byClass(body, 'sesdel-trash-meta').length, 0, 'old dot-separated metric line must be gone')

    const buttons = allElements(body).filter(el => el.tagName === 'button')
    assert.ok(buttons.some(button => button._text === 'Cancel'))
    const move = buttons.find(button => button._text === 'Move to trash')
    assert.ok(move, 'confirm button must be enabled once the estimate arrives')
    assert.equal(move.disabled, false)

    // --- single session: singular note, no family callout ---
    estimate = { ok: true, sessionId: 'session-one', targetCount: 1, descendants: [], bytes: 1024, files: 1 }
    item.run()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(classTexts(body, 'sesdel-trash-stat-value'), ['1.0 KB', '1', '1'])
    assert.deepEqual(classTexts(body, 'sesdel-trash-note'), [
      'This session moves to Trash and disappears from the sidebar. You can restore it from Trash, or with Undo right after.',
    ])
    assert.equal(byClass(body, 'sesdel-trash-callout').length, 0)

    // --- multiple subagents: plural title and count-aware note ---
    estimate = { ok: true, sessionId: 'session-many', targetCount: 3, descendants: ['session-k1', 'session-k2'], bytes: 3072, files: 3 }
    item.run()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.deepEqual(classTexts(body, 'sesdel-trash-callout-title'), ['Includes 2 subagent sessions'])
    assert.deepEqual(classTexts(body, 'sesdel-trash-note'), [
      'These 3 sessions move to Trash together. You can restore them from Trash, or with Undo right after.',
    ])
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.fetch
  }
})