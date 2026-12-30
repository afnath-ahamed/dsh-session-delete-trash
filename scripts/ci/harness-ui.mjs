import { chromium, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { constants, zstdCompressSync } from 'node:zlib'
import { encodeSegment } from '../../index.js'

// Only used with a fresh temporary home created by real-app-check.
export async function seedWorkspace(home) {
  const id = randomUUID()
  const sessionId = 'session-' + randomUUID()
  const cwd = join(home, 'demo')
  const now = new Date().toISOString()
  await mkdir(cwd)
  await mkdir(join(home, 'storages'), { recursive: true })
  await writeFile(join(home, 'storages', 'workspace.json'), JSON.stringify({
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, defaultWorkspaceId: id, workspaceIds: [id], archivedSessionIds: [], pinnedSessionIds: [] },
    tables: { workspaces: { [id]: {
      path: cwd, title: 'Demo', sessionIds: [sessionId], createdAt: now, updatedAt: now,
    } } },
  }), { flag: 'wx' })

  const project = encodeSegment(cwd.replace(/[\\/:]+/g, '-').replace(/^-+/, '')).slice(0, 251)
  const dir = join(home, 'sessions', '--' + project + '--', sessionId)
  await mkdir(dir, { recursive: true })
  const time = Date.now()
  const header = { type: 'session', version: 4, id: sessionId, createdAt: time, cwd, isSeeded: false, delegationDepth: 0 }
  const events = [
    { type: 'session/end-seed', seq: 0, time, data: {} },
    // Harness hides blank sessions until the first turn starts.
    { type: 'turn/start', seq: 1, time, data: { turn: 1 } },
    { type: 'user/message', seq: 2, surfaceOp: 'append', time, data: {
      id: randomUUID(), role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Sample notes' }],
    } },
    { type: 'turn/end', seq: 3, time, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  const frame = rows => zstdCompressSync(Buffer.from(rows.map(row => JSON.stringify(row)).join('\n') + '\n'),
    { params: { [constants.ZSTD_c_checksumFlag]: 1 } })
  const file = join(dir, 'session.v4.jsonl.zstd')
  await writeFile(file, Buffer.concat([frame([header]), frame(events)]))
  return { sessionId, file }
}

export async function verifyUI(url, { sessionId, file }) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ locale: 'en-US' })
    page.setDefaultTimeout(10000)
    const row = page.locator('[data-row-key="session:' + sessionId + '"]')
    const text = name => page.getByText(name, { exact: true })
    const button = name => page.getByRole('button', { name, exact: true })
    // Keep the packaged test offline, including external README media.
    const localOnly = route => new URL(route.request().url()).origin === new URL(url).origin
      ? route.continue() : route.abort()
    await page.route('**/*', localOnly)
    await page.goto(url, { timeout: 60000 })
    await row.waitFor({ timeout: 30000 })
    await text('Continue').click()
    await text('Get started').waitFor()
    await page.keyboard.press('Escape')
    await text('Get started').waitFor({ state: 'hidden' })
    const openMenu = async () => {
      await row.hover()
      await row.locator('[data-context-menu-trigger]').evaluate(trigger => trigger.click())
    }
    await openMenu()
    await text('Rename').click()
    await text('Rename session').waitFor()
    await page.locator('input:visible').last().fill('Demo notes')
    await button('Rename').click()
    await text('Rename session').waitFor({ state: 'hidden', timeout: 2500 })
    await expect(row).toContainText('Demo notes')
    // Harness may append metadata while closing a live session. Every byte
    // recorded before the move must still be present in its original order.
    let baseline
    const verifyLog = async () => {
      const restored = await readFile(file)
      expect(restored.subarray(0, baseline.length).equals(baseline)).toBe(true)
    }
    const move = async () => {
      await openMenu()
      await text('Move session to trash…').click()
      baseline = await readFile(file)
      await button('Move to trash').click()
      await button('Undo').waitFor()
      await expect(row).toHaveCount(0)
    }
    await move()
    await button('Undo').click()
    await page.getByText(/was restored from the trash/).waitFor()
    await button('Close').click()
    await expect(row).toBeVisible()
    await verifyLog()
    await move()
    await button('Close').click()
    await text('Session trash').click()
    await button('Restore').click()
    await text('Trash is empty').waitFor()
    await expect(row).toBeVisible()
    await verifyLog()
    // Only the generated session in this fresh profile can enter this check.
    await move()
    await button('Close').click()
    await text('Session trash').first().click()
    await button('Delete permanently').click()
    await button('Cancel').click()
    await expect(button('Restore')).toBeVisible()
    await button('Delete permanently').click()
    await page.locator('.sesdel-trash-modal').getByRole('button', { name: 'Delete permanently' }).click()
    await page.getByText(/Permanently deleted 1/).waitFor()
    await button('Close').click()
    await text('Trash is empty').waitFor()
    await expect(row).toHaveCount(0)
    console.log('[real-app] Cancel preserved the entry and confirmed deletion cleared it')
    await text('Plugins').first().click()
    await text('Session Trash').first().click({ timeout: 30000 })
    await text('Overview').filter({ visible: true }).first().click()
    await text('Architecture & Performance').first().waitFor()
    const other = await browser.newPage({
      locale: 'zh-CN', storageState: { cookies: await page.context().cookies(), origins: [] },
    })
    await other.route('**/*', localOnly)
    const zh = name => other.getByText(name, { exact: true }).filter({ visible: true })
    await other.goto(url, { timeout: 60000 })
    await zh('开始使用').first().waitFor()
    await other.keyboard.press('Escape')
    await zh('插件').first().click()
    // The sidebar and the installed plugin have the same Chinese label.
    await zh('会话回收站').nth(1).click({ timeout: 30000 })
    await zh('概述').first().click()
    await zh('架构与性能').first().waitFor()
    console.log('[real-app] English and Chinese Overviews rendered with remote requests blocked')
    console.log('[real-app] Undo and Restore returned the session to the sidebar and preserved the log')
  } finally {
    await browser.close()
  }
}
