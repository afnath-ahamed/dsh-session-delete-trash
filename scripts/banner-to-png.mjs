import { chromium } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'

// Render the editable vector at native resolution. No remote fonts or images.
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const icon = await readFile('icon.svg', 'utf8')
  const logo = await page.evaluate(async svg => {
    const image = new Image()
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    canvas.getContext('2d').drawImage(image, 0, 0, 192, 192)
    return canvas.toDataURL().split(',')[1]
  }, icon)
  await writeFile('docs/logo.png', Buffer.from(logo, 'base64'))
  const source = await readFile('docs/banner.svg', 'utf8')
  await page.setContent(source)
  const bounds = await page.locator('svg > g').last().evaluate(node => node.getBoundingClientRect().right)
  if (bounds > 1220) throw new Error('Banner text exceeds its safe area')
  const images = await page.evaluate(async svg => {
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    if (canvas.width !== 1280 || canvas.height !== 640) throw new Error('Expected 1280 × 640 artwork')
    canvas.getContext('2d').drawImage(img, 0, 0)
    return ['png', 'webp'].map(type => canvas.toDataURL('image/' + type, 0.94).split(',')[1])
  }, source)
  await writeFile('docs/banner.png', Buffer.from(images[0], 'base64'))
  await writeFile('docs/readme-banner.webp', Buffer.from(images[1], 'base64'))
} finally {
  await browser.close()
}
