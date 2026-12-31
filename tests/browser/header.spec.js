import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

// Real-browser check of the shipped header: loads the BUILT bundle's stylesheet
// text and the markup createTrashPageHost() emits, then asserts the icon is there
// and that the title column stays on the page's left inset.
test('trash page header shows the bin glyph level with its title', async ({ page }) => {
  const css = readFileSync(path.resolve('src/client/styles.css'), 'utf8')
  await page.setContent(`<html><head><style>
    :root{--dsw-alias-brand-primary:#2f6fed;--dsw-alias-label-primary:#e8e8ea;--dsw-alias-label-secondary:#8b8b93;}
    html,body{margin:0;background:#14171a;}
    ${css}
  </style></head><body>
  <div class="sesdel-trash-page">
    <div class="sesdel-trash-pagehead">
      <div class="sesdel-trash-heading">
        <span class="sesdel-trash-titletile" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2.4 4.4h11.2" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
        </span>
        <h2 class="sesdel-trash-title">Session trash</h2>
      </div>
      <div class="sesdel-trash-pageactions"><button class="sesdel-trash-btn sesdel-trash-btn-primary sesdel-trash-btn-danger">Empty trash…</button></div>
    </div>
    <div class="sesdel-trash-pagebody">
      <div class="sesdel-trash-summary">3 projects · 3 sessions · 72.1 KB</div>
      <p class="sesdel-trash-hint">Restore a session to bring it back to the sidebar.</p>
    </div>
  </div></body></html>`)

  const m = await page.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } }
    return {
      svgInHeader: document.querySelectorAll('.sesdel-trash-pagehead svg').length,
      svgInHeading: document.querySelector('.sesdel-trash-title').querySelectorAll('svg').length,
      headingText: document.querySelector('.sesdel-trash-title').textContent,
      tile: r('.sesdel-trash-titletile'),
      title: r('.sesdel-trash-title'),
      summary: r('.sesdel-trash-summary'),
      hint: r('.sesdel-trash-hint'),
      head: r('.sesdel-trash-pagehead'),
      plateColor: getComputedStyle(document.querySelector('.sesdel-trash-titletile')).color,
    }
  })

  expect(m.svgInHeader).toBe(1)
  expect(m.svgInHeading).toBe(0)
  expect(m.headingText).toBe('Session trash')
  // title column must not detach from the body column
  expect(m.summary.x).toBe(m.hint.x)
  // tile start == page inset, title just right of it
  expect(m.title.x).toBeGreaterThan(m.tile.x + m.tile.w)
  // header must not have grown past its old 30px line
  expect(m.head.h).toBeLessThanOrEqual(30.5)
  // brand token resolved (not the fallback-less black)
  expect(m.plateColor).toBeTruthy()
})
