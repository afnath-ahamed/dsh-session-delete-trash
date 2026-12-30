import { test, button, expect, move, list } from './session.js'

test.beforeEach(async ({ page, session }) => {
  await move(page)
  expect(session.exists()).toBe(false)
  expect(await session.entries()).toHaveLength(1)
})

test('Undo restores the original log', async ({ page, session }) => {
  await button(page, 'Undo').click()
  await expect(page.getByText(/was restored/)).toBeVisible()
  await session.verify()
})

test('search and restore from the trash page', async ({ page, session }) => {
  await list(page)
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
  await list(page)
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
