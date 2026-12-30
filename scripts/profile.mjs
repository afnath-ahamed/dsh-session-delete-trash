import { chromium } from '@playwright/test'
import { buildTrashGroups, buildProjectSections, trashSearchFields } from '../src/client/model.js'

import { addSession, cleanup, makeCtx, makeHome, makeService } from '../tests/helpers.mjs'

// Time a disposable session with 250 sidecar files. No installed DSH profile is used.
const runs = Number(process.env.PROFILE_RUNS || 7)
if (!Number.isInteger(runs) || runs < 3 || runs > 100) throw Error('Use 3 to 100 PROFILE_RUNS')
const samples = new Map()
function record(label, ms) {
  if (!samples.has(label)) samples.set(label, [])
  samples.get(label).push(ms)
}

async function profileStorage() {
  const home = await makeHome()
  try {
    const sessionId = 'session-profile'
    const snapshot = await addSession({ home, id: sessionId,
      extraFiles: Array.from({ length: 250 }, (_, i) => 'sidecar-' + i) })
    const { ctx } = makeCtx({ snapshots: [snapshot] })
    const service = makeService(ctx, home)
    const measure = async (label, run) => {
      const start = performance.now()
      const result = await run()
      record(label, performance.now() - start)
      return result
    }
    try {
      await measure('Initialize fresh store', () => service.init())
      await measure('Inspect and size', () => service.estimate({ sessionId }))
      const moved = await measure('Move', () => service.trashSession({ sessionId }))
      await measure('List', () => service.listTrash())
      await measure('Restore', () => service.restoreEntries({ entryIds: [moved.entries[0].entryId] }))
    } finally {
      service.dispose()
    }
  } finally {
    await cleanup(home)
  }
}

for (let i = 0; i < runs; i++) await profileStorage()
const browser = await chromium.launch()
try {
  async function profileList(count) {
    const entries = Array.from({ length: count }, (_, i) => ({
      sessionId: 's' + i, entryId: 'e' + i, title: 'Notes ' + i,
      projectKey: 'p' + (i % 10), projectName: 'Project ' + (i % 10),
      deletedAt: Date.now() - i, sizeBytes: 2048,
    }))
    const start = performance.now()
    const groups = buildTrashGroups(entries, 'Unknown')
    buildProjectSections(groups, 'newest')
    groups.map(trashSearchFields)
    const model = performance.now() - start
    const nested = entries.slice(0, 250).map((entry, index) => ({
      ...entry, parentSessionId: entries[index - 1]?.sessionId,
    }))
    const familyStart = performance.now()
    const family = buildTrashGroups(nested, 'Unknown')
    if (count <= 1000) record(nested.length + ' nested sessions', performance.now() - familyStart)
    if (family.length !== 1 || family[0].totalSessions !== nested.length) throw Error('Incomplete family')
    const page = await browser.newPage()
    await page.route('**/*', route => route.request().url().endsWith('/list')
      ? route.fulfill({ json: { ok: true, entries } })
      : route.fulfill({ contentType: 'text/html', body: '<button id="move"></button><button id="list"></button><main></main>' }))
    await page.goto('http://fixture.test/')
    for (const path of ['tests/browser/fixture.js', 'client.js']) await page.addScriptTag({ path })
    const times = await page.evaluate(async count => {
      const start = performance.now()
      document.querySelector('#list').click()
      const rows = () => document.querySelectorAll('.sesdel-trash-row').length
      while (rows() !== count) {
        if (performance.now() - start > 15000) throw new Error('Listing did not finish rendering')
        await new Promise(requestAnimationFrame)
      }
      document.body.getBoundingClientRect()
      const ready = performance.now()
      const search = document.querySelector('input[type=search]')
      search.value = 'notes ' + (count - 1)
      search.dispatchEvent(new Event('input', { bubbles: true }))
      document.body.getBoundingClientRect()
      // Include the production search debounce in the user-visible latency.
      while (rows() !== 1) {
        if (performance.now() - ready > 5000) throw new Error('Search did not isolate one session')
        await new Promise(requestAnimationFrame)
      }
      document.body.getBoundingClientRect()
      return { open: ready - start, search: performance.now() - ready }
    }, count)
    for (const [key, ms] of Object.entries({ model, ...times })) record(count + ' rows ' + key, ms)
    await page.close()
  }
  // Measure retained heap after repeated confirmation dialogs on a throwaway page.
  // Report the values without failing CI on hardware-dependent memory totals.
  const page = await browser.newPage()
  await page.setContent('<button id="move"></button><button id="list"></button><main></main>')
  await page.evaluate(() => {
    window.fetch = async () => new Response(JSON.stringify({
      ok: true, targetCount: 1, totalBytes: 1024, totalFiles: 2, descendants: [],
    }))
  })
  for (const path of ['tests/browser/fixture.js', 'client.js']) await page.addScriptTag({ path })
  const session = await page.context().newCDPSession(page)
  let total = 0
  for (const cycles of [5, 50]) {
    await page.evaluate(async cycles => {
      for (let i = 0; i < cycles; i++) {
        document.querySelector('#move').click()
        await new Promise(resolve => setTimeout(resolve, 0))
        const cancel = document.querySelector('.sesdel-trash-footer button')
        if (cancel?.textContent !== 'Cancel') throw Error('Dialog did not load')
        cancel.click()
      }
      if (document.querySelector('[role=dialog]')) throw Error('Dialog still mounted')
    }, cycles)
    await session.send('HeapProfiler.collectGarbage')
    const { usedSize } = await session.send('Runtime.getHeapUsage')
    total += cycles
    console.log('Chromium heap after', total, 'dialogs:', usedSize, 'bytes')
  }
  await page.close()
  for (const count of [100, 1000, 3000]) {
    for (let i = 0; i < runs; i++) await profileList(count)
  }
} finally {
  await browser.close()
}

console.log('Milliseconds, nearest-rank percentiles over', runs, 'runs on', process.platform, process.version)
for (const [label, values] of samples) {
  values.sort((a, b) => a - b)
  const percentile = q => values[Math.ceil(q * values.length) - 1].toFixed(2)
  console.log(label, 'median', percentile(0.5), 'p95', percentile(0.95))
}
