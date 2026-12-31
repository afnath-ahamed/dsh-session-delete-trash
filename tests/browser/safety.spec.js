import { test, button, expect, list, move } from './session.js'

test('a turn starting after inspection blocks the move', async ({ page, session }) => {
  await button(page, 'Move').click()
  await expect(button(page, 'Move to trash')).toBeEnabled()
  session.activate()
  await button(page, 'Move to trash').click()
  await expect(page.getByRole('alert')).toContainText('still running')
  await session.verify()
  expect(await session.entries()).toEqual([])
})

test.describe('session families', () => {
  test.use({ family: true })
  test('an active child protects the whole family', async ({ page, session }) => {
    await button(page, 'Move').click()
    await expect(button(page, 'Move to trash')).toBeEnabled()
    session.activate('sample-child')
    await button(page, 'Move to trash').click()
    await expect(page.getByRole('alert')).toContainText('subagent')
    expect(session.childExists()).toBe(true)
    await session.verify()
    expect(await session.entries()).toEqual([])
  })
  test('restore all returns both files', async ({ page, session }) => {
    await move(page)
    expect(session.childExists()).toBe(false)
    expect(await session.entries()).toHaveLength(2)
    await list(page)
    await button(page, 'Restore all').click()
    await expect(page.getByText('Trash is empty')).toBeVisible()
    await session.verify()
    expect(session.childExists()).toBe(true)
  })
})

test('empty trash includes filtered entries only after confirmation', async ({ page, session }) => {
  await move(page)
  await list(page)
  await button(page, 'Large 1 MB+').click()
  await expect(page.getByText('No matching sessions')).toBeVisible()
  // The head button names the count it will remove; the dialog keeps the plain label.
  await page.getByRole('button', { name: /^Empty trash \(\d+\)$/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('every session')
  await button(dialog, 'Cancel').click()
  expect(await session.entries()).toHaveLength(1)
  await page.getByRole('button', { name: /^Empty trash \(\d+\)$/ }).click()
  await button(dialog, 'Empty trash…').click()
  await expect(dialog).toContainText('Permanently deleted 1')
  expect(await session.entries()).toEqual([])
})

test('duplicate events submit a single move', async ({ page, session }) => {
  let requests = 0
  page.on('request', req => { if (req.url().endsWith('/delete')) requests++ })
  await button(page, 'Move').click()
  const action = button(page, 'Move to trash')
  await expect(action).toBeEnabled()
  await action.evaluate(node => { node.click(); node.click() })
  await expect(button(page, 'Undo')).toBeVisible()
  expect(requests).toBe(1)
  expect(await session.entries()).toHaveLength(1)
})

test('unreachable host leaves files intact', async ({ page, session }) => {
  await page.route('**/estimate', route => route.abort())
  await button(page, 'Move').click()
  await expect(page.getByRole('alert')).toContainText('unreachable')
  await session.verify()
})

test('briefly busy host retries the same operation', async ({ page, session }) => {
  const ids = []
  await page.route('**/delete', route => {
    ids.push(route.request().postDataJSON().operationId)
    return ids.length === 1 ? route.fulfill({ json: { ok: false, code: 'busy' } }) : route.fallback()
  })
  await move(page)
  expect(ids).toHaveLength(2)
  expect(ids[0]).toBeTruthy()
  expect(ids[1]).toBe(ids[0])
  expect(await session.entries()).toHaveLength(1)
})

test.describe('missing project', () => {
  test.use({ project: true })
  test('recreate and attach requires an explicit choice', async ({ page, session }) => {
    await move(page)
    session.workspaces.pop()
    await list(page)
    await button(page, 'Restore').click()
    const action = button(page, 'Recreate project & attach')
    await expect(action).toBeVisible()
    await session.verify()
    expect(session.workspaces).toHaveLength(0)
    await action.click()
    await expect(page.getByRole('dialog')).toContainText('was recreated')
    expect(session.workspaces[0].sessionIds).toContain('sample-one')
  })
})

test('restore failure leaves the entry available to retry', async ({ page, session }) => {
  await move(page)
  await list(page)
  await page.route('**/restore', route => route.abort(), { times: 1 })
  await button(page, 'Restore').click()
  await expect(page.getByText(/service unreachable/)).toBeVisible()
  expect(await session.entries()).toHaveLength(1)
  await button(page, 'Restore').click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await session.verify()
})
