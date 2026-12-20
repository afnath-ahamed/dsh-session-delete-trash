import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * Loads the browser bundle in a minimal DOM-less harness to verify that the
 * keyed contextMenu.icon slots and the menu contributions are registered and
 * that the glyph components build an <svg> of <path> nodes.
 */
test('client registers both keyed icon slots and menu entries carry their icon key', async () => {
  const menuRegistrations = []
  const slotRegistrations = []
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  globalThis.document = {
    body: {},
    head: { appendChild() {} },
    createElement() {
      return { setAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, textContent: '' }
    },
    addEventListener() {},
    removeEventListener() {},
  }
  try {
    await import('../../src/client.js')
    assert.equal(typeof factory, 'function')
    const fakeCreateElement = (type, props, ...children) => ({ type, props, children })
    const fakeRequire = name => {
      if (name === 'react') return { createElement: fakeCreateElement }
      throw new Error(`unexpected require ${name}`)
    }
    const client = factory(fakeRequire)
    assert.deepEqual(client.inject, ['contextMenus', 'slots'])

    const ctx = {
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      slots: {
        inject(name, generator) {
          assert.equal(name, 'contextMenu.icon')
          for (const yielded of generator()) assert.equal(typeof yielded, 'function')
        },
        register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
      },
      get(name) { return name === 'slots' ? ctx.slots : undefined },
      effect(fn) { return fn() },
    }
    client.apply(ctx)

    assert.equal(slotRegistrations.length, 2)
    assert.deepEqual(slotRegistrations.map(entry => entry.definition), [
      { name: 'contextMenu.icon', key: 'dsh-session-delete-trash.delete' },
      { name: 'contextMenu.icon', key: 'dsh-session-delete-trash.trash-panel' },
    ])
    for (const { component } of slotRegistrations) {
      const tree = component()
      assert.equal(tree.type, 'svg')
      assert.equal(tree.props.width, 16)
      assert.equal(tree.props['aria-hidden'], 'true')
      const paths = tree.children.flat(Infinity)
      assert.equal(paths.length, 5)
      for (const path of paths) {
        assert.equal(path.type, 'path')
        assert.equal(path.props.fill, 'none')
        assert.equal(path.props.stroke, 'currentColor')
        assert.equal(path.props.strokeWidth, 1.3)
      }
    }

    const sessionMenu = menuRegistrations.find(registration => registration.target === 'session')
    const workspaceMenu = menuRegistrations.find(registration => registration.target === 'workspace')
    const sessionItems = sessionMenu.resolve({ sessionId: 'session-1', displayTitle: 'Chat' })
    assert.equal(sessionItems[0].icon.key, 'dsh-session-delete-trash.delete')
    assert.equal(sessionItems[0].danger, true)
    const workspaceItems = workspaceMenu.resolve({ workspaceId: 'ws-1' })
    assert.equal(workspaceItems[0].icon.key, 'dsh-session-delete-trash.trash-panel')
    assert.equal(workspaceItems[0].danger, true)
  } finally {
    delete globalThis.window
    delete globalThis.document
  }
})
test('an unavailable slots service never prevents the menu contributions', async () => {
  let factory = null
  globalThis.window = { __ModuleLoader__: { load(descriptor) { factory = descriptor.factory } } }
  globalThis.document = {
    body: {},
    head: { appendChild() {} },
    createElement() { return { setAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, textContent: '' } },
    addEventListener() {}, removeEventListener() {},
  }
  try {
    await import(`../../src/client.js?fallback=${Date.now()}`)
    const client = factory(() => ({ createElement() {} }))
    const menuRegistrations = []
    const ctx = {
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      get() { throw new Error('slots not available in this test') },
      effect(fn) { return fn() },
    }
    Object.defineProperty(ctx, 'slots', { get() { throw new Error('service not injected') } })
    client.apply(ctx)
    assert.equal(menuRegistrations.length, 2)
    const sessionItems = menuRegistrations.find(r => r.target === 'session').resolve({ sessionId: 's', displayTitle: 'T' })
    assert.equal(sessionItems[0].icon.key, 'dsh-session-delete-trash.delete')
  } finally {
    delete globalThis.window
    delete globalThis.document
  }
})
