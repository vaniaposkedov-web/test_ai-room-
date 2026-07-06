import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
mkdirSync('verify', { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 3 })
const page = await ctx.newPage()
await page.goto('https://airoom-app.ru/', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(2500)
const reg = await page.$('button:has-text("Начать проект")')
if (reg) { await reg.screenshot({ path: 'verify/header-reg.png' }); console.log('shot header-reg') }
const cta = await page.$('button:has-text("Попробовать бесплатно")')
if (cta) { await cta.screenshot({ path: 'verify/hero-cta.png' }); console.log('shot hero-cta') }
// click Hero CTA → should open Register modal (not reload)
if (cta) {
  await cta.click()
  await page.waitForTimeout(1800)
  await page.screenshot({ path: 'verify/after-cta-click.png' })
  const hasReg = await page.$('text=Регистрация') !== null || await page.$('input[placeholder*="mail"]') !== null
  console.log('after click — modal/register present:', hasReg)
}
await browser.close()
console.log('DONE')
