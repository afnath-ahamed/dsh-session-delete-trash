import { test, button, expect, move } from './session.js'

test('only valid session targets get a menu action', async ({ page, session }) => {
  expect(await page.evaluate(() => [null, {}, { sessionId: 'x' }].map(window.fixture.menu)))
    .toEqual([[], [], ['Move session to trash…']])
})

test('live locale changes affect menu and dialog', async ({ page, session }) => {
  for (const [lang, label, cancel] of [['zh-CN', '移入回收站…', '取消'], ['en', 'Move session to trash…', 'Cancel']]) {
    expect(await page.evaluate(lang => {
      document.documentElement.lang = lang
      return window.fixture.menu({ sessionId: 'sample-one' })
    }, lang)).toEqual([label])
    await button(page, 'Move').click()
    await button(page, cancel).click()
    await session.verify()
  }
})

test('keyboard focus stays in the dialog and Escape returns it', async ({ page, session }) => {
  const trigger = button(page, 'Move')
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(button(page, 'Move to trash')).toBeEnabled()
  await expect(button(page, 'Cancel')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, 'Move to trash')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(button(page, 'Cancel')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await session.verify()
})

test('long titles stay inside the phone viewport', async ({ page, session }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.evaluate(() => { window.fixture.title = '<img onerror=bad()>' + '会'.repeat(300) })
  await button(page, 'Move').click()
  const dialog = page.getByRole('dialog', { name: 'Move session to trash' })
  await expect(dialog).toContainText('<img onerror=bad()>')
  await expect(dialog.locator('img')).toHaveCount(0)
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
  await button(page, 'Cancel').click()
})

test('disposing and remounting leaves one stylesheet and dialog', async ({ page, session }) => {
  await button(page, 'Move').click()
  await page.evaluate(() => window.fixture.dispose())
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.addScriptTag({ path: 'client.js' })
  await button(page, 'Move').click()
  await expect(page.locator('style[data-plugin="dsh-session-delete-trash"]')).toHaveCount(1)
  await expect(page.getByRole('dialog')).toHaveCount(1)
})

test('session survives reload in trash and filters reset', async ({ page, session }) => {
  await move(page)
  await page.reload()
  await page.addScriptTag({ path: 'client.js' })
  await button(page, 'Trash').click()
  for (const filter of ['Today', 'Last 7 days', 'Older than 30 days', 'Large 1 MB+']) {
    await button(page, filter).click()
    await expect(button(page, 'Restore')).toHaveCount(filter.startsWith('Older') || filter.startsWith('Large') ? 0 : 1)
  }
  await button(page, 'Clear filters').click()
  await expect(button(page, 'Restore')).toBeVisible()
  expect(session.exists()).toBe(false)
})

test('large collections remain searchable by session ID', async ({ page, session }) => {
  const entries = Array.from({ length: 500 }, (_, i) => ({
    entryId: 'entry-' + i, sessionId: 'session-' + i, title: 'Report ' + i,
    deletedAt: Date.now(), sizeBytes: 12, projectKey: 'p', projectName: 'Reports',
  }))
  await page.route('**/list', route => route.fulfill({ json: { ok: true, entries } }))
  await button(page, 'Trash').click()
  await page.getByPlaceholder(/Search by title/).fill('session-499')
  await expect(button(page, 'Restore')).toHaveCount(1)
  await expect(page.getByText('Report 499', { exact: true })).toBeVisible()
})

test('cancel restores the same visible row without layout or text changes', async ({ page, session }) => {
  await move(page)
  await button(page, 'Close').click()
  await button(page, 'Trash').click()
  const row = page.locator('.sesdel-trash-row')
  await page.mouse.move(0, 0)
  const before = await row.screenshot({ animations: 'disabled' })
  await button(page, 'Delete permanently').click()
  await button(page, 'Cancel').click()
  await page.mouse.move(0, 0)
  await page.locator('main').evaluate(() => document.activeElement.blur())
  const after = await row.screenshot({ animations: 'disabled' })
  expect(after.equals(before)).toBe(true)
  expect(await session.entries()).toHaveLength(1)
})

test('custom sort dropdown opens, selects, supports keyboard and closes outside', async ({ page, session }) => {
  void session
  const now = Date.now()
  const entries = [
    { entryId: 'entry-a', sessionId: 'session-alpha', title: 'Alpha', deletedAt: now - 2000, sizeBytes: 1024, projectKey: 'p', projectName: 'Project' },
    { entryId: 'entry-b', sessionId: 'session-beta', title: 'Beta', deletedAt: now - 1000, sizeBytes: 4096, projectKey: 'p', projectName: 'Project' },
  ]
  await page.route('**/list', route => route.fulfill({ json: { ok: true, entries } }))
  await button(page, 'Trash').click()
  const trigger = page.locator('.sesdel-trash-select')
  const menu = page.locator('.sesdel-trash-sortmenu')
  await expect(menu).toBeHidden()
  await trigger.click()
  await expect(menu).toBeVisible()
  await menu.locator('.sesdel-trash-sortopt[data-value="oldest"]').click()
  await expect(menu).toBeHidden()
  await expect(trigger).toHaveValue('oldest')
  await trigger.press('ArrowDown')
  await expect(menu).toBeVisible()
  await trigger.press('ArrowDown')
  await expect(menu).toBeHidden()
  await expect(trigger).toHaveValue('largest')
  await trigger.click()
  await expect(menu).toBeVisible()
  await trigger.press('Escape')
  await expect(menu).toBeHidden()
  await trigger.click()
  await expect(menu).toBeVisible()
  await page.locator('.sesdel-trash-title').click()
  await expect(menu).toBeHidden()
})
