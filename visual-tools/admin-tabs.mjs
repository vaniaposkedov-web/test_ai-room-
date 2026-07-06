/* Проверка вкладок категорий в админ-разделе «Промты». */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const out = 'verify'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1200 }, deviceScaleFactor: 1.4 })
const page = await ctx.newPage()

await page.goto('https://airoom-app.ru/admin', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(1500)
await page.fill('input[placeholder="Логин"]', 'admin').catch(() => {})
await page.fill('input[placeholder="Пароль"]', process.env.ADMIN_PASS || 'airoom2026').catch(() => {})
await page.click('button:has-text("Войти")').catch(() => {})
await page.waitForTimeout(3500)
await page.click('button:has-text("Промты")').catch(() => {})
await page.waitForTimeout(1500)

// дефолтная вкладка (Инфографика)
await page.screenshot({ path: `${out}/admin-tabs-1.png` })
console.log('shot admin-tabs-1 (Инфографика)')

// переключаем на «ИИ-фотомодель» — должна открыться другая категория
await page.click('button:has-text("ИИ-фотомодель")').catch(() => {})
await page.waitForTimeout(1000)
await page.screenshot({ path: `${out}/admin-tabs-2.png` })
console.log('shot admin-tabs-2 (ИИ-фотомодель)')

await browser.close()
console.log('DONE')
