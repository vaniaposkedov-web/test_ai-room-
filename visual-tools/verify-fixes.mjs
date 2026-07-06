/* Проверка правок №2: стеклянная капсула меню + ползунок billing (заливка/кнопка/без скачка). */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const out = 'verify'; mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN
const browser = await chromium.launch()

// ---------- Mobile /app: плавающая стеклянная капсула ----------
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await mctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const mpage = await mctx.newPage()
await mpage.goto('https://airoom-app.ru/app', { waitUntil: 'load', timeout: 60000 })
await mpage.waitForTimeout(2400)
await mpage.evaluate(() => window.scrollBy(0, 420))
await mpage.waitForTimeout(700)
await mpage.screenshot({ path: `${out}/fix-nav-tools.png` })
console.log('shot nav tools')
// другая вкладка — активный пункт «Тарифы»
await mpage.goto('https://airoom-app.ru/app/billing', { waitUntil: 'load', timeout: 60000 })
await mpage.waitForTimeout(2200)
await mpage.evaluate(() => window.scrollBy(0, 300))
await mpage.waitForTimeout(600)
await mpage.screenshot({ path: `${out}/fix-nav-billing.png` })
console.log('shot nav billing')
await mctx.close()

// ---------- Desktop billing: ползунок в разных позициях ----------
const bctx = await browser.newContext({ viewport: { width: 1100, height: 1500 }, deviceScaleFactor: 1.6 })
await bctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const bpage = await bctx.newPage()
await bpage.goto('https://airoom-app.ru/app/billing', { waitUntil: 'load', timeout: 60000 })
await bpage.waitForTimeout(2600)
const block = bpage.locator('text=Своё количество').locator('xpath=ancestor::div[contains(@class,"rounded-3xl")][1]')
const num = bpage.locator('input[type=number]').first()
const shotAt = async (val, name) => {
  await num.fill(String(val)); await num.press('Tab'); await bpage.waitForTimeout(450)
  await block.screenshot({ path: `${out}/${name}.png` })
  console.log('shot', name, val)
}
await shotAt(20, 'fix-slider-min')
await shotAt(1010, 'fix-slider-mid')
await shotAt(2000, 'fix-slider-max')
await shotAt(99999, 'fix-slider-huge')
await bctx.close()

// ---------- Desktop billing: верх страницы при загрузке (скелетон, без скачка) ----------
const lctx = await browser.newContext({ viewport: { width: 1100, height: 1100 }, deviceScaleFactor: 1.4 })
await lctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
// задержим ответ пакетов, чтобы поймать состояние загрузки
await lctx.route('**/billing/packages*', async (route) => { await new Promise((r) => setTimeout(r, 1600)); route.continue() })
const lpage = await lctx.newPage()
await lpage.goto('https://airoom-app.ru/app/billing', { waitUntil: 'commit', timeout: 60000 })
await lpage.waitForTimeout(600)
await lpage.screenshot({ path: `${out}/fix-billing-loading.png` })
console.log('shot billing-loading (skeleton)')
await lpage.waitForTimeout(2200)
await lpage.screenshot({ path: `${out}/fix-billing-loaded.png` })
console.log('shot billing-loaded')
await lctx.close()

await browser.close()
console.log('DONE')
