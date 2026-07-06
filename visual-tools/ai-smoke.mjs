/* Дымовой тест AI-прокси: генерация через сервер, списание по этапам только при успехе,
   отсутствие утечки провайдера/модели. */
const API = 'https://airoom-app.ru/api'
const J = (o) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) })
const email = `smoke${Date.now()}@mail.ru`

const reg = await (await fetch(API + '/auth/register', J({ email, phone: '+79001112233', password: 'navtest12345', consent: true, name: 'Smoke' }))).json()
if (!reg.devCode) { console.log('register failed:', JSON.stringify(reg)); process.exit(1) }
const conf = await (await fetch(API + '/auth/confirm-email', J({ email, code: reg.devCode }))).json()
const token = conf.token
const auth = (o) => { const r = J(o); r.headers.authorization = 'Bearer ' + token; return r }
console.log('start balance:', conf.user?.balance)

// 1) бесплатный этап (cost 0) — генерит, не списывает
const r1 = await (await fetch(API + '/ai/run', auth({ kind: 'text', toolId: 'tool-4', toolName: 'Тест', opKind: 'text', cost: 0, max_tokens: 20, messages: [{ role: 'system', content: 'Отвечай одним словом.' }, { role: 'user', content: 'Назови цвет неба.' }] }))).json()
console.log('FREE  →', JSON.stringify(r1))

// 2) платный этап (cost 2) — генерит и списывает 2★
const r2 = await (await fetch(API + '/ai/run', auth({ kind: 'text', toolId: 'tool-4', toolName: 'Тест SEO', opKind: 'text', cost: 2, max_tokens: 20, messages: [{ role: 'user', content: 'Скажи слово привет.' }] }))).json()
console.log('PAID  →', JSON.stringify(r2))

// 3) утечка провайдера/модели?
const leak = JSON.stringify({ r1, r2 }).match(/zveno|gemini|mistral|api\.zveno|choices|usage/gi)
console.log('LEAK  →', leak ? leak.join(',') : 'нет')

// 4) баланс после: 25 - 2 = 23
const hist = await (await fetch(API + '/billing/history', { headers: { authorization: 'Bearer ' + token } })).json()
console.log('balance after:', hist.balance, '| operations:', hist.operations?.length)
console.log('clean email:', email)
