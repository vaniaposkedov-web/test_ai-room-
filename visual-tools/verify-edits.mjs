/* Визуальная проверка правок: flip-deck (без «Для дома»), отступ до категорий,
   удалённый блок брендов, iOS-ползунок в billing, стеклянное нижнее меню /app. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const out = 'verify'; mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN
const browser = await chromium.launch()

// ---------- Desktop landing ----------
const dctx = await browser.newContext({ viewport: { width: 1440, height: 1500 }, deviceScaleFactor: 1 })
const dpage = await dctx.newPage()
await dpage.goto('https://airoom-app.ru/', { waitUntil: 'load', timeout: 60000 })
await dpage.waitForTimeout(2200)

const fd = await dpage.$('#flip-deck')
await fd.scrollIntoViewIfNeeded(); await dpage.waitForTimeout(1000)
await fd.screenshot({ path: `${out}/edit-flipdeck.png` })
console.log('shot flipdeck')

const top = await dpage.$eval('#categories', el => el.getBoundingClientRect().top + window.scrollY)
await dpage.evaluate((y) => window.scrollTo(0, y - 820), top)
await dpage.waitForTimeout(900)
await dpage.screenshot({ path: `${out}/edit-gap.png` })
console.log('shot gap')

const ts = await dpage.$('#testimonials')
await ts.scrollIntoViewIfNeeded(); await dpage.waitForTimeout(900)
await ts.screenshot({ path: `${out}/edit-testimonials.png` })
console.log('shot testimonials')
await dctx.close()

// ---------- Desktop billing (ползунок) ----------
const bctx = await browser.newContext({ viewport: { width: 1100, height: 1400 }, deviceScaleFactor: 1.6 })
await bctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const bpage = await bctx.newPage()
await bpage.goto('https://airoom-app.ru/app/billing', { waitUntil: 'load', timeout: 60000 })
await bpage.waitForTimeout(2600)
const block = bpage.locator('text=Своё количество').locator('xpath=ancestor::div[contains(@class,"rounded-3xl")][1]')
await block.scrollIntoViewIfNeeded().catch(() => {})
await bpage.waitForTimeout(500)
await block.screenshot({ path: `${out}/edit-slider.png` }).catch(async () => { await bpage.screenshot({ path: `${out}/edit-slider.png` }) })
console.log('shot slider')
await bctx.close()

// ---------- Mobile /app (стеклянное нижнее меню) ----------
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await mctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const mpage = await mctx.newPage()
await mpage.goto('https://airoom-app.ru/app', { waitUntil: 'load', timeout: 60000 })
await mpage.waitForTimeout(2600)
await mpage.evaluate(() => window.scrollBy(0, 380))
await mpage.waitForTimeout(700)
await mpage.screenshot({ path: `${out}/edit-bottomnav.png` })
console.log('shot bottomnav')
await mctx.close()

await browser.close()
console.log('DONE')
