import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'

const STYLES = readFileSync(path.resolve('src/client/styles.css'), 'utf8')
const CLIENT = readFileSync(path.resolve('client.js'), 'utf8')

const NOW = Date.now()
const DAY = 86400000
const ENTRIES = [
  { entryId: 'e1', sessionId: 'session-one', title: 'Root one', deletedAt: NOW - 3600000, sizeBytes: 25600, projectKey: 'p1', projectName: 'default-workspace' },
  { entryId: 'e2', sessionId: 'session-two', title: 'Root two', deletedAt: NOW - 10 * DAY, sizeBytes: 23200, projectKey: 'p2', projectName: 'NeuroCore' },
  { entryId: 'e3', sessionId: 'session-three', title: 'Root three', deletedAt: NOW - 40 * DAY, sizeBytes: 23100, projectKey: 'p3', projectName: 'New folder' },
]

/** Boot the real bundle against a stub API and mount the trash page. */
export async function boot(page, { entries = ENTRIES } = {}) {
  const state = { entries, calls: 0 }
  await page.route('**/*', async route => {
    const url = route.request().url()
    // Only the document is served as HTML; every other request on this origin
    // is an API call. `route.fulfill({ json })` is not used for the document
    // because Playwright answers a URL that matches a single `**/*` handler with
    // the first registered response, so one handler must branch on the URL.
    if (url.endsWith('/')) {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><head><style>${STYLES}
          :root{color-scheme:dark;--dsw-alias-label-primary:#e8e8ea;--dsw-alias-label-secondary:#8b8b93;
          --dsw-alias-bg-layer-2:rgba(127,127,127,.08);--dsw-alias-border-l1:rgba(128,128,128,.22);
          --dsw-alias-border-l2:rgba(128,128,128,.32);--dsw-alias-bg-layer-1:rgba(127,127,127,.06);
          --dsw-alias-brand-primary:#4f8ef7;--dsw-alias-state-business-primary:#4f8ef7;}
          html,body{margin:0;background:#14171a;font:13px/1.4 system-ui;color:#e8e8ea;}
          .host{width:1024px;}</style></head>
          <body><div class="host" id="host"><main id="trash-mount"></main></div></body></html>`,
      })
    }
    // Every non-document request is an API call: the stub answers `list` and
    // refuses anything else, so a stray action cannot silently pass as a dump.
    const action = url.slice(url.lastIndexOf('/') + 1).split(/[?#]/)[0]
    if (action === 'list') {
      state.calls += 1
      return route.fulfill({ json: { ok: true, entries: state.entries } })
    }
    return route.fulfill({ json: { ok: false, code: 'not-found', message: 'stub has no ' + action } })
  })
  await page.goto('http://fixture.test/')
  await page.addScriptTag({ path: path.resolve('tests/browser/fixture.js') })
  await page.addScriptTag({ content: CLIENT })
  await page.evaluate(() => window.fixture.attach(document.querySelector('#trash-mount')))
  await page.locator('.sesdel-trash-board').waitFor()
  return state
}

test('the board sits between the page head and the filter row', async ({ page }) => {
  await boot(page)
  const order = await page.evaluate(() => [...document.querySelector('.sesdel-trash-pagebody').children].map(node => node.className))
  expect(order.indexOf('sesdel-trash-board')).toBeGreaterThanOrEqual(0)
  expect(order.indexOf('sesdel-trash-board')).toBeLessThan(order.indexOf('sesdel-trash-toolbar'))
  expect(order.indexOf('sesdel-trash-toolbar')).toBeLessThan(order.indexOf('sesdel-trash-filters'))
  await expect(page.locator('.sesdel-trash-summary')).toHaveCount(0)
  await expect(page.locator('.sesdel-trash-hint')).toHaveCount(0)
  await expect(page.locator('.sesdel-trash-board')).toHaveCount(1)
})

test('there is no refresh control anywhere on the page', async ({ page }) => {
  await boot(page)
  const offenders = await page.evaluate(() => [...document.querySelectorAll('.sesdel-trash-page button, .sesdel-trash-page a, .sesdel-trash-page [role="button"]')]
    .map(node => [node.textContent, node.getAttribute('aria-label'), node.title].join(' '))
    .filter(text => /refresh|reload|update now|re-?sync/i.test(text)))
  expect(offenders).toEqual([])
})

test('the head action states the real session count, never a mount-time zero', async ({ page }) => {
  await boot(page)
  const label = () => page.locator('.sesdel-trash-pageactions button').textContent()
  expect(await label()).toBe('Empty trash (3)')
  // The board and the rows agree with it, so a frozen label cannot hide.
  expect(await page.locator('.sesdel-board-kpi-value').first().textContent()).toBe('3')
  expect(await page.locator('.sesdel-trash-row').count()).toBe(3)
})

test('the head count follows the listing when the trash changes underneath', async ({ page }) => {
  const state = await boot(page)
  const label = () => page.locator('.sesdel-trash-pageactions button').textContent()
  state.entries = ENTRIES.slice(1)
  await page.evaluate(() => window.fixture.pageRoot().refresh())
  await expect(page.locator('.sesdel-trash-pageactions button')).toHaveText('Empty trash (2)')
  state.entries = ENTRIES.slice(0, 1)
  await page.evaluate(() => window.fixture.pageRoot().refresh())
  await expect(page.locator('.sesdel-trash-pageactions button')).toHaveText('Empty trash (1)')
  expect(await label()).toBe('Empty trash (1)')
})

test('the four tiles state distinct facts, not the same total four times', async ({ page }) => {
  await boot(page)
  expect(await page.locator('.sesdel-board-kpi-label').allTextContents())
    .toEqual(['Sessions', 'Projects', 'On-disk size', 'Oldest session'])
  // 25.6 KB + 23.2 KB + 23.1 KB = 71.9 KB of raw bytes; 70.2 KB is the same
  // figure after formatBytes' 1024-based rounding of 25600+23200+23100.
  expect((await page.locator('.sesdel-board-kpi-value').allTextContents()).slice(0, 3)).toEqual(['3', '3', '70.2 KB'])
  const subs = await page.locator('.sesdel-board-kpi-sub').allTextContents()
  expect(subs[1]).toContain('largest')
  expect(subs[2]).toContain('avg')
  expect(subs[3]).toContain('oldest')
})

test('project shares are integers that add up to exactly 100', async ({ page }) => {
  await boot(page)
  const shares = (await page.locator('.sesdel-board-rank-share').allTextContents()).map(text => Number(text.replace('%', '')))
  expect(shares.reduce((sum, share) => sum + share, 0)).toBe(100)
  expect(shares.every(Number.isInteger)).toBe(true)
  await expect(page.locator('.sesdel-board-rank-share').first()).not.toHaveText('33.3%')
})

test('each bar carries its project name and a text equivalent', async ({ page }) => {
  await boot(page)
  const rows = await page.locator('.sesdel-board-rank-row').evaluateAll(nodes => nodes.map(node => ({
    name: node.querySelector('.sesdel-board-rank-name').textContent,
    bar: node.querySelector('.sesdel-board-rank-fill') !== null,
    label: node.querySelector('.sesdel-board-rank-track').getAttribute('aria-label'),
  })))
  expect(rows).toHaveLength(3)
  for (const row of rows) {
    expect(row.bar).toBe(true)
    expect(row.label).toContain(row.name)
    expect(row.label).toMatch(/\d+%/)
  }
})

test('ranking bars scale linearly against the largest project', async ({ page }) => {
  await boot(page)
  const widths = await page.locator('.sesdel-board-rank-fill').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))
  const tracks = await page.locator('.sesdel-board-rank-track').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width))
  expect(widths[0] / tracks[0]).toBeCloseTo(1, 1)
  expect(widths[1] / tracks[1]).toBeCloseTo(23200 / 25580, 1)
})

test('donut slices cover one circle and the centre states the total', async ({ page }) => {
  await boot(page)
  const paint = await page.evaluate(() => {
    const slices = [...document.querySelectorAll('.sesdel-board-donut-slice')]
    return {
      count: slices.length,
      total: slices.reduce((sum, node) => sum + Number(node.getAttribute('stroke-dasharray').split(' ')[0]), 0),
      circumference: 2 * Math.PI * 36,
      centre: document.querySelector('.sesdel-board-donut-value').textContent,
      label: document.querySelector('.sesdel-board-donut-centre').textContent,
    }
  })
  expect(paint.count).toBe(3)
  expect(paint.total).toBeCloseTo(paint.circumference, 0)
  expect(paint.centre).toBe('70.2 KB')
  expect(paint.label).toContain('3 sessions')
})

test('the age strip covers the whole width and names each bucket', async ({ page }) => {
  await boot(page)
  const strip = await page.evaluate(() => ({
    legend: [...document.querySelectorAll('.sesdel-board-strip-chip')].map(node => node.textContent).join(' · '),
    widths: [...document.querySelectorAll('.sesdel-board-strip-seg')].map(node => Number.parseFloat(node.style.width)),
    label: document.querySelector('.sesdel-board-strip-track').getAttribute('aria-label'),
  }))
  expect(strip.widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100, 0)
  expect(strip.legend).toContain('0–7 days')
  expect(strip.legend).toContain('30+ days')
  expect(strip.label).toContain('0–7 days')
})

test('the board never overflows and keeps its split layout at panel width', async ({ page }) => {
  await boot(page)
  const box = await page.locator('.sesdel-trash-board').boundingBox()
  // One KPI row, a two-column chart row and a strip row with its legend chips.
  // The 226 px block it replaces carried a fraction of this data; the ceiling
  // only guards against an accidental wrap or a lost column.
  expect(box.height).toBeLessThanOrEqual(340)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  const split = await page.evaluate(() => getComputedStyle(document.querySelector('.sesdel-board-split')).gridTemplateColumns.split(' ').length)
  expect(split).toBe(2)
})

test('tiles stack two-across without overflow on a narrow panel', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 720 })
  await boot(page)
  await page.evaluate(() => { document.querySelector('.host').style.width = '380px' })
  await page.waitForTimeout(50)
  const columns = await page.evaluate(() => getComputedStyle(document.querySelector('.sesdel-board-kpis')).gridTemplateColumns.split(' ').length)
  expect(columns).toBe(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
})

test('a live poll patches the tiles in place instead of rebuilding the board', async ({ page }) => {
  const state = await boot(page)
  await page.evaluate(() => {
    document.querySelector('.sesdel-board-kpi-value').dataset.marker = 'kept'
    document.querySelector('.sesdel-trash-board').dataset.marker = 'kept'
  })
  state.entries = ENTRIES.slice(1)
  await page.evaluate(() => window.fixture.pageRoot().refresh())
  await expect(page.locator('.sesdel-board-kpi-value').first()).toHaveText('2')
  const kept = await page.evaluate(() => ({
    tile: document.querySelector('.sesdel-board-kpi-value').dataset.marker,
    board: document.querySelector('.sesdel-trash-board').dataset.marker,
  }))
  expect(kept.tile).toBe('kept')
  expect(kept.board).toBe('kept')
})

test('an unchanged poll mutates nothing on the board', async ({ page }) => {
  await boot(page)
  const mutations = await page.evaluate(async () => {
    const board = document.querySelector('.sesdel-trash-board')
    let count = 0
    const observer = new MutationObserver(records => { count += records.length })
    observer.observe(board, { subtree: true, childList: true, attributes: true, characterData: true })
    await window.fixture.pageRoot().refresh()
    await new Promise(resolve => setTimeout(resolve, 120))
    observer.disconnect()
    return count
  })
  expect(mutations).toBe(0)
})

test('the age tile advances on its own when a minute passes, with no listing change', async ({ page }) => {
  // One session deleted 59 minutes ago: crossing the next minute turns its
  // label from "59 min ago" into "1 h ago". The payload never changes.
  const now = Date.now()
  const entries = [
    { entryId: 'e1', sessionId: 'session-one', title: 'Root one', deletedAt: now - 59 * 60000, sizeBytes: 1024, projectKey: 'p1', projectName: 'Alpha' },
  ]
  await boot(page, { entries })
  const sub = page.locator('.sesdel-board-kpi-sub').nth(3)
  const before = await sub.textContent()
  expect(before).toContain('59 min ago')
  // Keep the listing identical and push the clock past the next minute: the
  // page's own re-read must now repaint the time-derived parts of the board.
  const after = await page.evaluate(async () => {
    const realNow = Date.now
    Date.now = () => realNow() + 61000
    try {
      await window.fixture.pageRoot().refresh()
      await new Promise(resolve => setTimeout(resolve, 120))
      return {
        sub: document.querySelectorAll('.sesdel-board-kpi-sub')[3].textContent,
        chips: [...document.querySelectorAll('.sesdel-board-strip-chip')].map(node => node.textContent),
        marker: document.querySelector('.sesdel-board-kpi-value').dataset.marker,
      }
    } finally {
      Date.now = realNow
    }
  })
  expect(after.sub).toContain('1 h ago')
  expect(after.sub).not.toBe(before)
})

test('a poll inside the same minute still mutates nothing on the board', async ({ page }) => {
  await boot(page)
  const mutations = await page.evaluate(async () => {
    const board = document.querySelector('.sesdel-trash-board')
    const realNow = Date.now
    const base = realNow()
    let count = 0
    const observer = new MutationObserver(records => { count += records.length })
    observer.observe(board, { subtree: true, childList: true, attributes: true, characterData: true })
    Date.now = () => base + 1000
    try {
      await window.fixture.pageRoot().refresh()
      await new Promise(resolve => setTimeout(resolve, 120))
    } finally {
      Date.now = realNow
      observer.disconnect()
    }
    return count
  })
  expect(mutations).toBe(0)
})
