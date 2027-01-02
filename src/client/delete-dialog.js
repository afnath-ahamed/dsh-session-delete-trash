import { formatBytes, newOperationId } from './format.js'

export function createDeleteDialog({ t, openModal, callApi, messageFor, callApiWithRetry, state }) {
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

    const stats = document.createElement('div')
    stats.className = 'sesdel-trash-stats'
    for (const [labelKey, value] of [
      ['statSize', formatBytes(est.bytes)],
      ['statSessions', String(est.targetCount)],
      ['statFiles', String(est.files)],
    ]) {
      const stat = document.createElement('div')
      stat.className = 'sesdel-trash-stat'
      const label = document.createElement('div')
      label.className = 'sesdel-trash-stat-label'
      label.textContent = t(labelKey)
      const display = document.createElement('div')
      display.className = 'sesdel-trash-stat-value'
      display.textContent = value
      stat.appendChild(label)
      stat.appendChild(display)
      stats.appendChild(stat)
    }
    card.appendChild(eyebrow)
    card.appendChild(name)
    card.appendChild(stats)
    body.appendChild(card)

    const note = document.createElement('div')
    note.className = 'sesdel-trash-note'
    note.textContent = t('delNote', est.targetCount)
    body.appendChild(note)

    const descendants = Array.isArray(est.descendants) ? est.descendants : []
    if (descendants.length > 0) {
      const callout = document.createElement('div')
      callout.className = 'sesdel-trash-callout'
      callout.setAttribute('role', 'note')
      const icon = document.createElement('span')
      icon.className = 'sesdel-trash-callout-icon'
      icon.setAttribute('aria-hidden', 'true')
      icon.textContent = '!'
      const text = document.createElement('div')
      text.className = 'sesdel-trash-callout-text'
      const titleEl = document.createElement('div')
      titleEl.className = 'sesdel-trash-callout-title'
      titleEl.textContent = t('familyTitle', descendants.length)
      const bodyEl = document.createElement('div')
      bodyEl.className = 'sesdel-trash-callout-body'
      bodyEl.textContent = t('familyBody')
      text.appendChild(titleEl)
      text.appendChild(bodyEl)
      callout.appendChild(icon)
      callout.appendChild(text)
      body.appendChild(callout)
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
        modal.setBusy(true)
        modal.setButtons([{ label: t('working'), disabled: true }])
        modal.setError('')
        const operationId = newOperationId()
        let res
        try {
          res = await callApiWithRetry('delete', { sessionId: target.sessionId, operationId, title })
        } finally {
          busy = false
          modal.setBusy(false)
        }
        if (!res.ok) {
          modal.setError(messageFor(res))
          modal.setButtons([
            { label: t('cancel'), onClick: () => modal.close() },
            { label: t('tryAgain'), primary: true, danger: true, onClick: confirm },
          ])
          return
        }
        modal.setTitle(t('delTitle'))
        state.trashCache = null
        modal.setBody(t('delDone', title, formatBytes(res.totalBytes)))
        modal.setError('')
        let undoBusy = false
        const runUndo = async () => {
          if (undoBusy) return
          undoBusy = true
          modal.setBusy(true)
          modal.setButtons([{ label: t('working'), disabled: true }])
          modal.setError('')
          let undone
          try {
            undone = await callApiWithRetry('undo', { operationId: res.operationId })
          } finally {
            undoBusy = false
            modal.setBusy(false)
          }
          if (!undone.ok) {
            modal.setError(messageFor(undone))
            modal.setButtons([{ label: t('close'), onClick: () => modal.close(), focus: true }])
            return
          }
          state.trashCache = null
          modal.setBody(t('undoDone', title))
          modal.setButtons([{ label: t('close'), primary: true, onClick: () => modal.close(), focus: true }])
        }
        modal.setButtons([
          { label: t('close'), onClick: () => modal.close() },
          { label: t('undo'), primary: true, onClick: runUndo },
        ])
      }

      modal.setButtons([
        { label: t('cancel'), onClick: () => modal.close(), focus: true },
        { label: t('moveToTrash'), primary: true, danger: true, onClick: confirm },
      ])
    })
  }

  return { openDeleteFlow }
}
