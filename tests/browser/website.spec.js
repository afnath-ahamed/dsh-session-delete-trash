import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'

test('site demo, release and verification links work in both languages', async ({ page }) => {
  await page.route('https://**/*', route => route.abort())
  await page.goto(pathToFileURL('docs/index.html').href)
  await expect(page.locator('.release')).toHaveAttribute('href', /releases\/latest$/)
  await expect(page.getByText('CI results')).toHaveAttribute('href', /workflows\/ci.yml$/)
  await page.locator('summary').click()
  await expect.poll(() => page.locator('.recording').evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
  for (const lang of ['zh-CN', 'en']) {
    await page.locator('[data-lang="' + lang + '"]').click()
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator('summary')).toContainText(lang === 'en' ? 'Watch' : '演示')
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
})
