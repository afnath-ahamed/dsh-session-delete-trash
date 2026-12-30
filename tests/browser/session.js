import { test as base, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { API_PREFIX, registerRoutes } from '../../index.js'
import { addSession, cleanup, makeCtx, makeHome, makeService, makeWorkspace, trashEntriesRoot } from '../helpers.mjs'

export const test = base.extend({
  project: [false, { option: true }],
  family: [false, { option: true }],
  session: async ({ page, family, project }, use) => {
    const home = await makeHome()
    try {
      const session = await addSession({ home, id: 'sample-one', cwd: home })
      const original = await readFile(session.logPath)
      const child = family && await addSession({
        home, id: 'sample-child', origin: 'subagent', parentSession: session.snapshot.header.id,
      })
      const activity = new Map()
      const workspaces = project ? [makeWorkspace('demo', ['sample-one'], home)] : []
      const { ctx } = makeCtx({ workspaces, snapshots: family ? [session, child] : [session], activity })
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
      await page.addInitScript({ path: 'tests/browser/fixture.js' })
      await page.goto('http://fixture.test/')
      await page.addScriptTag({ path: 'client.js' })
      await use({
        workspaces,
        activate: (id = session.snapshot.header.id) => activity.set(id, [{ kind: 'turn' }]),
        childExists: () => existsSync(child.logPath),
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

export const button = (page, name) => page.getByRole('button', { name, exact: true })

export { expect }
export async function move(page) {
  await button(page, 'Move').click()
  await button(page, 'Move to trash').click()
  await expect(button(page, 'Undo')).toBeVisible()
}
export async function list(page) {
  await button(page, 'Close').click()
  await button(page, 'Trash').click()
}
