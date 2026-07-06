import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
mkdirSync('btn', { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3 })
const page = await ctx.newPage()
await page.goto('https://airoom-app.ru/', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(2500)
const grab = async (sel, name) => {
  const el = await page.$(sel)
  if (el) { await el.screenshot({ path: `btn/${name}.png` }); console.log('grabbed', name) }
  else console.log('NOT FOUND', sel)
}
await grab('button:has-text("Попробовать бесплатно")', 'hero-cta')
await grab('button:has-text("Начать проект")', 'header-reg')
// scroll to solutions for its CTA
await page.evaluate(() => document.getElementById('solutions')?.scrollIntoView())
await page.waitForTimeout(1200)
await grab('button:has-text("Обработать своё фото")', 'solutions-cta')
await browser.close()
console.log('DONE')
