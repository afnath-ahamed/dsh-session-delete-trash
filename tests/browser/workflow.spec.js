import { test as base, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { API_PREFIX, registerRoutes } from '../../index.js'
import { addSession, cleanup, makeCtx, makeHome, makeService, trashEntriesRoot } from '../helpers.mjs'

const test = base.extend({
  session: async ({ page }, use) => {
    const home = await makeHome()
    try {
      const session = await addSession({ home, id: 'sample-one' })
      const original = await readFile(session.logPath)
      const { ctx } = makeCtx({ snapshots: [session] })
      const service = makeService(ctx, home)
      await service.init()
      const routes = new Map()
      const dispose = registerRoutes({ fetch: { register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      } } }, service)
      await page.route('**/*', async route => {
        const req = route.request()
        const path = new URL(req.url()).pathname
        if (path === '/') return route.fulfill({
          contentType: 'text/html', body: '<button id="move">Move</button><button id="list">Trash</button><main></main>',
        })
        if (!path.startsWith(API_PREFIX + '/') || !routes.has(path)) return route.abort()
        const response = await routes.get(path).fetch(new Request(req.url(), {
          method: req.method(), headers: req.headers(), body: req.postData(),
        }))
        await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() })
      })
      await page.goto('http://fixture.test/')
      await page.addScriptTag({ path: 'tests/browser/fixture.js' })
      await page.addScriptTag({ path: 'client.js' })
      await use({
        exists: () => existsSync(session.logPath),
        entries: () => readdir(trashEntriesRoot(home)),
        verify: async () => expect(await readFile(session.logPath)).toEqual(original),
      })
      await page.close()
      await dispose()
      service.dispose()
    } finally {
      await cleanup(home)
    }
  },
})

const button = (page, name) => page.getByRole('button', { name, exact: true })

test.beforeEach(async ({ page, session }) => {
  await button(page, 'Move').click()
  await button(page, 'Move to trash').click()
  await expect(button(page, 'Undo')).toBeVisible()
  expect(session.exists()).toBe(false)
  expect(await session.entries()).toHaveLength(1)
})

test('Undo restores the original log', async ({ page, session }) => {
  await button(page, 'Undo').click()
  await expect(page.getByText(/was restored/)).toBeVisible()
  await session.verify()
})

test('search and restore from the trash page', async ({ page, session }) => {
  await button(page, 'Close').click()
  await button(page, 'Trash').click()
  await expect(button(page, 'Restore')).toBeVisible()
  const search = page.getByPlaceholder(/Search by title/)
  await search.fill('absent')
  await expect(button(page, 'Restore')).toHaveCount(0)
  await search.fill('notes')
  await button(page, 'Restore').click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await session.verify()
})

test('purge requires confirmation and Cancel preserves the entry', async ({ page, session }) => {
  await button(page, 'Close').click()
  await button(page, 'Trash').click()
  const purge = button(page, 'Delete permanently')
  await purge.click()
  await button(page, 'Cancel').click()
  expect(await session.entries()).toHaveLength(1)
  await purge.click()
  await button(page.locator('.sesdel-trash-modal'), 'Delete permanently').click()
  await expect(page.getByText(/Permanently deleted 1/)).toBeVisible()
  expect(await session.entries()).toEqual([])
  expect(session.exists()).toBe(false)
})
