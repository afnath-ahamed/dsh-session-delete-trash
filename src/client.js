/**
 * dsh-session-delete-trash — browser half.
 *
 * Registers context-menu contributions (session: move to trash; workspace:
 * open the trash panel) and renders plain-DOM dialogs. All state lives on the
 * Host; this file only calls the plugin's authenticated fetch routes.
 *
 * Loaded by the DSH Web client as a `dsh.client` web bundle through
 * `window.__ModuleLoader__.load`; the id must equal the package name.
 */
window.__ModuleLoader__.load({
  id: '@afnath-ahamed/dsh-session-delete-trash',
  factory(require) {
    const API = '/api/dsh-session-delete-trash'

    const STYLE = [
      '.sesdel-trash-overlay{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;}',
      '.sesdel-trash-modal{min-width:360px;max-width:560px;max-height:80vh;overflow:auto;background:var(--dsw-alias-button-elevated-fill,#fff);color:var(--dsw-alias-label-primary,#1a1a1a);border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.08));border-radius:12px;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,.28);}',
      '.sesdel-trash-title{font-size:16px;font-weight:600;margin:0 0 8px;}',
      '.sesdel-trash-body{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#555);margin:0;white-space:pre-wrap;word-break:break-word;}',
      '.sesdel-trash-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#d92d20);margin:8px 0 0;white-space:pre-wrap;}',
      '.sesdel-trash-footer{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:18px;}',
      '.sesdel-trash-btn{min-width:76px;height:30px;padding:0 12px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--dsw-alias-border-l,rgba(9,9,11,.2));background:transparent;color:inherit;}',
      '.sesdel-trash-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));}',
      '.sesdel-trash-btn:disabled{opacity:.55;cursor:default;}',
      '.sesdel-trash-btn-primary{background:var(--dsw-alias-state-business-primary,#2f6fed);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff);}',
      '.sesdel-trash-btn-primary:hover{background:var(--dsw-alias-state-business-primary,#2f6fed);filter:brightness(1.08);}',
      '.sesdel-trash-btn-danger,.sesdel-trash-btn-danger:hover{background:#d92d20;border-color:#d92d20;color:#fff;}',
      '.sesdel-trash-btn-danger:hover{background:#b91c1c;border-color:#b91c1c;}',
      '.sesdel-trash-list{display:flex;flex-direction:column;gap:8px;margin-top:4px;}',
      '.sesdel-trash-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.1));border-radius:8px;}',
      '.sesdel-trash-row-info{min-width:0;font-size:12px;line-height:17px;}',
      '.sesdel-trash-row-title{font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px;}',
      '.sesdel-trash-row-meta{color:var(--dsw-alias-label-secondary,#666);}',
      '.sesdel-trash-row-actions{display:flex;gap:6px;flex:0 0 auto;}',
      '.sesdel-trash-card{border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.12));border-radius:10px;padding:12px 14px;margin:4px 0 14px;}',
      '.sesdel-trash-eyebrow{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#666);margin:0 0 4px;}',
      '.sesdel-trash-session{font-size:15px;font-weight:600;line-height:22px;color:var(--dsw-alias-label-primary,#1a1a1a);word-break:break-word;margin:0 0 6px;}',
      '.sesdel-trash-meta{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666);}',
      '.sesdel-trash-note{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#555);margin:0 0 8px;}',
      '.sesdel-trash-note:last-child{margin-bottom:0;}',
      '.sesdel-trash-progress{display:flex;align-items:center;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#666);margin:0;}',
      '.sesdel-trash-spinner{display:inline-block;flex:0 0 auto;width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:sesdel-trash-spin .7s linear infinite;margin-right:8px;}',
      '@keyframes sesdel-trash-spin{to{transform:rotate(360deg);}}',
      '.sesdel-trash-skeleton{display:flex;flex-direction:column;gap:8px;margin-top:12px;}',
      '.sesdel-trash-skel-row{height:44px;border-radius:8px;border:1px solid var(--dsw-alias-border-l,rgba(0,0,0,.1));background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06));animation:sesdel-trash-pulse 1.2s ease-in-out infinite;}',
      '@keyframes sesdel-trash-pulse{0%,100%{opacity:.5}50%{opacity:1}}',
    ].join('\n')

    const DICT = {
      en: {
        menuDelete: 'Move session to trash…',
        menuTrash: 'Session trash…',
        delTitle: 'Move session to trash',
        measuring: 'Measuring the session…',
        sessionLabel: 'Session',
        meta: (bytes, sessions, files) => `${bytes} · ${sessions} ${sessions === 1 ? 'session' : 'sessions'} · ${files} ${files === 1 ? 'file' : 'files'}`,
        delNote: 'It moves to Trash and leaves the sidebar. You can restore it from Trash, or with Undo right after.',
        descendantsNote: n => `Also moves ${n} subagent ${n === 1 ? 'session' : 'sessions'} in this family. Forks are not included.`,
        cannotDelete: 'This session cannot be moved right now.',
        cancel: 'Cancel', close: 'Close', moveToTrash: 'Move to trash', tryAgain: 'Try again', undo: 'Undo', working: 'Working…',
        delDone: (title, bytes) => `“${title}” was moved to the trash (${bytes}).`,
        undoDone: title => `“${title}” was restored from the trash.`,
        trashTitle: 'Session trash',
        loading: 'Reading the trash…',
        trashEmpty: 'The trash is empty. Use “Move session to trash…” in a session menu.',
        restore: 'Restore', deleteForever: 'Delete permanently', emptyTrash: 'Empty trash…',
        restoreTitle: 'Restore session', restoreBody: 'Restore this session to its original project?',
        purgeTitle: 'Delete permanently',
        purgeBody: title => `Permanently delete “${title}” from the trash?\n\nThis cannot be undone.`,
        purgeAllBody: 'Permanently delete every session in the trash?\n\nThis cannot be undone.',
        purgeDone: n => `Permanently deleted ${n} session(s).`,
        restoredOne: 'Session restored.',
        errNetwork: 'Request failed (service unreachable).',
        errLive: 'This session is still running. Stop it first, then try again.',
        errFamily: 'A subagent in this session’s family is still running. Stop it first; nothing was deleted.',
        errBusy: 'Another session operation is running. Try again when it finishes.',
        errMissing: 'The session or trash entry was not found.',
        errPath: 'The session path failed validation; nothing was deleted.',
        errNotMaterialized: 'This session has no durable log yet; nothing was deleted.',
        errActivity: 'The host activity check is unavailable, so deletion is refused.',
        errIo: 'A filesystem operation failed.',
        errUnknown: 'The operation failed.',
      },
      zh: {
        menuDelete: '移入回收站…',
        menuTrash: '会话回收站…',
        delTitle: '把会话移入回收站',
        measuring: '正在测量会话…',
        sessionLabel: '会话',
        meta: (bytes, sessions, files) => `${bytes} · ${sessions} 个会话 · ${files} 个文件`,
        delNote: '会话将移入回收站并从侧栏消失。可在回收站中恢复；刚移动后也可点击「撤销」。',
        descendantsNote: n => `同时移入同一家族中的 ${n} 个子代理会话；分支（fork）不包含在内。`,
        cannotDelete: '当前无法移动这个会话。',
        cancel: '取消', close: '关闭', moveToTrash: '移入回收站', tryAgain: '重试', undo: '撤销', working: '处理中…',
        delDone: (title, bytes) => `“${title}”已移入回收站（${bytes}）。`,
        undoDone: title => `“${title}”已从回收站恢复。`,
        trashTitle: '会话回收站',
        loading: '正在读取回收站…',
        trashEmpty: '回收站是空的。可在会话菜单里使用「移入回收站…」。',
        restore: '恢复', deleteForever: '彻底删除', emptyTrash: '清空回收站…',
        restoreTitle: '恢复会话', restoreBody: '把这个会话恢复到原来的项目？',
        purgeTitle: '彻底删除',
        purgeBody: title => `从回收站永久删除“${title}”？\n\n此操作无法撤销。`,
        purgeAllBody: '永久删除回收站中的全部会话？\n\n此操作无法撤销。',
        purgeDone: n => `已永久删除 ${n} 个会话。`,
        restoredOne: '会话已恢复。',
        errNetwork: '请求失败（服务不可达）。',
        errLive: '该会话仍在运行，请先停止后再试。',
        errFamily: '该会话家族中仍有子代理在运行，请先停止；没有删除任何内容。',
        errBusy: '另一个会话操作正在进行，请稍后再试。',
        errMissing: '未找到该会话或回收站条目。',
        errPath: '会话路径未通过校验；没有删除任何内容。',
        errNotMaterialized: '该会话还没有落盘日志；没有删除任何内容。',
        errActivity: '宿主的活动检查不可用，因此拒绝删除。',
        errIo: '文件系统操作失败。',
        errUnknown: '操作失败。',
      },
    }

    const ERROR_KEYS = {
      live: 'errLive',
      'family-protected': 'errFamily',
      busy: 'errBusy',
      'in-flight': 'errBusy',
      'not-found': 'errMissing',
      'path-refused': 'errPath',
      'not-materialized': 'errNotMaterialized',
      'activity-unavailable': 'errActivity',
      io: 'errIo',
    }

    function newOperationId() {
      let random = ''
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
          const bytes = new Uint8Array(8)
          crypto.getRandomValues(bytes)
          random = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
        }
      } catch { /* fall through */ }
      if (random === '') random = Math.random().toString(16).slice(2) + Date.now().toString(16)
      return `op_${Date.now().toString(36)}_${random}`
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return `${value} B`
      if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
      if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
      return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
    }

    function formatDate(milliseconds) {
      try {
        return new Date(milliseconds).toLocaleString()
      } catch {
        return String(milliseconds)
      }
    }

    function apply(ctx) {
      if (typeof document === 'undefined' || document.body === null) return
      const menus = ctx.contextMenus !== undefined ? ctx.contextMenus : (typeof ctx.get === 'function' ? ctx.get('contextMenus') : undefined)
      if (menus === undefined || menus === null) {
        console.error('[dsh-session-delete-trash] contextMenus service is unavailable; menu entries not registered')
        return
      }

      let lang = 'en'
      try {
        const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
        const snap = locale !== undefined && typeof locale.getLocale === 'function' ? locale.getLocale() : undefined
        const id = typeof snap === 'string' ? snap : (snap !== null && snap !== undefined && typeof snap.id === 'string' ? snap.id : '')
        if (id.toLowerCase().indexOf('zh') === 0) lang = 'zh'
      } catch { /* default to English */ }
      const L = DICT[lang] || DICT.en
      function t(key, ...args) {
        const value = L[key] !== undefined ? L[key] : DICT.en[key]
        return typeof value === 'function' ? value(...args) : (value !== undefined ? value : key)
      }

      const styleTag = document.createElement('style')
      styleTag.setAttribute('data-plugin', 'dsh-session-delete-trash')
      styleTag.textContent = STYLE
      document.head.appendChild(styleTag)

      /* ---- menu icons: keyed `contextMenu.icon` slots, host glyph style ---- */
      const ICON_KEYS = {
        moveToTrash: 'dsh-session-delete-trash.delete',
        trashPanel: 'dsh-session-delete-trash.trash-panel',
      }
      const ICONS = {
        moveToTrash: [
          'M2 4h12',
          'M12.67 4v9.33a1.33 1.33 0 0 1-1.33 1.33H4.67A1.33 1.33 0 0 1 3.33 13.33V4',
          'M5.33 4V2.67A1.33 1.33 0 0 1 6.67 1.33h2.67a1.33 1.33 0 0 1 1.33 1.33V4',
          'M8 6.2v3.9',
          'M6.4 8.7 8 10.3l1.6-1.6',
        ],
        trashPanel: [
          'M1.6 5h6.8',
          'M4 5V3.7h2V5',
          'M2.6 5l.4 6.4c.04.55.5 1 1.05 1h1.9c.55 0 1.01-.45 1.05-1L7.4 5',
          'M12 12.6V6.3',
          'M9.9 8.4 12 6.3l2.1 2.1',
        ],
      }

      // Icons are purely decorative: a failure here must never prevent the menu
      // entries below from registering.
      try {
        const slots = ctx.slots !== undefined
          ? ctx.slots
          : (typeof ctx.get === 'function' ? ctx.get('slots') : undefined)
        if (slots !== undefined && slots !== null
          && typeof slots.inject === 'function' && typeof slots.register === 'function') {
          let h = null
          try {
            h = require('react').createElement
          } catch {
            /* icons are optional; the menus still render without them */
          }
          if (h !== null) {
            const glyph = (paths) => function Glyph() {
              return h('svg', {
                viewBox: '0 0 16 16', width: 16, height: 16,
                'aria-hidden': 'true', style: { display: 'block' },
              }, paths.map((d, index) => h('path', {
                key: String(index), d, fill: 'none', stroke: 'currentColor',
                strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
              })))
            }
            slots.inject('contextMenu.icon', function* () {
              yield slots.register({ name: 'contextMenu.icon', key: ICON_KEYS.moveToTrash }, glyph(ICONS.moveToTrash))
              yield slots.register({ name: 'contextMenu.icon', key: ICON_KEYS.trashPanel }, glyph(ICONS.trashPanel))
            })
          }
        }
      } catch (error) {
        console.error('[dsh-session-delete-trash] icon slot registration failed', error)
      }

      async function callApi(name, body) {
        let response
        try {
          response = await fetch(`${API}/${name}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
          })
        } catch {
          return { ok: false, code: 'network', message: t('errNetwork') }
        }
        try {
          const data = await response.json()
          if (data !== null && typeof data === 'object') return data
        } catch { /* fall through */ }
        return { ok: false, code: 'network', message: t('errNetwork') }
      }

      function messageFor(res) {
        if (res === null || res === undefined) return t('errNetwork')
        const key = ERROR_KEYS[res.code]
        if (key !== undefined) return t(key)
        if (res.code === 'bad-request') return t('errUnknown') + ' (bad-request)'
        if (typeof res.message === 'string' && res.message !== '') return res.message
        return t('errUnknown') + (res.code ? ` (${res.code})` : '')
      }

      let currentClose = null
      let trashCache = null

      function openModal(cfg) {
        if (currentClose !== null) currentClose()
        const overlay = document.createElement('div')
        overlay.className = 'sesdel-trash-overlay'
        const modal = document.createElement('div')
        modal.className = 'sesdel-trash-modal'
        modal.setAttribute('role', 'dialog')
        modal.setAttribute('aria-modal', 'true')
        const title = document.createElement('div')
        title.className = 'sesdel-trash-title'
        title.textContent = cfg.title
        const body = document.createElement('div')
        body.className = 'sesdel-trash-body'
        if (typeof cfg.body === 'string') body.textContent = cfg.body
        const error = document.createElement('div')
        error.className = 'sesdel-trash-error'
        error.setAttribute('role', 'alert')
        const footer = document.createElement('div')
        footer.className = 'sesdel-trash-footer'
        modal.appendChild(title)
        modal.appendChild(body)
        modal.appendChild(error)
        modal.appendChild(footer)
        overlay.appendChild(modal)

        function close() {
          document.removeEventListener('keydown', onKey)
          if (overlay.parentNode !== null) overlay.parentNode.removeChild(overlay)
          if (currentClose === close) currentClose = null
        }
        function onKey(event) {
          if (event.key === 'Escape') close()
        }
        overlay.addEventListener('click', event => { if (event.target === overlay) close() })
        document.addEventListener('keydown', onKey)
        document.body.appendChild(overlay)
        currentClose = close

        const api = {
          overlay, modal, title, body, error, footer, close,
          setTitle(text) { title.textContent = text },
          setBody(text) { body.textContent = text },
          setError(text) { error.textContent = text || '' },
          setButtons(buttons) {
            while (footer.firstChild !== null) footer.removeChild(footer.firstChild)
            for (const spec of buttons) {
              const button = document.createElement('button')
              button.type = 'button'
              button.className = 'sesdel-trash-btn'
                + (spec.primary ? ' sesdel-trash-btn-primary' : '')
                + (spec.danger ? ' sesdel-trash-btn-danger' : '')
              button.textContent = spec.label
              if (spec.disabled === true) button.disabled = true
              if (typeof spec.onClick === 'function') button.addEventListener('click', spec.onClick)
              footer.appendChild(button)
              if (spec.focus === true) button.focus()
            }
          },
        }
        return api
      }

      function openConfirm(cfg) {
        const modal = openModal({ title: cfg.title, body: cfg.body })
        let busy = false
        const run = async () => {
          if (busy) return
          busy = true
          modal.setButtons([{ label: t('working'), disabled: true }])
          modal.setError('')
          const res = await cfg.run()
          busy = false
          if (!res || !res.ok) {
            modal.setError(messageFor(res))
            modal.setButtons([
              { label: t('cancel'), onClick: () => modal.close() },
              { label: t('tryAgain'), primary: true, onClick: run },
            ])
            return
          }
          if (typeof cfg.onSuccess === 'function') cfg.onSuccess(res, modal)
        }
        modal.setButtons([
          { label: t('cancel'), onClick: () => modal.close(), focus: true },
          { label: cfg.confirmLabel, primary: true, danger: cfg.danger !== false, onClick: run },
        ])
        return modal
      }

      function renderDeletePending(modal, title) {
        const body = modal.body
        while (body.firstChild !== null) body.removeChild(body.firstChild)

        const card = document.createElement('div')
        card.className = 'sesdel-trash-card'
        const eyebrow = document.createElement('div')
        eyebrow.className = 'sesdel-trash-eyebrow'
        eyebrow.textContent = t('sessionLabel')
        const name = document.createElement('div')
        name.className = 'sesdel-trash-session'
        name.textContent = title
        name.title = title
        card.appendChild(eyebrow)
        card.appendChild(name)
        body.appendChild(card)

        const progress = document.createElement('div')
        progress.className = 'sesdel-trash-progress'
        progress.setAttribute('role', 'status')
        const spinner = document.createElement('span')
        spinner.className = 'sesdel-trash-spinner'
        const label = document.createElement('span')
        label.textContent = t('measuring')
        progress.appendChild(spinner)
        progress.appendChild(label)
        body.appendChild(progress)
      }

      function renderDeleteOverview(modal, title, est) {
        const body = modal.body
        while (body.firstChild !== null) body.removeChild(body.firstChild)

        const card = document.createElement('div')
        card.className = 'sesdel-trash-card'

        const eyebrow = document.createElement('div')
        eyebrow.className = 'sesdel-trash-eyebrow'
        eyebrow.textContent = t('sessionLabel')

        const name = document.createElement('div')
        name.className = 'sesdel-trash-session'
        name.textContent = title
        name.title = title

        const meta = document.createElement('div')
        meta.className = 'sesdel-trash-meta'
        meta.textContent = t('meta', formatBytes(est.bytes), est.targetCount, est.files)
        card.appendChild(eyebrow)
        card.appendChild(name)
        card.appendChild(meta)
        body.appendChild(card)

        const note = document.createElement('div')
        note.className = 'sesdel-trash-note'
        note.textContent = t('delNote')
        body.appendChild(note)

        const descendants = Array.isArray(est.descendants) ? est.descendants : []
        if (descendants.length > 0) {
          const family = document.createElement('div')
          family.className = 'sesdel-trash-note'
          family.textContent = t('descendantsNote', descendants.length)
          body.appendChild(family)
        }
      }

      function openDeleteFlow(target) {
        const title = typeof target.displayTitle === 'string' && target.displayTitle !== '' ? target.displayTitle : target.sessionId
        const modal = openModal({ title: t('delTitle') })
        renderDeletePending(modal, title)
        modal.setButtons([
          { label: t('cancel'), onClick: () => modal.close(), focus: true },
          { label: t('moveToTrash'), primary: true, danger: true, disabled: true },
        ])

        callApi('estimate', { sessionId: target.sessionId }).then(est => {
          if (!est.ok) {
            modal.setBody(t('cannotDelete'))
            modal.setError(messageFor(est))
            modal.setButtons([{ label: t('close'), onClick: () => modal.close(), focus: true }])
            return
          }
          renderDeleteOverview(modal, title, est)
          modal.setError('')

          let busy = false
          const confirm = async () => {
            if (busy) return
            busy = true
            modal.setButtons([{ label: t('working'), disabled: true }])
            modal.setError('')
            const operationId = newOperationId()
            const res = await callApi('delete', { sessionId: target.sessionId, operationId, title })
            busy = false
            if (!res.ok) {
              modal.setError(messageFor(res))
              modal.setButtons([
                { label: t('cancel'), onClick: () => modal.close() },
                { label: t('tryAgain'), primary: true, danger: true, onClick: confirm },
              ])
              return
            }
            modal.setTitle(t('delTitle'))
            trashCache = null
            modal.setBody(t('delDone', title, formatBytes(res.totalBytes)))
            modal.setError('')
            modal.setButtons([
              { label: t('close'), onClick: () => modal.close() },
              {
                label: t('undo'), primary: true,
                onClick: async () => {
                  modal.setButtons([{ label: t('working'), disabled: true }])
                  modal.setError('')
                  const undone = await callApi('undo', { operationId: res.operationId })
                  if (!undone.ok) {
                    modal.setError(messageFor(undone))
                    modal.setButtons([{ label: t('close'), onClick: () => modal.close(), focus: true }])
                    return
                  }
                  trashCache = null
                  modal.setBody(t('undoDone', title))
                  modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
                },
              },
            ])
          }

          modal.setButtons([
            { label: t('cancel'), onClick: () => modal.close(), focus: true },
            { label: t('moveToTrash'), primary: true, danger: true, onClick: confirm },
          ])
        })
      }

      function renderTrashEntries(modal, entries, refresh) {
        while (modal.body.firstChild !== null) modal.body.removeChild(modal.body.firstChild)
        if (entries.length === 0) {
          modal.body.textContent = t('trashEmpty')
          modal.setButtons([{ label: t('close'), onClick: () => modal.close() }])
          return
        }
        const list = document.createElement('div')
        list.className = 'sesdel-trash-list'
        for (const entry of entries) {
          const row = document.createElement('div')
          row.className = 'sesdel-trash-row'
          const info = document.createElement('div')
          info.className = 'sesdel-trash-row-info'
          const name = document.createElement('div')
          name.className = 'sesdel-trash-row-title'
          name.textContent = (entry.title !== undefined && entry.title !== '') ? entry.title : entry.sessionId
          const meta = document.createElement('div')
          meta.className = 'sesdel-trash-row-meta'
          meta.textContent = `${formatDate(entry.deletedAt)} · ${formatBytes(entry.sizeBytes)}`
          info.appendChild(name)
          info.appendChild(meta)
          const actions = document.createElement('div')
          actions.className = 'sesdel-trash-row-actions'

          const restoreButton = document.createElement('button')
          restoreButton.type = 'button'
          restoreButton.className = 'sesdel-trash-btn'
          restoreButton.textContent = t('restore')
          restoreButton.addEventListener('click', async () => {
            restoreButton.disabled = true
            const restored = await callApi('restore', { entryIds: [entry.entryId] })
            if (!restored.ok) {
              restoreButton.disabled = false
              modal.setError(messageFor(restored))
              return
            }
            modal.setError('')
            await refresh()
          })
          actions.appendChild(restoreButton)

          const purgeButton = document.createElement('button')
          purgeButton.type = 'button'
          purgeButton.className = 'sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger'
          purgeButton.textContent = t('deleteForever')
          purgeButton.addEventListener('click', () => {
            openConfirm({
              title: t('purgeTitle'),
              body: t('purgeBody', (entry.title !== undefined && entry.title !== '') ? entry.title : entry.sessionId),
              confirmLabel: t('deleteForever'),
              run: () => callApi('purge', { entryIds: [entry.entryId] }),
              onSuccess: result => {
                trashCache = null
                openTrashPanel()
              },
            })
          })
          actions.appendChild(purgeButton)

          row.appendChild(info)
          row.appendChild(actions)
          list.appendChild(row)
        }
        modal.body.appendChild(list)
        modal.setButtons([
          { label: t('close'), onClick: () => modal.close() },
          {
            label: t('emptyTrash'), primary: true, danger: true,
            onClick: () => {
              openConfirm({
                title: t('purgeTitle'),
                body: t('purgeAllBody'),
                confirmLabel: t('emptyTrash'),
                run: () => callApi('purge', { all: true }),
                onSuccess: result => { trashCache = null; openTrashPanel() },
              })
            },
          },
        ])
      }

      function renderTrashPending(modal) {
        const body = modal.body
        while (body.firstChild !== null) body.removeChild(body.firstChild)
        const progress = document.createElement('div')
        progress.className = 'sesdel-trash-progress'
        progress.setAttribute('role', 'status')
        const spinner = document.createElement('span')
        spinner.className = 'sesdel-trash-spinner'
        const label = document.createElement('span')
        label.textContent = t('loading')
        progress.appendChild(spinner)
        progress.appendChild(label)
        body.appendChild(progress)
        const skeleton = document.createElement('div')
        skeleton.className = 'sesdel-trash-skeleton'
        skeleton.setAttribute('aria-hidden', 'true')
        for (let index = 0; index < 3; index += 1) {
          const row = document.createElement('div')
          row.className = 'sesdel-trash-skel-row'
          skeleton.appendChild(row)
        }
        body.appendChild(skeleton)
      }

      async function openTrashPanel() {
        const modal = openModal({ title: t('trashTitle') })
        modal.setButtons([{ label: t('close'), onClick: () => modal.close() }])

        const refresh = async () => {
          const res = await callApi('list', {})
          if (!res.ok) {
            modal.setError(messageFor(res))
            if (trashCache === null) modal.setBody('')
            return
          }
          modal.setError('')
          const entries = Array.isArray(res.entries) ? res.entries : []
          trashCache = entries
          renderTrashEntries(modal, entries, refresh)
        }

        if (trashCache !== null) {
          renderTrashEntries(modal, trashCache, refresh)
        } else {
          renderTrashPending(modal)
        }
        await refresh()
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

      ctx.effect(() => menus.register({
        id: 'dsh-session-delete-trash.trash-panel',
        target: 'workspace',
        order: 900,
        resolve: () => [{
          id: 'open-trash',
          label: t('menuTrash'),
          icon: { key: ICON_KEYS.trashPanel },
          danger: true,
          separatorBefore: true,
          run: () => { openTrashPanel() },
        }],
      }), 'dsh-session-delete-trash: workspace menu')

      ctx.effect(() => () => {
        if (currentClose !== null) currentClose()
        if (styleTag.parentNode !== null) styleTag.parentNode.removeChild(styleTag)
      }, 'dsh-session-delete-trash: client cleanup')

      console.log('[dsh-session-delete-trash] client ready, lang=' + lang)
    }

    return { inject: ['contextMenus', 'slots'], apply }
  },
})
