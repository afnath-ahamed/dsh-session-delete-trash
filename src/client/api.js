export function createApi({ t }) {
  const API = '/api/dsh-session-delete-trash'
  /** Tries for a user action when a background read briefly holds the host lock. */
  const BUSY_RETRY_ATTEMPTS = 3
  /** First busy wait; each later attempt waits this many times longer. */
  const BUSY_RETRY_BACKOFF_MS = 200
  const ERROR_KEYS = {
    live: 'errLive',
    'family-protected': 'errFamily',
    busy: 'errBusy',
    'in-flight': 'errBusy',
    'not-found': 'errMissing',
    'workspace-not-found': 'errWorkspaceMissing',
    'path-refused': 'errPath',
    'not-materialized': 'errNotMaterialized',
    'activity-unavailable': 'errActivity',
    'unreadable': 'errUnreadable',
    'project-folder-missing': 'errProjectFolderMissing',
    'workspace-unavailable': 'errWorkspaceUnavailable',
    'delete-unsupported': 'errDeleteUnsupported',
    'session-owned': 'errSessionOwned',
    io: 'errIo',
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

  async function callApiWithRetry(name, body, attempts = BUSY_RETRY_ATTEMPTS) {
    let res = await callApi(name, body)
    // A background poll (this tab or another window) can briefly hold the
    // host lock. A user action retries shortly instead of surfacing a busy
    // error the user did not cause; a real long operation still reports busy.
    for (let attempt = 1; attempt < attempts && res && res.code === 'busy'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_BACKOFF_MS * attempt))
      res = await callApi(name, body)
    }
    return res
  }

  function messageFor(res) {
    if (res === null || res === undefined) return t('errNetwork')
    const key = ERROR_KEYS[res.code]
    if (key !== undefined) return t(key)
    if (res.code === 'bad-request') return t('errUnknown') + ' (bad-request)'
    if (typeof res.message === 'string' && res.message !== '') return res.message
    return t('errUnknown') + (res.code ? ` (${res.code})` : '')
  }

  return { callApi, callApiWithRetry, messageFor }
}
