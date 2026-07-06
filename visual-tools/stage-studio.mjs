/* Визуальная проверка поэтапного списания в рабочей области.
   Требует AIROOM_TOKEN (JWT активного пользователя). */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const out = 'verify'
mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN
if (!token) { console.error('AIROOM_TOKEN required'); process.exit(1) }

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1500 }, deviceScaleFactor: 1.4 })
await ctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const page = await ctx.newPage()
const go = async (path) => { await page.goto('https://airoom-app.ru' + path, { waitUntil: 'load', timeout: 60000 }); await page.waitForTimeout(2600) }
const snap = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log('shot', name) }

// 1) Каталог инструментов — суммы этапов на карточках
await go('/app')
await snap('studio-catalog')

// 2) Белый фон (tool-6): кнопка «Убрать фон · N ★» + раскрытая разбивка
await go('/app/whitebg')
const bd = await page.$('text=Стоимость по этапам')
if (bd) { await bd.click(); await page.waitForTimeout(700) }
await snap('studio-whitebg')

// 3) Обычная генерация (tool-7): стоимость × количество вариантов на кнопке
await go('/app/generate')
await snap('studio-generate')

// 4) Инфографика (tool-1): переходим через карточку каталога (нужен s.tool)
await go('/app')
await page.click('text=Инфографика').catch(() => {})
await page.waitForTimeout(2600)
await snap('studio-infographics-step1')

await browser.close()
console.log('DONE')
