import { chromium } from 'playwright'
const token = process.env.AIROOM_TOKEN
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 1.6 })
await ctx.addInitScript((tok) => {
  localStorage.setItem('airoom_token', tok)
  const img = (n) => `https://airoom-app.ru/landing/categories/${n}.jpg`
  const now = Date.now()
  localStorage.setItem('airoom_history', JSON.stringify([
    { id: 'a2', toolId: 'tool-10', toolName: 'Создание логотипа', kind: 'image', image: img('jewelry'),
      images: [img('jewelry'), img('clothing'), img('drinks'), img('electronics')], liked: true, ts: now },
  ]))
}, token)
const page = await ctx.newPage()
await page.goto('https://airoom-app.ru/app/profile', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(3000)
await page.locator('button:has-text("Создание логотипа")').first().click()
await page.waitForTimeout(1500)
await page.screenshot({ path: 'verify/profile-modal2.png' })
console.log('shot modal')
await browser.close()
