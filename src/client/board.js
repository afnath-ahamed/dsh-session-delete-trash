import { formatBytes } from './format.js'
import { BOARD_PALETTE_LIMIT, OTHER_COLOR, projectColor, sameBoard } from './model.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
const DONUT_RADIUS = 36
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS

function element(tag, className, text) {
  const node = document.createElement(tag)
  if (className !== undefined) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function svgElement(tag, attributes) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [name, value] of Object.entries(attributes ?? {})) node.setAttribute(name, String(value))
  return node
}

/**
 * The analytics board: four tiles, a composition donut, a per-project size
 * ranking and an age-allocation strip.
 *
 * Built once per mounted view and then patched in place. Every node the board
 * paints is created here; `update` only writes text, widths and dash offsets,
 * so a poll that changes one number cannot rebuild the page or move the scroll.
 * A board identical to the last one painted is skipped before any of that runs.
 */
export function createBoard({ t }) {
  const root = element('section', 'sesdel-trash-board')
  root.setAttribute('aria-label', t('boardLabel'))

  const tiles = element('div', 'sesdel-board-kpis')
  const tileDefs = [
    ['sessions', 'boardSessions'],
    ['projects', 'boardProjects'],
    ['size', 'boardSize'],
    ['age', 'boardAge'],
  ]
  const tileRefs = {}
  for (const [key, labelKey] of tileDefs) {
    const tile = element('div', 'sesdel-board-kpi')
    const label = element('span', 'sesdel-board-kpi-label', t(labelKey))
    const value = element('strong', 'sesdel-board-kpi-value', '—')
    const sub = element('span', 'sesdel-board-kpi-sub', '')
    tile.appendChild(label)
    tile.appendChild(value)
    tile.appendChild(sub)
    tiles.appendChild(tile)
    tileRefs[key] = { tile, value, sub }
  }
  root.appendChild(tiles)

  const split = element('div', 'sesdel-board-split')
  const chart = element('div', 'sesdel-board-chart')

  const donut = element('div', 'sesdel-board-donut')
  donut.setAttribute('role', 'img')
  const svg = svgElement('svg', { viewBox: '0 0 90 90', width: 90, height: 90, 'aria-hidden': 'true' })
  const ring = svgElement('circle', {
    cx: 45, cy: 45, r: DONUT_RADIUS, fill: 'none',
    'stroke-width': 11, class: 'sesdel-board-donut-track',
  })
  svg.appendChild(ring)
  const centre = element('div', 'sesdel-board-donut-centre')
  const centreValue = element('span', 'sesdel-board-donut-value', '—')
  const centreLabel = element('span', 'sesdel-board-donut-label', '')
  centre.appendChild(centreValue)
  centre.appendChild(centreLabel)
  donut.appendChild(svg)
  donut.appendChild(centre)
  chart.appendChild(donut)

  const legend = element('div', 'sesdel-board-legend')
  chart.appendChild(legend)
  split.appendChild(chart)

  const ranking = element('div', 'sesdel-board-ranking')
  const rankingHead = element('div', 'sesdel-board-ranking-head')
  const rankingTitle = element('span', 'sesdel-board-heading', t('boardRanking'))
  const rankingNote = element('span', 'sesdel-board-note', '')
  rankingHead.appendChild(rankingTitle)
  rankingHead.appendChild(rankingNote)
  ranking.appendChild(rankingHead)
  const rankingRows = element('div', 'sesdel-board-ranking-rows')
  ranking.appendChild(rankingRows)
  split.appendChild(ranking)
  root.appendChild(split)

  const strip = element('div', 'sesdel-board-strip')
  const stripHead = element('div', 'sesdel-board-strip-head')
  const stripTitle = element('span', 'sesdel-board-heading', t('boardAllocation'))
  stripHead.appendChild(stripTitle)
  strip.appendChild(stripHead)
  const stripTrack = element('div', 'sesdel-board-strip-track')
  stripTrack.setAttribute('role', 'img')
  strip.appendChild(stripTrack)
  const stripLegend = element('div', 'sesdel-board-strip-legend')
  strip.appendChild(stripLegend)
  root.appendChild(strip)

  let lastBoard = null
  let slices = []
  let legendRows = []
  let rankingNodes = []
  let bucketNodes = []
  let legendChips = []

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text
  }

  // Reuse a child list of the right length, so a project appearing or vanishing
  // adds or removes one row instead of repainting every row that already exists.
  function ensureRows(host, current, count, create) {
    while (current.length > count) {
      const node = current.pop()
      if (node.node.parentNode === host) host.removeChild(node.node)
    }
    while (current.length < count) {
      const node = create(current.length)
      current.push(node)
      host.appendChild(node.node)
    }
    return current
  }

  function paintDonut(board) {
    const slicesData = board.ranking.length <= BOARD_PALETTE_LIMIT
      ? board.ranking.map((row, index) => ({ ...row, color: projectColor(index) }))
      : [
        ...board.ranking.slice(0, BOARD_PALETTE_LIMIT - 1).map((row, index) => ({ ...row, color: projectColor(index) })),
        {
          key: '\u0000other',
          name: t('boardOther', board.ranking.length - (BOARD_PALETTE_LIMIT - 1)),
          bytes: board.ranking.slice(BOARD_PALETTE_LIMIT - 1).reduce((sum, row) => sum + row.bytes, 0),
          share: board.ranking.slice(BOARD_PALETTE_LIMIT - 1).reduce((sum, row) => sum + row.share, 0),
          sessions: board.ranking.slice(BOARD_PALETTE_LIMIT - 1).reduce((sum, row) => sum + row.sessions, 0),
          color: OTHER_COLOR,
        },
      ]
    const total = slicesData.reduce((sum, row) => sum + row.bytes, 0)
    ensureRows(svg, slices, slicesData.length, () => ({
      node: svgElement('circle', {
        cx: 45, cy: 45, r: DONUT_RADIUS, fill: 'none', 'stroke-width': 11,
        class: 'sesdel-board-donut-slice',
        transform: 'rotate(-90 45 45)',
      }),
    }))
    let offset = 0
    for (let index = 0; index < slicesData.length; index += 1) {
      const row = slicesData[index]
      const node = slices[index].node
      const length = total > 0 ? (row.bytes / total) * DONUT_CIRCUMFERENCE : 0
      node.setAttribute('stroke', row.color)
      node.setAttribute('stroke-dasharray', `${length} ${DONUT_CIRCUMFERENCE - length}`)
      node.setAttribute('stroke-dashoffset', String(-offset))
      offset += length
    }
    donut.setAttribute('aria-label', t('boardDonutLabel', formatBytes(board.totalBytes), board.sessions))

    ensureRows(legend, legendRows, slicesData.length, () => {
      const node = element('div', 'sesdel-board-legend-row')
      const swatch = element('span', 'sesdel-board-swatch')
      const name = element('span', 'sesdel-board-legend-name')
      const share = element('span', 'sesdel-board-legend-share')
      node.appendChild(swatch)
      node.appendChild(name)
      node.appendChild(share)
      return { node, swatch, name, share }
    })
    for (let index = 0; index < slicesData.length; index += 1) {
      const row = slicesData[index]
      const entry = legendRows[index]
      entry.swatch.style.background = row.color
      setText(entry.name, row.name)
      setText(entry.share, `${row.share}%`)
    }
  }

  function paintRanking(board) {
    const longest = board.ranking.reduce((max, row) => Math.max(max, row.bytes), 0)
    ensureRows(rankingRows, rankingNodes, board.ranking.length, () => {
      const node = element('div', 'sesdel-board-rank-row')
      const name = element('span', 'sesdel-board-rank-name')
      const track = element('span', 'sesdel-board-rank-track')
      const fill = element('span', 'sesdel-board-rank-fill')
      track.appendChild(fill)
      const value = element('span', 'sesdel-board-rank-value')
      const share = element('span', 'sesdel-board-rank-share')
      node.appendChild(name)
      node.appendChild(track)
      node.appendChild(value)
      node.appendChild(share)
      return { node, name, track, fill, value, share }
    })
    for (let index = 0; index < board.ranking.length; index += 1) {
      const row = board.ranking[index]
      const entry = rankingNodes[index]
      entry.fill.style.width = `${longest > 0 ? Math.max(2, (row.bytes / longest) * 100) : 0}%`
      entry.fill.style.background = projectColor(index)
      entry.track.title = `${row.name} — ${formatBytes(row.bytes)} (${row.share}%)`
      entry.track.setAttribute('aria-label', t('boardRankLabel', row.name, formatBytes(row.bytes), row.share, row.sessions))
      setText(entry.name, row.name)
      setText(entry.value, formatBytes(row.bytes))
      setText(entry.share, `${row.share}%`)
    }
    setText(rankingNote, t('boardRankNote', board.ranking.length))
  }

  function paintStrip(board) {
    ensureRows(stripTrack, bucketNodes, board.buckets.length, (index) => ({
      node: element('span', 'sesdel-board-strip-seg'),
      index,
    }))
    const parts = []
    for (let index = 0; index < board.buckets.length; index += 1) {
      const bucket = board.buckets[index]
      const entry = bucketNodes[index]
      entry.node.style.width = `${board.totalBytes > 0 ? (bucket.bytes / board.totalBytes) * 100 : 0}%`
      entry.node.setAttribute('data-bucket', bucket.key)
      entry.node.title = t(bucket.label) + ' — ' + formatBytes(bucket.bytes)
      parts.push(`${t(bucket.label)} ${formatBytes(bucket.bytes)} · ${bucket.share}%`)
    }
    stripTrack.setAttribute('aria-label', parts.join(' · '))
    // One chip per bucket under the bar, so a long locale wraps instead of
    // clipping the legend into an ellipsis nobody can read.
    ensureRows(stripLegend, legendChips, board.buckets.length, (index) => {
      const node = element('span', 'sesdel-board-strip-chip')
      node.setAttribute('data-bucket', board.buckets[index].key)
      return { node }
    })
    for (let index = 0; index < board.buckets.length; index += 1) {
      const bucket = board.buckets[index]
      setText(legendChips[index].node, `${t(bucket.label)} ${formatBytes(bucket.bytes)} · ${bucket.share}%`)
    }
  }

  function paint(board) {
    setText(tileRefs.sessions.value, String(board.sessions))
    setText(tileRefs.sessions.sub, board.subagents > 0
      ? t('boardMixed', board.roots, board.subagents)
      : t('boardRootOnly', board.roots))
    setText(tileRefs.projects.value, String(board.projects))
    setText(tileRefs.projects.sub, board.largestName === ''
      ? ''
      : t('boardLargest', formatBytes(board.largestBytes), board.largestName))
    setText(tileRefs.size.value, formatBytes(board.totalBytes))
    setText(tileRefs.size.sub, t('boardAvgSize', formatBytes(board.averageBytes)))
    // Read the value the diff decided on, never the clock: a second Date.now()
    // here could disagree with the minute that triggered the paint.
    setText(tileRefs.age.value, t('boardAgeDays', board.oldestDays))
    setText(tileRefs.age.sub, board.oldestLabel === ''
      ? ''
      : t('boardAgeRange', board.oldestLabel, board.newestLabel))
    tileRefs.sessions.tile.title = tileRefs.sessions.sub.textContent
    tileRefs.projects.tile.title = tileRefs.projects.sub.textContent
    tileRefs.size.tile.title = tileRefs.size.sub.textContent
    tileRefs.age.tile.title = tileRefs.age.sub.textContent
    setText(centreValue, formatBytes(board.totalBytes))
    setText(centreLabel, t('boardDonutCentre', board.sessions))
    paintDonut(board)
    paintRanking(board)
    paintStrip(board)
  }

  return {
    root,
    update(board) {
      if (board === null || board === undefined) return
      if (lastBoard !== null && sameBoard(lastBoard, board)) return
      lastBoard = board
      paint(board)
    },
    destroy() {
      lastBoard = null
    },
  }
}
