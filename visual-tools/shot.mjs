/* Скриншотер для визуальной итерации по сайту AIROOM.
   Использование:
     node shot.mjs <url> <outDir> <desktop|mobile> <sections|full|view|admin>
   Для /app-страниц (за RequireAuth) — передать токен через env AIROOM_TOKEN. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const url = process.argv[2] || 'https://airoom-app.ru/'
const outDir = process.argv[3] || 'out'
const device = process.argv[4] || 'desktop'
const mode = process.argv[5] || 'sections' // sections | full | view | admin

mkdirSync(outDir, { recursive: true })
const viewport = device === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 }
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport, deviceScaleFactor: device === 'mobile' ? 2 : 1 })

const token = process.env.AIROOM_TOKEN
if (token) await ctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)

const page = await ctx.newPage()
await page.goto(url, { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(2200)

const shot = async (name, el) => {
  if (el) await el.screenshot({ path: `${outDir}/${device}-${name}.png` })
  else await page.screenshot({ path: `${outDir}/${device}-${name}.png`, fullPage: mode === 'full' })
  console.log('shot', name)
}

if (mode === 'admin') {
  await page.fill('input[placeholder="Логин"]', 'admin').catch(() => {})
  await page.fill('input[placeholder="Пароль"]', process.env.ADMIN_PASS || 'airoom2026').catch(() => {})
  await page.click('button:has-text("Войти")').catch(() => {})
  await page.waitForTimeout(3000)
  await shot('panel')
} else if (mode === 'sections') {
  const ids = ['hero', 'step-showcase', 'solutions', 'try-on', 'flip-deck', 'categories', 'pricing', 'faq', 'testimonials', 'contact', 'cta']
  for (const id of ids) {
    const el = await page.$('#' + id)
    if (el) { await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(900); await shot(id, el) }
  }
} else {
  await shot(mode === 'full' ? 'full' : 'view')
}

await browser.close()
console.log('DONE ->', outDir)
