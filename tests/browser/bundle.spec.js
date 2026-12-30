import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'

test('browser bundle registers once with no runtime require shim', async ({ page }) => {
  const source = await readFile(new URL('../../client.js', import.meta.url), 'utf8')
  expect(source).not.toContain('Dynamic require')
  await page.evaluate(() => {
    window.registrations = []
    window.__ModuleLoader__ = { load({ id, factory }) {
      window.registrations.push([id, typeof factory])
    } }
  })
  await page.addScriptTag({ content: source })
  expect(await page.evaluate(() => window.registrations)).toEqual([['dsh-session-delete-trash', 'function']])
})
