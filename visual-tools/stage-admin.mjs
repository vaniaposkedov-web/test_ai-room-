/* Проверка админ-блока «Списание звёзд по этапам».
   Логинится в админку (пароль из ADMIN_PASS), открывает раздел «Промты»,
   разворачивает инструмент и снимает блок поэтапной стоимости. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const out = 'verify'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1700 }, deviceScaleFactor: 1.5 })
const page = await ctx.newPage()

await page.goto('https://airoom-app.ru/admin', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(1500)
await page.fill('input[placeholder="Логин"]', 'admin').catch(() => {})
await page.fill('input[placeholder="Пароль"]', process.env.ADMIN_PASS || 'airoom2026').catch(() => {})
await page.click('button:has-text("Войти")').catch(() => {})
await page.waitForTimeout(3500)

// раздел «Промты»
await page.click('button:has-text("Промты")').catch(() => {})
await page.waitForTimeout(1500)

// инструмент tool-1 раскрыт по умолчанию; подстрахуемся кликом по «Инфографика»
const stageHdr = await page.$('text=Списание звёзд по этапам')
if (!stageHdr) { await page.click('button:has-text("Инфографика")').catch(() => {}); await page.waitForTimeout(1200) }

const block = await page.$('text=Списание звёзд по этапам')
if (block) {
  const card = await block.evaluateHandle((el) => el.closest('.rounded-xl') || el.parentElement)
  await block.scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await card.asElement().screenshot({ path: `${out}/admin-stagecost.png` })
  console.log('shot admin-stagecost')
} else {
  await page.screenshot({ path: `${out}/admin-stagecost-full.png`, fullPage: true })
  console.log('block not found — full page shot')
}
await browser.close()
console.log('DONE')
