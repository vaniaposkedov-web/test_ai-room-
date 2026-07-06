import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
const out = 'verify'
mkdirSync(out, { recursive: true })
const token = process.env.AIROOM_TOKEN

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 2 })
await ctx.addInitScript((tok) => {
  localStorage.setItem('airoom_token', tok)
  const img = (n) => `https://airoom-app.ru/landing/categories/${n}.jpg`
  const now = Date.now()
  localStorage.setItem('airoom_history', JSON.stringify([
    { id: 'a1', toolId: 'tool-6', toolName: 'Белый фон', kind: 'image', image: img('shoes'), liked: false, ts: now - 1000 },
    { id: 'a2', toolId: 'tool-10', toolName: 'Создание логотипа', kind: 'image', image: img('jewelry'),
      images: [img('jewelry'), img('clothing'), img('drinks'), img('electronics')], liked: true, ts: now - 2000 },
    { id: 'a3', toolId: 'tool-1', toolName: 'Инфографика', kind: 'image', liked: false, ts: now - 3000 },
    { id: 'a4', toolId: 'tool-4', toolName: 'GPT-описание', kind: 'text', text: 'Пример SEO-описания: лёгкие кроссовки для города, дышащий материал, амортизация…', liked: false, ts: now - 4000 },
  ]))
  localStorage.setItem('airoom_stats', JSON.stringify({ total: 12, byTool: {}, liked: 1 }))
}, token)
const page = await ctx.newPage()
await page.goto('https://airoom-app.ru/app/profile', { waitUntil: 'load', timeout: 60000 })
await page.waitForTimeout(3500)

// статистика (иконки)
const stats = page.locator('text=Генераций всего').locator('xpath=ancestor::div[contains(@class,"grid")][1]')
await stats.screenshot({ path: `${out}/profile-stats.png` }).catch(() => {})
console.log('shot profile-stats')

// блок «Мои генерации»
const gens = page.locator('text=Мои генерации').locator('xpath=ancestor::div[1]')
await gens.screenshot({ path: `${out}/profile-gens.png` }).catch(() => {})
console.log('shot profile-gens')

// открыть пачку (вторая карточка в Мои генерации)
const cards = page.locator('text=Мои генерации').locator('xpath=ancestor::div[1]').locator('button:has-text("Создание логотипа")')
await cards.first().click().catch(() => {})
await page.waitForTimeout(1200)
await page.screenshot({ path: `${out}/profile-modal.png` })
console.log('shot profile-modal')

await browser.close()
console.log('DONE')
