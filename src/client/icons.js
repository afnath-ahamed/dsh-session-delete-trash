function domGlyph(paths) {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '16')
  svg.setAttribute('height', '16')
  svg.setAttribute('aria-hidden', 'true')
  for (const d of paths) {
    const path = document.createElementNS(NS, 'path')
    path.setAttribute('d', d)
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-width', '1.3')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    svg.appendChild(path)
  }
  return svg
}

/* ---- menu icons: keyed `contextMenu.icon` slots, host glyph style ---- */
const ICON_KEYS = {
  moveToTrash: 'dsh-session-delete-trash.delete',
  deleteAllSessions: 'dsh-session-delete-trash.deleteAllSessions',
}
const ICONS = {
  moveToTrash: [
    'M2 4h12',
    'M12.67 4v9.33a1.33 1.33 0 0 1-1.33 1.33H4.67A1.33 1.33 0 0 1 3.33 13.33V4',
    'M5.33 4V2.67A1.33 1.33 0 0 1 6.67 1.33h2.67a1.33 1.33 0 0 1 1.33 1.33V4',
    'M8 6.2v3.9',
    'M6.4 8.7 8 10.3l1.6-1.6',
  ],
  /* Sidebar panel row: a plain bin names the destination page. */
  trashPanel: [
    'M2.4 4.4h11.2',
    'M5.9 4.4V3.2A1.2 1.2 0 0 1 7.1 2h1.8a1.2 1.2 0 0 1 1.2 1.2v1.2',
    'M3.55 4.4l.62 8.3a1.33 1.33 0 0 0 1.33 1.23h5a1.33 1.33 0 0 0 1.33-1.23l.62-8.3',
    'M6.55 7.1v3.9',
    'M9.45 7.1v3.9',
  ],
  /* One trashed session row: a chat bubble for the session itself. */
  trashRow: [
    'M3.2 2.4h9.6a1.65 1.65 0 0 1 1.65 1.65v5.7a1.65 1.65 0 0 1-1.65 1.65H7.65L4.75 13.9v-2.5H3.2a1.65 1.65 0 0 1-1.65-1.65v-5.7A1.65 1.65 0 0 1 3.2 2.4z',
    'M4.7 6h6.6',
    'M4.7 8.5h4.3',
  ],
  /* Empty trash: an open bin with its lid lifted off. */
  trashEmpty: [
    'M2.6 2.7h10.8',
    'M6 2.7V1.85a.85.85 0 0 1 .85-.85h2.3a.85.85 0 0 1 .85.85V2.7',
    'M3.1 6.1c0 1.05 2.2 1.75 4.9 1.75s4.9-.7 4.9-1.75',
    'M3.1 6.1l.7 6.35A1.3 1.3 0 0 0 5.1 13.6h5.8a1.3 1.3 0 0 0 1.3-1.15l.7-6.35',
  ],
  project: [
    'M1.75 4.83c0-.6.48-1.08 1.08-1.08h3.08l1.28 1.5h6.98c.6 0 1.08.48 1.08 1.08v5.84c0 .6-.48 1.08-1.08 1.08H2.83c-.6 0-1.08-.48-1.08-1.08z',
  ],
}

export { domGlyph, ICONS, ICON_KEYS }
