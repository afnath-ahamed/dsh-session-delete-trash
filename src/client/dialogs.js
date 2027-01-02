import { entryText } from './format.js'

export function createDialogs({ state, t, messageFor, callApiWithRetry }) {
  function openModal(cfg) {
    if (state.currentClose !== null) {
      const previous = state.currentClose
      state.currentClose = null
      previous()
    }
    const trigger = document.activeElement
    const overlay = document.createElement('div')
    overlay.className = 'sesdel-trash-overlay'
    const modal = document.createElement('div')
    modal.className = 'sesdel-trash-modal'
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    const title = document.createElement('div')
    title.id = 'sesdel-trash-dialog-title'
    modal.setAttribute('aria-labelledby', title.id)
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

    let isBusy = false
    function close() {
      document.removeEventListener('keydown', onKey)
      if (overlay.parentNode !== null) overlay.parentNode.removeChild(overlay)
      if (state.currentClose === close) {
        state.currentClose = null
        if (trigger?.isConnected) trigger.focus()
      }
    }
    function requestClose() {
      if (!isBusy) close()
    }
    function onKey(event) {
      if (event.key === 'Escape') requestClose()
      if (event.key !== 'Tab') return
      const buttons = modal.querySelectorAll('button:not(:disabled)')
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      if (!first || !modal.contains(document.activeElement)
        || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next?.focus()
      }
    }
    overlay.addEventListener('click', event => { if (event.target === overlay) requestClose() })
    document.addEventListener('keydown', onKey)
    document.body.appendChild(overlay)
    state.currentClose = close

    const api = {
      overlay, modal, title, body, error, footer, close,
      setBusy(value) { isBusy = value === true },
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
            + (spec.subtleDanger ? ' sesdel-trash-btn-quiet-danger' : '')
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
      modal.setBusy(true)
      modal.setButtons([{ label: t('working'), disabled: true }])
      modal.setError('')
      let res
      try {
        res = await cfg.run()
      } finally {
        busy = false
        modal.setBusy(false)
      }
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

  /**
   * After a successful restore, tell the user when the restored session's
   * project could not be reattached. The session itself is back; DSH lists
   * it under Ungrouped. When the original project folder still exists, offer
   * to recreate the workspace and attach the session to it.
   * @param {object} outcome - successful restore response.
   * @param {Function} refresh - reload the trash list after an attach.
   */
  function openRestoredNotice(outcome, refresh) {
    const items = outcome !== null && outcome !== undefined && Array.isArray(outcome.restored)
      ? outcome.restored
      : []
    const affected = items.filter(item => {
      const workspace = item !== null && item !== undefined ? item.workspace : undefined
      return workspace !== null && typeof workspace === 'object'
        && (workspace.status === 'missing' || workspace.status === 'failed')
    })
    if (affected.length === 0) return
    const first = affected[0]
    const info = first.workspace
    const isFailedAttach = info.status === 'failed'
    const canRecreate = info.status === 'missing' && info.canRecreate === true
    const canAttach = isFailedAttach || canRecreate
    const projectTitle = entryText(info.title) || t('unknownProject')
    const projectPath = entryText(info.path)
    const modal = openModal({ title: t('restoredUngroupedTitle') })
    const body = modal.body

    const note = document.createElement('div')
    note.className = 'sesdel-trash-note'
    note.setAttribute('role', 'status')
    note.textContent = info.status === 'failed'
      ? t('restoredFailedBody')
      : canRecreate ? t('restoredUngroupedBody') : t('restoredProjectGoneBody')
    body.appendChild(note)

    const card = document.createElement('div')
    card.className = 'sesdel-trash-card'
    const eyebrow = document.createElement('div')
    eyebrow.className = 'sesdel-trash-eyebrow'
    eyebrow.textContent = t('restoredProjectLabel')
    const name = document.createElement('div')
    name.className = 'sesdel-trash-session'
    name.textContent = projectTitle
    name.title = projectTitle
    card.appendChild(eyebrow)
    card.appendChild(name)
    if (projectPath !== '') {
      const pathLine = document.createElement('div')
      pathLine.className = 'sesdel-trash-row-meta'
      pathLine.textContent = `${t('projectPathLabel')}: ${projectPath}`
      pathLine.title = projectPath
      card.appendChild(pathLine)
    }
    body.appendChild(card)

    if (!canAttach) {
      modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
      return
    }
    let busy = false
    const originalWorkspaceId = entryText(info.workspaceId)
    const toAttach = affected.filter((item) => {
      const ws = item.workspace
      return (originalWorkspaceId !== '' && entryText(ws.workspaceId) === originalWorkspaceId)
        || (projectPath !== '' && entryText(ws.path) === projectPath)
    })
    const reattach = async () => {
      if (busy) return
      busy = true
      modal.setBusy(true)
      modal.setButtons([{ label: t('working'), disabled: true }])
      modal.setError('')
      let targetWorkspaceId = originalWorkspaceId
      let attached = {}
      const seen = new Set()
      try {
        for (const item of toAttach) {
          if (typeof item.sessionId !== 'string' || item.sessionId === '' || seen.has(item.sessionId)) continue
          seen.add(item.sessionId)
          const res = await callApiWithRetry('reattach', {
            sessionId: item.sessionId,
            workspaceId: targetWorkspaceId,
            path: projectPath,
            title: entryText(info.title),
          })
          if (!res || !res.ok) {
            modal.setError(messageFor(res))
            modal.setButtons([
              { label: t('cancel'), onClick: () => modal.close() },
              { label: t('tryAgain'), primary: true, onClick: reattach },
            ])
            return
          }
          attached = res.workspace !== null && typeof res.workspace === 'object' ? res.workspace : attached
          if (typeof attached.id === 'string' && attached.id !== '') targetWorkspaceId = attached.id
        }
        const doneKey = isFailedAttach ? 'reattachRetryDone' : 'reattachDone'
        modal.setBody(t(doneKey, entryText(attached.title) || projectTitle))
        modal.setError('')
        modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
      } finally {
        busy = false
        modal.setBusy(false)
      }
      await refresh()
    }
    modal.setButtons([
      { label: t('close'), onClick: () => modal.close(), focus: true },
      { label: isFailedAttach ? t('tryAgain') : t('reattachProject'), primary: true, onClick: reattach },
    ])
  }

  return { openModal, openConfirm, openRestoredNotice }
}
