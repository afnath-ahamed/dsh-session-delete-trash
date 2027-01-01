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
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// Entry fields come from a manifest on disk, so a hand-edited or older
// file can hold a null, a number or an object where text is expected.
// Only a string is text; anything else falls back to ''.
function entryText(value) {
  return typeof value === 'string' ? value : ''
}

const dateFormatter = (() => {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: '2-digit', second: '2-digit',
    })
  } catch {
    return null
  }
})()

function formatDate(milliseconds) {
  try {
    const date = new Date(milliseconds)
    if (Number.isNaN(date.getTime())) return String(milliseconds)
    return dateFormatter !== null ? dateFormatter.format(date) : date.toLocaleString()
  } catch {
    return String(milliseconds)
  }
}

function sameSessionIdentifier(title, sessionId) {
  if (typeof title !== 'string' || typeof sessionId !== 'string') return false
  const normalize = value => value.trim().toLowerCase().replace(/^session-/, '')
  return title.trim() !== '' && normalize(title) === normalize(sessionId)
}

export { newOperationId, entryText, formatBytes, sameSessionIdentifier, formatDate }
