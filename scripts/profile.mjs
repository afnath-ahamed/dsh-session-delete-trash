import { chromium } from '@playwright/test'
import { buildTrashGroups, buildProjectSections, trashSearchFields } from '../src/client/model.js'

import { addSession, cleanup, makeCtx, makeHome, makeService } from '../tests/helpers.mjs'

// Time a disposable session with 250 sidecar files. No installed DSH profile is used.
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
    console.log(label, (performance.now() - start).toFixed(2), 'ms')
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

const browser = await chromium.launch()
try {
  for (const count of [100, 1000, 3000]) {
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
    console.log(count, 'rows (ms)', { model, ...times })
    await page.close()
  }
} finally {
  await browser.close()
}
