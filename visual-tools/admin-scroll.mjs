/* Проверка прокрутки ленты вкладок стрелками на десктопе. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const out = 'verify'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1.5 })
const page = await ctx.newPage()

await page.goto('https://airoom-app.ru/admin', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(1500)
await page.fill('input[placeholder="Логин"]', 'admin').catch(() => {})
await page.fill('input[placeholder="Пароль"]', process.env.ADMIN_PASS || 'airoom2026').catch(() => {})
await page.click('button:has-text("Войти")').catch(() => {})
await page.waitForTimeout(3500)
await page.click('button:has-text("Промты")').catch(() => {})
await page.waitForTimeout(1500)

const clip = { x: 0, y: 150, width: 1180, height: 220 }
await page.screenshot({ path: `${out}/scroll-start.png`, clip })
console.log('shot scroll-start (right arrow expected)')

// жмём правую стрелку несколько раз
for (let i = 0; i < 4; i++) {
  await page.click('button[aria-label="Прокрутить вправо"]').catch(() => {})
  await page.waitForTimeout(500)
}
await page.screenshot({ path: `${out}/scroll-end.png`, clip })
console.log('shot scroll-end (left arrow + последние вкладки)')

// кликаем последнюю вкладку (Создание логотипа), которая раньше была не видна
await page.click('button:has-text("Создание логотипа")').catch(() => {})
await page.waitForTimeout(1200)
await page.screenshot({ path: `${out}/scroll-logo.png` })
console.log('shot scroll-logo (открыта категория Логотип)')

await browser.close()
console.log('DONE')
