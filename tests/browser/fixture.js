// Supply just the host slots and mounting hooks used by the production bundle.
window.__ModuleLoader__ = {
  load({ factory }) {
    let menu, panel, mount
    const react = {
      createElement(type, props) { return { type, props } },
      useRef() { return { current: null } },
      useEffect(effect) { mount = effect },
    }
    factory(() => react).apply({
      effect: setup => setup(),
      contextMenus: { register(def) { menu = def } },
      slots: {
        inject(name, entries) { Array.from(entries()) },
        register(def, component) { if (def.name === 'main') panel = component },
      },
    })
    document.querySelector('#move').onclick = () => {
      const target = { sessionId: 'sample-one', displayTitle: 'Project notes' }
      menu.resolve(target)[0].run()
    }
    document.querySelector('#list').onclick = () => {
      const tree = panel()
      tree.props.ref.current = document.querySelector('main')
      mount()
    }
  },
}
