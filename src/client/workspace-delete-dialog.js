export function createWorkspaceDeleteDialog({ t, openConfirm, callApiWithRetry }) {
  function openWorkspaceDeleteFlow(target) {
    const title = typeof target.displayTitle === 'string' && target.displayTitle !== ''
      ? target.displayTitle
      : (typeof target.path === 'string' && target.path !== '' ? target.path : t('unknownProject'))
    openConfirm({
      title: t('workspaceDeleteTitle'),
      body: t('workspaceDeleteBody', title),
      confirmLabel: t('workspaceDeleteConfirm'),
      run: () => callApiWithRetry('delete-workspace-sessions', { workspaceId: target.workspaceId }),
      onSuccess: (res, modal) => {
        const deleted = typeof res?.deleted === 'number' ? res.deleted : 0
        const remaining = typeof res?.remaining === 'number' ? res.remaining : 0
        const failureList = Array.isArray(res?.failed) ? res.failed : []
        const unresolved = remaining > 0 ? remaining : failureList.length
        let errorText = ''
        if (unresolved > 0) {
          errorText = t('workspaceDeletePartial', unresolved)
          const first = failureList.find(item => item !== null && typeof item === 'object')
          const detail = typeof first?.message === 'string' && first.message !== ''
            ? first.message
            : (typeof first?.code === 'string' ? first.code : '')
          if (detail !== '') errorText += ` (${detail})`
        }
        modal.setBody(t('workspaceDeleteDone', deleted))
        modal.setError(errorText)
        modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
      },
    })
  }

  return { openWorkspaceDeleteFlow }
}
