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
        const failed = Array.isArray(res?.failed) ? res.failed.length : 0
        const unresolved = remaining > 0 ? remaining : failed
        modal.setBody(t('workspaceDeleteDone', deleted))
        modal.setError(unresolved > 0 ? t('workspaceDeletePartial', unresolved) : '')
        modal.setButtons([{ label: t('close'), primary: true, focus: true, onClick: () => modal.close() }])
      },
    })
  }

  return { openWorkspaceDeleteFlow }
}
