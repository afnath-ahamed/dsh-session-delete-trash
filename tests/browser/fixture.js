// Supply just the host slots and mounting hooks used by the production bundle.
window.__ModuleLoader__ = {
  load({ factory }) {
    let menu, panel, mount
    const react = {
      createElement(type, props) { return { type, props } },
      useRef() { return { current: null } },
      useEffect(effect) { mount = effect },
    }
    const cleanup = []
    window.fixture = {
      menu: target => menu.resolve(target).map(item => item.label),
      dispose: () => cleanup.reverse().forEach(fn => fn()),
    }
    factory(() => react).apply({
      locale: { getLocale: () => document.documentElement.lang || 'en' },
      effect(setup) {
        const dispose = setup()
        if (typeof dispose === 'function') cleanup.push(dispose)
      },
      contextMenus: { register(def) { menu = def } },
      slots: {
        inject(name, entries) { Array.from(entries()) },
        register(def, component) { if (def.name === 'main') panel = component },
      },
    })
    document.querySelector('#move').onclick = () => {
      const target = { sessionId: 'sample-one', displayTitle: window.fixture.title || 'Project notes' }
      menu.resolve(target)[0].run()
    }
    document.querySelector('#list').onclick = () => {
      const tree = panel()
      tree.props.ref.current = document.querySelector('main')
      mount()
    }
  },
}
