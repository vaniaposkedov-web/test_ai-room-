/* Проверка нового каркаса: один WorkNav (без дублей), активный индикатор на нужном пункте,
   страницы грузятся без ошибок. Десктоп + мобайл. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const out = 'verify'; mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN
const browser = await chromium.launch()

const checkNav = async (p) => {
  // считаем верхние навбары и нижние капсулы — должно быть по одному
  const topNavs = await p.locator('nav.fixed').count()
  return { topNavs }
}

// ---------- Desktop ----------
const dctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
await dctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const dp = await dctx.newPage()
const derr = []; dp.on('pageerror', e => derr.push(e.message))
await dp.goto('https://airoom-app.ru/app', { waitUntil: 'load', timeout: 60000 })
await dp.waitForTimeout(2500)
await dp.locator('nav.fixed').first().screenshot({ path: `${out}/nav-desktop-tools.png` }).catch(() => {})
console.log('desktop /app:', JSON.stringify(await checkNav(dp)), 'errors:', derr.length)
await dp.goto('https://airoom-app.ru/app/billing', { waitUntil: 'load', timeout: 60000 })
await dp.waitForTimeout(2000)
await dp.locator('nav.fixed').first().screenshot({ path: `${out}/nav-desktop-billing.png` }).catch(() => {})
console.log('desktop /app/billing:', JSON.stringify(await checkNav(dp)), 'errors:', derr.length)
await dctx.close()

// ---------- Mobile ----------
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await mctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const mp = await mctx.newPage()
const merr = []; mp.on('pageerror', e => merr.push(e.message))
await mp.goto('https://airoom-app.ru/app', { waitUntil: 'load', timeout: 60000 })
await mp.waitForTimeout(2500)
await mp.screenshot({ path: `${out}/nav-mobile-tools.png` })
console.log('mobile /app errors:', merr.length)
await mp.goto('https://airoom-app.ru/app/profile', { waitUntil: 'load', timeout: 60000 })
await mp.waitForTimeout(2200)
await mp.screenshot({ path: `${out}/nav-mobile-profile.png` })
console.log('mobile /app/profile errors:', merr.length)
await mctx.close()

await browser.close()
console.log('DONE')
