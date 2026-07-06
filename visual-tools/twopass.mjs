/* Проверка двухэтапного анализа в Инфографике:
   шаг 1 — общая категория + поле пожеланий; шаг 2 — подробные параметры + доп. поле.
   Требует AIROOM_TOKEN. */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const out = 'verify'
mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN
if (!token) { console.error('AIROOM_TOKEN required'); process.exit(1) }
const here = path.dirname(fileURLToPath(import.meta.url))
const photo = path.resolve(here, '../public/landing/categories/shoes.jpg')

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1600 }, deviceScaleFactor: 1.3 })
await ctx.addInitScript((t) => localStorage.setItem('airoom_token', t), token)
const page = await ctx.newPage()

await page.goto('https://airoom-app.ru/app', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(2200)
await page.click('text=Инфографика').catch(() => {})
await page.waitForTimeout(2500)

// загрузка фото в скрытый input
const input = await page.$('input[type=file]')
await input.setInputFiles(photo)
console.log('uploaded photo, waiting for general detection…')
// ждём появления полей категории/пожеланий (1-й проход)
await page.waitForSelector('text=AI определил категорию', { timeout: 40000 }).catch(() => {})
await page.waitForTimeout(3000)
await page.screenshot({ path: `${out}/twopass-step1.png` })
console.log('shot twopass-step1')

// впишем пожелание
const wishes = await page.$('textarea')
if (wishes) { await wishes.fill('Подчеркни премиальность, целевая аудитория — спортсмены') }

// Далее → 2-й проход (подробные параметры)
await page.click('button:has-text("Далее")').catch(() => {})
console.log('clicked Далее, waiting for detailed analysis…')
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/twopass-step2-loading.png` })
// ждём заполнения характеристик
await page.waitForFunction(() => document.querySelectorAll('input').length > 4, { timeout: 45000 }).catch(() => {})
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}/twopass-step2.png`, fullPage: true })
console.log('shot twopass-step2')

await browser.close()
console.log('DONE')
