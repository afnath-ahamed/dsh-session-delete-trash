import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * Loads the browser bundle in a minimal DOM-less harness to verify that the
 * keyed contextMenu.icon slot, the menu contribution, and the trash page's
 * sidebar-row + main-panel slot pair are registered, and that every glyph
 * component builds an <svg> of <path> nodes.
 */
test('client registers the icon slot, the menu entry, and the trash page slots', async () => {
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
    await import('../../client.js')
    assert.equal(typeof factory, 'function')
    const fakeCreateElement = (type, props, ...children) => ({ type, props, children })
    const fakeRequire = name => {
      if (name === 'react') return { createElement: fakeCreateElement, useEffect() {}, useRef() {} }
      throw new Error(`unexpected require ${name}`)
    }
    const client = factory(fakeRequire)
    assert.deepEqual(client.inject, ['contextMenus', 'slots'])

    const slotNames = []
    const ctx = {
      contextMenus: { register(definition) { menuRegistrations.push(definition); return () => {} } },
      slots: {
        inject(name, generator) {
          slotNames.push(name)
          for (const yielded of generator()) assert.equal(typeof yielded, 'function')
        },
        register(definition, component) { slotRegistrations.push({ definition, component }); return () => {} },
      },
      get(name) { return name === 'slots' ? ctx.slots : undefined },
      effect(fn) { return fn() },
    }
    client.apply(ctx)

    assert.deepEqual(slotNames, ['contextMenu.icon', 'main', 'sidebar.panellist'])

    assert.equal(slotRegistrations.length, 4)
    const byName = name => slotRegistrations.filter(entry => entry.definition.name === name)
    assert.deepEqual(byName('contextMenu.icon').map(entry => entry.definition), [
      { name: 'contextMenu.icon', key: 'dsh-session-delete-trash.delete' },
      { name: 'contextMenu.icon', key: 'dsh-session-delete-trash.deleteAllSessions' },
    ])

    // The sidebar row and the main panel are two entries sharing one id, so a
    // row click selects the page the same way every built-in panel does.
    const mainEntry = byName('main')[0]
    const rowEntry = byName('sidebar.panellist')[0]
    assert.equal(mainEntry.definition.key, 'sessions-trash')
    assert.equal(rowEntry.definition.id, 'sessions-trash')
    assert.equal(rowEntry.definition.order, 20)
    assert.equal(typeof rowEntry.definition.label, 'function')
    assert.equal(typeof rowEntry.definition.label(), 'string')

    // Both glyphs draw five paths on a 16px grid; they only differ in where the
    // stroke props sit (per-path for the icon slot, on the <svg> for the
    // sidebar row, matching each seat's own convention). The drawings are now
    // different: the menu keeps bin + arrow, the sidebar uses a plain bin.
    const glyphPaths = tree => tree.children.flat(Infinity)

    const icons = byName('contextMenu.icon')
    const slotGlyph = icons[0].component()
    assert.equal(slotGlyph.type, 'svg')
    assert.equal(slotGlyph.props.width, 16)
    assert.equal(slotGlyph.props['aria-hidden'], 'true')
    const slotPaths = glyphPaths(slotGlyph)
    assert.equal(slotPaths.length, 5)
    for (const path of slotPaths) {
      assert.equal(path.type, 'path')
      assert.equal(path.props.fill, 'none')
      assert.equal(path.props.stroke, 'currentColor')
      assert.equal(path.props.strokeWidth, 1.3)
    }
    const deleteAllGlyph = icons[1].component()
    assert.equal(deleteAllGlyph.type, 'svg')
    assert.equal(deleteAllGlyph.props.width, 16)
    assert.equal(deleteAllGlyph.props['aria-hidden'], 'true')
    const deleteAllPaths = glyphPaths(deleteAllGlyph)
    assert.equal(deleteAllPaths.length, 5)
    for (const path of deleteAllPaths) {
      assert.equal(path.type, 'path')
      assert.equal(path.props.fill, 'none')
      assert.equal(path.props.stroke, 'currentColor')
      assert.equal(path.props.strokeWidth, 1.3)
    }

    const rowGlyph = rowEntry.component()
    assert.equal(rowGlyph.type, 'svg')
    assert.equal(rowGlyph.props.width, 16)
    assert.equal(rowGlyph.props['aria-hidden'], 'true')
    assert.equal(rowGlyph.props.fill, 'none')
    assert.equal(rowGlyph.props.stroke, 'currentColor')
    assert.equal(rowGlyph.props.strokeWidth, 1.3)
    const rowPaths = glyphPaths(rowGlyph)
    assert.equal(rowPaths.length, 5)
    for (const path of rowPaths) assert.equal(path.type, 'path')
    assert.notDeepEqual(
      rowPaths.map(path => path.props.d),
      slotPaths.map(path => path.props.d),
      'the sidebar page glyph must not reuse the move-to-trash action glyph',
    )
    assert.match(rowPaths[0].props.d, /^M2\.4 4\.4h11\.2$/,
      'the sidebar glyph is the plain bin, without an arrow')

    // The sidebar row is handed the host's size; the glyph has to follow it.
    const sized = rowEntry.component({ size: 20 })
    assert.equal(sized.props.width, 20)
    assert.equal(sized.props.height, 20)

    assert.equal(menuRegistrations.length, 2)
    const sessionMenu = menuRegistrations.find(registration => registration.target === 'session')
    const sessionItems = sessionMenu.resolve({ sessionId: 'session-1', displayTitle: 'Chat' })
    assert.equal(sessionItems[0].icon.key, 'dsh-session-delete-trash.delete')
    assert.equal(sessionItems[0].danger, true)
    const workspaceMenu = menuRegistrations.find(registration => registration.target === 'workspace')
    assert.equal(workspaceMenu.id, 'dsh-session-delete-trash.delete-all-sessions')
    assert.equal(workspaceMenu.order, 290)
    const workspaceItems = workspaceMenu.resolve({
      workspaceId: 'ws-1', path: 'C:\\proj\\app', displayTitle: 'Project Alpha',
    })
    assert.equal(workspaceItems.length, 1)
    assert.equal(workspaceItems[0].id, 'delete-all-sessions')
    assert.equal(workspaceItems[0].label, 'Delete all sessions')
    assert.equal(workspaceItems[0].icon.key, 'dsh-session-delete-trash.deleteAllSessions')
    assert.equal(workspaceItems[0].danger, true)
    assert.equal(workspaceItems[0].separatorBefore, true)
    assert.deepEqual(workspaceMenu.resolve({ workspaceId: '', displayTitle: 'No workspace' }), [])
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
    await import(`../../client.js?fallback=${Date.now()}`)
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
