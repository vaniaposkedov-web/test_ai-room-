/* ─────────────────────────────────
   Гейт опроса «Не нравится»: чтобы окно не всплывало каждый раз.
   Показываем опрос, если это первый раз ИЛИ накопилось N нажатий
   с прошлого показа, ИЛИ прошло достаточно времени с прошлого показа.
───────────────────────────────── */
const KEY = 'airoom_feedback_gate'
const EVERY_N = 3                       // не чаще, чем раз в 3 нажатия…
const COOLDOWN_MS = 10 * 60 * 1000      // …но если прошло 10 минут — снова спросим

interface Gate { lastShown: number; sinceShown: number }

const load = (): Gate => {
  try { const g = JSON.parse(localStorage.getItem(KEY) || '{}'); return { lastShown: g.lastShown ?? 0, sinceShown: g.sinceShown ?? 0 } }
  catch { return { lastShown: 0, sinceShown: 0 } }
}
const save = (g: Gate) => { try { localStorage.setItem(KEY, JSON.stringify(g)) } catch { /* ignore */ } }

/** Вызывать при каждом «Не нравится». Возвращает true — показать опрос, false — молча перегенерировать. */
export function shouldAskFeedback(): boolean {
  const g = load()
  const now = Date.now()
  const due = g.lastShown === 0 || g.sinceShown + 1 >= EVERY_N || now - g.lastShown > COOLDOWN_MS
  if (due) { save({ lastShown: now, sinceShown: 0 }); return true }
  save({ lastShown: g.lastShown, sinceShown: g.sinceShown + 1 })
  return false
}
