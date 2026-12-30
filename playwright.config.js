import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  projects: ['chromium', 'firefox'].map(browserName => ({ name: browserName, use: { browserName } })),
  workers: 2,
  forbidOnly: !!process.env.CI,
})
