// Supply just the host slots and mounting hooks used by the production bundle.
window.__ModuleLoader__ = {
  load({ factory }) {
    let panel, mount, pageRoot
    const menus = new Map()
    const react = {
      createElement(type, props) { return { type, props } },
      useRef() { return { current: null } },
      useEffect(effect) { mount = effect },
    }
    const cleanup = []
    window.fixture = {
      menu: (target, kind) => {
        const targetKind = kind === 'workspace' || kind === 'session'
          ? kind
          : (target !== null && typeof target === 'object' && typeof target.workspaceId === 'string' ? 'workspace' : 'session')
        const menu = menus.get(targetKind)
        return menu === undefined ? [] : menu.resolve(target).map(item => item.label)
      },
      dispose: () => cleanup.reverse().forEach(fn => fn()),
      // Hand the live page root to a test that needs to drive a re-read, so the
      // board can be checked against a poll without waiting out the interval.
      mount(selector) {
        const node = document.querySelector('#' + selector)
        if (node === null) return null
        this.attach(node)
        return pageRoot
      },
      attach(target) {
        const tree = panel()
        tree.props.ref.current = target
        mount()
        pageRoot = target.children[0]
      },
      pageRoot: () => pageRoot,
    }
    factory(() => react).apply({
      locale: { getLocale: () => document.documentElement.lang || 'en' },
      effect(setup) {
        const dispose = setup()
        if (typeof dispose === 'function') cleanup.push(dispose)
      },
      contextMenus: { register(def) { menus.set(def.target, def) } },
      slots: {
        inject(name, entries) { Array.from(entries()) },
        register(def, component) { if (def.name === 'main') panel = component },
      },
    })
    // A page that only mounts the panel has no menu buttons; wire whichever
    // controls exist instead of failing the whole bundle load.
    const moveButton = document.querySelector('#move')
    if (moveButton !== null) {
      moveButton.onclick = () => {
        const target = { sessionId: 'sample-one', displayTitle: window.fixture.title || 'Project notes' }
        menus.get('session').resolve(target)[0].run()
      }
    }
    const listButton = document.querySelector('#list')
    if (listButton !== null) listButton.onclick = () => window.fixture.attach(document.querySelector('main'))
  },
}
