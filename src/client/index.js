import { readService } from './services.js'
import { LOCALE_NS, createTranslator } from './locale.js'
import { createApi } from './api.js'
import { createDialogs } from './dialogs.js'
import { createDeleteDialog } from './delete-dialog.js'
import { createWorkspaceDeleteDialog } from './workspace-delete-dialog.js'
import { createTrashPanel } from './trash-panel.js'
import { ICONS, ICON_KEYS } from './icons.js'

import STYLE from './styles.css'
/**
 * dsh-session-delete-trash — browser half.
 *
 * Registers a session context-menu entry (move to trash), a sidebar row plus
 * its main-panel page (the trash screen), and renders plain-DOM dialogs. All
 * state lives on the Host; this file only calls the plugin's authenticated
 * fetch routes.
 *
 * Loaded by the DSH Web client as a `dsh.client` web bundle through
 * `window.__ModuleLoader__.load`; the id must equal the package name.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-delete-trash',
  factory(require) {
    function apply(ctx) {
      if (typeof document === 'undefined' || document.body === null) return
      const menus = readService(ctx, 'contextMenus')
      if (menus === undefined || menus === null) {
        console.error('[dsh-session-delete-trash] contextMenus service is unavailable; menu entries not registered')
        return
      }
      const { t, activeLocaleId } = createTranslator(ctx)
      const state = { currentClose: null, trashCache: null }
      const { callApi, callApiWithRetry, messageFor } = createApi({ t })
      const { openModal, openConfirm, openRestoredNotice } = createDialogs({ state, t, messageFor, callApiWithRetry })
      const { openDeleteFlow } = createDeleteDialog({ t, openModal, callApi, messageFor, callApiWithRetry, state })
      const { openWorkspaceDeleteFlow } = createWorkspaceDeleteDialog({ t, openConfirm, callApiWithRetry })
      const { createTrashPageHost, mountTrashPage } = createTrashPanel({ t, openConfirm, callApiWithRetry, messageFor, openRestoredNotice, callApi, state })
      const styleTag = document.createElement('style')
      styleTag.setAttribute('data-plugin', 'dsh-session-delete-trash')
      styleTag.textContent = STYLE
      document.head.appendChild(styleTag)
      const slots = readService(ctx, 'slots')
      const slotHost = slots !== undefined && slots !== null
        && typeof slots.inject === 'function' && typeof slots.register === 'function'
        ? slots
        : null
      let react = null
      try {
        react = require('react')
      } catch {
        react = null
      }
      const h = react !== null && typeof react.createElement === 'function' ? react.createElement : null
      const useEffect = react !== null && typeof react.useEffect === 'function' ? react.useEffect : null
      const useRef = react !== null && typeof react.useRef === 'function' ? react.useRef : null
      const canRender = h !== null && useEffect !== null && useRef !== null

      // Icons are purely decorative: a failure here must never prevent the menu
      // entries below from registering.
      try {
        if (slotHost !== null && h !== null) {
          const glyph = (paths) => function Glyph() {
            return h('svg', {
              viewBox: '0 0 16 16', width: 16, height: 16,
              'aria-hidden': 'true', style: { display: 'block' },
            }, paths.map((d, index) => h('path', {
              key: String(index), d, fill: 'none', stroke: 'currentColor',
              strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
            })))
          }
          slotHost.inject('contextMenu.icon', function* () {
            yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.moveToTrash }, glyph(ICONS.moveToTrash))
            yield slotHost.register({ name: 'contextMenu.icon', key: ICON_KEYS.deleteAllSessions }, glyph(ICONS.trashPanel))
          })
        }
      } catch (error) {
        console.error('[dsh-session-delete-trash] icon slot registration failed', error)
      }

      // The trash screen is a main panel, not a modal: one seat opens it from the
      // sidebar and one decorative glyph titles that sidebar row. Both are optional
      // extras — a Host without the sidebar slot keeps the session menu working.
      // One id for both entries: the sidebar row's id is what a click selects in
      // `main`, exactly the way the built-in panels pair their row and their page.
      const TRASH_PANEL = 'sessions-trash'
      try {
        if (slotHost !== null && canRender) {
          slotHost.inject('main', function* () {
            yield slotHost.register({
              name: 'main',
              key: TRASH_PANEL,
              locale: LOCALE_NS,
              inject: () => ({}),
            }, TrashPage)
          })
          slotHost.inject('sidebar.panellist', function* () {
            yield slotHost.register({
              name: 'sidebar.panellist',
              id: TRASH_PANEL,
              order: 20,
              label: () => t('trashTitle'),
            }, TrashPanelIcon)
          })
        }
      } catch (error) {
        console.error('[dsh-session-delete-trash] trash page registration failed', error)
      }
      // The trash page is a main-panel seat: the sidebar row and the panel body are two slot entries
      // sharing one id, so a row click selects the page the same way every other panel works.
      function TrashPage() {
        const holder = useRef(null)
        // The slot renderer re-renders this component with a fresh `t` whenever
        // the locale revision moves. Depending on the live active locale makes
        // a language switch rebuild the plain-DOM page in the new language; a
        // dictionary registration alone leaves the id unchanged and keeps the
        // page (and the user's search, filter and scroll) untouched.
        const activeLocale = activeLocaleId()
        useEffect(() => {
          const node = holder.current
          if (node === null) return undefined
          const page = createTrashPageHost()
          node.appendChild(page.root)
          mountTrashPage(page).catch((error) => { page.host.setError(String(error)) })
          return () => {
            // The page owns a poll timer and two window listeners; leaving the
            // seat has to tear all three down or a closed panel keeps fetching.
            if (typeof page.dispose === 'function') page.dispose()
            if (page.root.parentNode === node) node.removeChild(page.root)
          }
        }, [activeLocale])
        return h('div', {
          className: 'sesdel-trash-mount',
          ref: holder,
        })
      }

      // Decorative glyph for the sidebar row: the sidebar owns the button and its label.
      function TrashPanelIcon(props) {
        const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 16
        return h('svg', {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          'aria-hidden': 'true',
          style: { display: 'block' },
          strokeWidth: 1.3,
          fill: 'none',
          stroke: 'currentColor',
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }, ICONS.trashPanel.map((path, index) => h('path', { key: index, d: path })))
      }

      ctx.effect(() => menus.register({
        id: 'dsh-session-delete-trash.delete',
        target: 'session',
        order: 690,
        resolve: (target) => (target !== null && target !== undefined && typeof target.sessionId === 'string' && target.sessionId !== '')
          ? [{
            id: 'move-to-trash',
            label: t('menuDelete'),
            icon: { key: ICON_KEYS.moveToTrash },
            danger: true,
            separatorBefore: true,
            run: () => { openDeleteFlow(target) },
          }]
          : [],
      }), 'dsh-session-delete-trash: session menu')

      const WORKSPACE_COUNTS_TTL_MS = 2000
      const workspaceCounts = new Map()
      let countsFetchedAt = 0
      let countsInFlight = false
      let countsDisposed = false

      function refreshWorkspaceCounts({ force = false } = {}) {
        if (countsDisposed || countsInFlight) return
        const now = Date.now()
        if (!force && countsFetchedAt > 0 && now - countsFetchedAt < WORKSPACE_COUNTS_TTL_MS) return
        countsInFlight = true
        callApi('workspace-counts', {}).then((res) => {
          if (countsDisposed || !res || !res.ok || res.counts === null || typeof res.counts !== 'object') return
          workspaceCounts.clear()
          for (const [id, count] of Object.entries(res.counts)) {
            if (typeof count === 'number') workspaceCounts.set(id, count)
          }
        }).catch(() => {
          // Non-fatal: the menu falls back to enabled + safe zero-session confirm.
        }).finally(() => {
          countsFetchedAt = Date.now()
          countsInFlight = false
        })
      }

      const onCountsWake = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        refreshWorkspaceCounts({ force: true })
      }
      const hasWindowListeners = typeof window !== 'undefined' && typeof window.addEventListener === 'function'
      const hasDocListeners = typeof document !== 'undefined' && typeof document.addEventListener === 'function'
      if (hasWindowListeners) window.addEventListener('focus', onCountsWake)
      if (hasDocListeners) document.addEventListener('visibilitychange', onCountsWake)
      refreshWorkspaceCounts({ force: true })

      function isWorkspaceEmpty(target) {
        if (typeof target.sessionCount === 'number') return target.sessionCount === 0
        if (Array.isArray(target.sessionIds)) return target.sessionIds.length === 0
        if (Array.isArray(target.sessions)) return target.sessions.length === 0
        if (typeof target.isEmpty === 'boolean') return target.isEmpty
        const registry = readService(ctx, 'workspaceRegistry')
        const workspace = typeof registry?.get === 'function' ? registry.get(target.workspaceId) : undefined
        if (Array.isArray(workspace?.sessionIds)) return workspace.sessionIds.length === 0
        if (typeof workspace?.sessionCount === 'number') return workspace.sessionCount === 0
        refreshWorkspaceCounts()
        return workspaceCounts.has(target.workspaceId)
          ? workspaceCounts.get(target.workspaceId) === 0
          : false
      }

      ctx.effect(() => menus.register({
        id: 'dsh-session-delete-trash.delete-all-sessions',
        target: 'workspace',
        order: 290,
        resolve: (target) => {
          if (target === null || target === undefined
            || typeof target.workspaceId !== 'string' || target.workspaceId === '') return []
          const empty = isWorkspaceEmpty(target)
          return [{
            id: 'delete-all-sessions',
            label: t('menuDeleteAllSessions'),
            icon: { key: ICON_KEYS.deleteAllSessions },
            danger: true,
            separatorBefore: true,
            disabled: empty,
            run: () => { if (!empty) openWorkspaceDeleteFlow(target) },
          }]
        },
      }), 'dsh-session-delete-trash: workspace menu')

      ctx.effect(() => () => {
        countsDisposed = true
        if (hasWindowListeners) window.removeEventListener('focus', onCountsWake)
        if (hasDocListeners) document.removeEventListener('visibilitychange', onCountsWake)
        if (state.currentClose !== null) state.currentClose()
        if (styleTag.parentNode !== null) styleTag.parentNode.removeChild(styleTag)
      }, 'dsh-session-delete-trash: client cleanup')

      console.log('[dsh-session-delete-trash] client ready, lang=' + (activeLocaleId()))
    }

    return { inject: ['contextMenus', 'slots'], apply }
  },
})
