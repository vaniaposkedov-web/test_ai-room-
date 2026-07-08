/* SQLite-хранилище (файл лежит на сервере в РФ — требование 152-ФЗ о локализации).
   Используется встроенный node:sqlite (Node ≥ 22.5) — без нативных зависимостей.
   Идентичности пользователя: телефон РФ, российская почта, VK ID, MAX. */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync, readFileSync, statSync, copyFileSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'

const DATA_DIR = process.env.DATA_DIR || './data'
mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(path.join(DATA_DIR, 'airoom.db'))

/* ── Медиа генераций — ФАЙЛАМИ на диске, не в БД ──
   base64-картинки раздували SQLite (сотни МБ). Теперь в колонках operations хранится
   маркер "file:<имя>", сами байты — в data/media/. Старые base64-записи читаются как раньше. */
export const MEDIA_DIR = path.join(DATA_DIR, 'media')
mkdirSync(MEDIA_DIR, { recursive: true })
const MEDIA_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
/** data:-URL → файл на диске, возвращает маркер "file:<имя>" (не-URL значения возвращаются как есть). */
export function saveMediaFile(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl ?? null
  try {
    const m = /^data:(image\/[a-z+]+);base64,(.+)$/s.exec(dataUrl)
    if (!m) return null
    const name = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}.${MEDIA_EXT[m[1]] || 'bin'}`
    writeFileSync(path.join(MEDIA_DIR, name), Buffer.from(m[2], 'base64'))
    return `file:${name}`
  } catch { return null }
}
/** маркер "file:<имя>" → data:-URL (для админ-витрины); base64-legacy отдаётся как есть. */
export function loadMediaValue(v) {
  if (typeof v !== 'string' || !v.startsWith('file:')) return v ?? null
  const name = v.slice(5)
  if (!/^[\w.-]+$/.test(name)) return null // защита от обхода пути
  try {
    const buf = readFileSync(path.join(MEDIA_DIR, name))
    const ext = name.split('.').pop()
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
    return `data:${mime};base64,${buf.toString('base64')}`
  } catch { return null }
}
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA busy_timeout = 5000;')    // конкурентные записи не падают SQLITE_BUSY, а ждут до 5 с
db.exec('PRAGMA synchronous = NORMAL;')   // штатный режим для WAL: быстрее, без потери целостности

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  phone         TEXT UNIQUE,                 -- 79XXXXXXXXX (может отсутствовать у входа через VK/MAX)
  email         TEXT UNIQUE,                 -- только российские домены
  vk_id         TEXT UNIQUE,
  max_id        TEXT UNIQUE,
  name          TEXT NOT NULL DEFAULT '',
  balance       INTEGER NOT NULL DEFAULT 25, -- приветственные звёзды
  status        TEXT NOT NULL DEFAULT 'active',
  token_version INTEGER NOT NULL DEFAULT 0,  -- инвалидация всех сессий (logout-all)
  consent_at    INTEGER,                     -- момент согласия на обработку ПД (152-ФЗ)
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS sms_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  phone       TEXT NOT NULL,
  status      TEXT NOT NULL,
  provider_id TEXT,
  created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  stars      INTEGER NOT NULL,           -- сколько звёзд зачисляется (с бонусом)
  rub        REAL NOT NULL,
  method     TEXT NOT NULL,              -- ЮKassa / Тест / Вручную
  status     TEXT NOT NULL,              -- Успешно / Ожидание / Отменён
  yk_id      TEXT,                       -- id платежа в ЮKassa
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS leads (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL DEFAULT '',
  contact    TEXT NOT NULL,
  message    TEXT NOT NULL DEFAULT '',
  plan       TEXT,                        -- интересующий тариф (если из прайсинга)
  status     TEXT NOT NULL DEFAULT 'new', -- new / done
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS config (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,               -- JSON
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS operations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  tool_id    TEXT,
  tool_name  TEXT,
  kind       TEXT,
  cost       INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'Успешно',
  created_at INTEGER NOT NULL
);
-- учёт обращений к нейросети и РЕАЛЬНОЙ себестоимости (₽, списанной у провайдера)
CREATE TABLE IF NOT EXISTS ai_calls (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER,
  tool_id           TEXT,
  stage_id          TEXT,
  kind              TEXT,
  model             TEXT,                       -- конкретная модель провайдера (для учёта по модели)
  prompt_tokens     INTEGER,
  completion_tokens INTEGER,
  zveno_rub         REAL,
  created_at        INTEGER NOT NULL
);
-- журнал ошибок и проблем для админ-вкладки «Ошибки» (по категориям/этапам)
CREATE TABLE IF NOT EXISTS errors (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  scope      TEXT,                         -- категория/инструмент (tool_id) или '-'
  stage      TEXT,                         -- этап: detect / detail / generate / upload / ...
  kind       TEXT,                         -- vision / text / image / client / upstream
  message    TEXT NOT NULL,
  detail     TEXT,
  user_id    INTEGER,
  created_at INTEGER NOT NULL
);
`)

/* ── миграции старых схем ── */
const userCols = db.prepare(`SELECT name FROM pragma_table_info('users')`).all().map((c) => c.name)
if (!userCols.includes('email')) {
  // первая версия: phone NOT NULL и без соц-идентичностей — пересобираем таблицу
  db.exec(`
    BEGIN;
    CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT UNIQUE, email TEXT UNIQUE, vk_id TEXT UNIQUE, max_id TEXT UNIQUE,
      name TEXT NOT NULL DEFAULT '', balance INTEGER NOT NULL DEFAULT 25,
      status TEXT NOT NULL DEFAULT 'active', token_version INTEGER NOT NULL DEFAULT 0,
      consent_at INTEGER, created_at INTEGER NOT NULL, last_login_at INTEGER
    );
    INSERT INTO users_new (id, phone, name, balance, status, token_version, consent_at, created_at, last_login_at)
      SELECT id, phone, name, balance, status, token_version, consent_at, created_at, last_login_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    COMMIT;
  `)
}
const otpCols = db.prepare(`SELECT name FROM pragma_table_info('otp')`).all().map((c) => c.name)
if (otpCols.includes('phone')) db.exec('DROP TABLE otp') // коды одноразовые — пересоздание безопасно
db.exec(`
CREATE TABLE IF NOT EXISTS otp (
  dest              TEXT PRIMARY KEY,        -- email получателя кода
  purpose           TEXT NOT NULL DEFAULT 'reg', -- reg = подтверждение почты, rst = сброс пароля
  code_hash         TEXT NOT NULL,
  expires_at        INTEGER NOT NULL,
  attempts          INTEGER NOT NULL DEFAULT 0,
  last_sent_at      INTEGER NOT NULL,
  send_count        INTEGER NOT NULL DEFAULT 1,
  send_window_start INTEGER NOT NULL
);
`)
const otpCols2 = db.prepare(`SELECT name FROM pragma_table_info('otp')`).all().map((c) => c.name)
if (!otpCols2.includes('purpose')) db.exec(`ALTER TABLE otp ADD COLUMN purpose TEXT NOT NULL DEFAULT 'reg'`)

/* пароль и флаг подтверждённой почты */
const userCols2 = db.prepare(`SELECT name FROM pragma_table_info('users')`).all().map((c) => c.name)
if (!userCols2.includes('password_hash')) db.exec(`ALTER TABLE users ADD COLUMN password_hash TEXT`)
if (!userCols2.includes('email_verified')) db.exec(`ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0`)

/* модель нейросети в журнале вызовов — для учёта токенов/₽ по конкретной модели */
const aiCallCols = db.prepare(`SELECT name FROM pragma_table_info('ai_calls')`).all().map((c) => c.name)
if (!aiCallCols.includes('model')) db.exec(`ALTER TABLE ai_calls ADD COLUMN model TEXT`)
/* флаг бесплатного вызова (cost 0) — для подсчёта дневного ₽-бюджета антифрода */
if (!db.prepare(`SELECT name FROM pragma_table_info('ai_calls')`).all().some((c) => c.name === 'is_free')) db.exec(`ALTER TABLE ai_calls ADD COLUMN is_free INTEGER NOT NULL DEFAULT 0`)

/* ── видео-генерация (tool-5): асинхронные задачи Zveno /v1/videos ── */
db.exec(`
CREATE TABLE IF NOT EXISTS video_jobs (
  id         TEXT PRIMARY KEY,              -- id задачи Zveno (vj_…)
  user_id    INTEGER NOT NULL,
  tool_id    TEXT,
  model      TEXT,
  prompt     TEXT,
  duration   INTEGER,
  aspect     TEXT,
  cost       INTEGER NOT NULL,              -- цена для пользователя, ★ (фиксируется при сабмите)
  status     TEXT NOT NULL DEFAULT 'pending',
  charged    INTEGER NOT NULL DEFAULT 0,    -- звёзды списаны (идемпотентность)
  cost_rub   REAL,                          -- реальная себестоимость Zveno (usage.cost)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_jobs_user ON video_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_operations_user ON operations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operations_created ON operations(created_at);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_calls_created ON ai_calls(created_at);
`)
export const insertVideoJob = db.prepare('INSERT INTO video_jobs (id, user_id, tool_id, model, prompt, duration, aspect, cost, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
export const getVideoJob = db.prepare('SELECT * FROM video_jobs WHERE id = ?')
export const updateVideoJob = db.prepare('UPDATE video_jobs SET status = ?, cost_rub = COALESCE(?, cost_rub), charged = ? WHERE id = ?')

/* ── антифрод бесплатных AI-вызовов: дневные счётчики + страйки/карантин ── */
db.exec(`
CREATE TABLE IF NOT EXISTS free_usage (
  user_id INTEGER NOT NULL,
  day     TEXT NOT NULL,                -- YYYY-MM-DD (серверное время)
  calls   INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS free_strikes (
  user_id           INTEGER PRIMARY KEY,
  strikes           INTEGER NOT NULL DEFAULT 0,
  window_start      INTEGER NOT NULL DEFAULT 0,  -- начало окна подсчёта страйков
  last_strike_day   TEXT,                        -- чтобы страйк начислялся не чаще 1 раза в день
  quarantined_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS free_stage_usage (
  user_id INTEGER NOT NULL,
  day     TEXT NOT NULL,
  stage   TEXT NOT NULL,                 -- stageId бесплатного вызова (options, idea, …)
  calls   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, stage)
);
-- Ход промтов (временная отладочная витрина в админке): что ушло нейросети и что вернулось
CREATE TABLE IF NOT EXISTS prompt_trace (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER,
  tool_id     TEXT,
  stage_id    TEXT,
  kind        TEXT,                      -- text / vision / image
  model       TEXT,
  req_system  TEXT,                      -- system-промт запроса
  req_user    TEXT,                      -- текст user-сообщений (без base64 картинок)
  req_images  INTEGER NOT NULL DEFAULT 0,-- сколько изображений приложено
  resp_text   TEXT,                      -- текстовый ответ модели
  resp_image  INTEGER NOT NULL DEFAULT 0,-- 1 = ответ содержит изображение
  ptok        INTEGER, ctok INTEGER,     -- токены запроса/ответа
  ms          INTEGER,                   -- длительность вызова, мс
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prompt_trace_tool ON prompt_trace(tool_id, id DESC);
`)

/* публичный 9–10-значный ID пользователя (для админки/поддержки, выдаётся при регистрации) */
const userCols3 = db.prepare(`SELECT name FROM pragma_table_info('users')`).all().map((c) => c.name)
if (!userCols3.includes('public_id')) db.exec(`ALTER TABLE users ADD COLUMN public_id TEXT`)
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_id ON users(public_id)`)

/* расширенный журнал операций: PID, промпт, параметры, исходные фото и результат (base64) */
const opCols = db.prepare(`SELECT name FROM pragma_table_info('operations')`).all().map((c) => c.name)
for (const [col, ddl] of [['pid', 'pid TEXT'], ['prompt', 'prompt TEXT'], ['params', 'params TEXT'], ['src_images', 'src_images TEXT'], ['result_image', 'result_image TEXT']])
  if (!opCols.includes(col)) db.exec(`ALTER TABLE operations ADD COLUMN ${ddl}`)

/* генерация уникального публичного ID + бэкфилл существующих пользователей */
const findPublicId = db.prepare('SELECT id FROM users WHERE public_id = ?')
export function genPublicId() {
  for (let i = 0; i < 50; i++) {
    const id = String(Math.floor(1_000_000_000 + Math.random() * 9_000_000_000)) // ровно 10 цифр, без ведущего нуля
    if (!findPublicId.get(id)) return id
  }
  return String(Date.now()).slice(-10)
}
const usersNoPid = db.prepare('SELECT id FROM users WHERE public_id IS NULL').all()
if (usersNoPid.length) {
  const setPid = db.prepare('UPDATE users SET public_id = ? WHERE id = ?')
  for (const u of usersNoPid) setPid.run(genPublicId(), u.id)
}

/* заявки: привязка к пользователю (для показа статуса в профиле) + ответ админа */
const leadCols = db.prepare(`SELECT name FROM pragma_table_info('leads')`).all().map((c) => c.name)
for (const [col, ddl] of [['user_id', 'user_id INTEGER'], ['response', 'response TEXT'], ['responded_at', 'responded_at INTEGER']])
  if (!leadCols.includes(col)) db.exec(`ALTER TABLE leads ADD COLUMN ${ddl}`)

/* назначение платежа (пополнение / подписка) — для активации подписки после оплаты */
const payCols = db.prepare(`SELECT name FROM pragma_table_info('payments')`).all().map((c) => c.name)
if (!payCols.includes('purpose')) db.exec(`ALTER TABLE payments ADD COLUMN purpose TEXT`)

/* ── подписка «Для организаций»: планы + подписки (лимит расходов в ★ на месяц) ── */
db.exec(`
CREATE TABLE IF NOT EXISTS org_plans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  price_rub   INTEGER NOT NULL,             -- ₽ за месяц
  stars_limit INTEGER NOT NULL,             -- лимит расходов, ★ на период
  discount    INTEGER NOT NULL DEFAULT 0,   -- маркетинговая скидка, % (бейдж)
  features    TEXT,                         -- JSON массив строк
  active      INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  plan_id     INTEGER NOT NULL,
  status      TEXT NOT NULL DEFAULT 'active', -- active | cancelled (до конца периода) | expired
  spent_stars INTEGER NOT NULL DEFAULT 0,
  starts_at   INTEGER NOT NULL,
  ends_at     INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
`)
/* индивидуальные параметры подписки (переопределяют план; для персональных договорённостей) */
const subCols = db.prepare(`SELECT name FROM pragma_table_info('subscriptions')`).all().map((c) => c.name)
for (const [col, ddl] of [['custom_name', 'custom_name TEXT'], ['custom_price', 'custom_price INTEGER'], ['custom_limit', 'custom_limit INTEGER'], ['custom_discount', 'custom_discount INTEGER']])
  if (!subCols.includes(col)) db.exec(`ALTER TABLE subscriptions ADD COLUMN ${ddl}`)

/* стартовые планы (редактируются в админке) */
if (db.prepare('SELECT COUNT(*) AS n FROM org_plans').get().n === 0) {
  const seed = db.prepare('INSERT INTO org_plans (name, price_rub, stars_limit, discount, features, active, sort, created_at) VALUES (?,?,?,?,?,1,?,?)')
  const now = Date.now()
  seed.run('Старт', 2900, 4000, 28, JSON.stringify(['4 000 ★ в месяц', 'Все инструменты и чат', 'Поддержка в рабочие часы']), 1, now)
  seed.run('Команда', 9900, 18000, 45, JSON.stringify(['18 000 ★ в месяц', 'Все инструменты и чат', 'Приоритетная поддержка']), 2, now)
  seed.run('Бизнес', 24900, 55000, 55, JSON.stringify(['55 000 ★ в месяц', 'Все инструменты и чат', 'Персональный менеджер']), 3, now)
}

/* ── чаты (инструмент «Чат с ИИ»): сессии + история сообщений ── */
db.exec(`
CREATE TABLE IF NOT EXISTS chats (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  model        TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT 'Новый чат',
  context_data TEXT,                          -- JSON: этап/контекст карточки (для будущего флоу)
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    INTEGER NOT NULL,
  role       TEXT NOT NULL,                   -- user / assistant / system
  content    TEXT NOT NULL DEFAULT '',
  images     TEXT,                            -- JSON массив data-URL (вложения пользователя)
  tokens     INTEGER,                         -- суммарно токенов (для assistant)
  cost_stars INTEGER,                         -- списано звёзд за это сообщение
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_chat ON chat_messages(chat_id);
`)

/* ── users ── */
export const findUserByPhone = db.prepare('SELECT * FROM users WHERE phone = ?')
export const findUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?')
export const findUserByVk = db.prepare('SELECT * FROM users WHERE vk_id = ?')
export const findUserByMax = db.prepare('SELECT * FROM users WHERE max_id = ?')
export const findUserById = db.prepare('SELECT * FROM users WHERE id = ?')
const insertUserStmt = db.prepare(`
  INSERT INTO users (phone, email, vk_id, max_id, name, password_hash, email_verified, public_id, consent_at, created_at, last_login_at)
  VALUES (@phone, @email, @vk_id, @max_id, @name, @password_hash, @email_verified, @public_id, @consent_at, @now, @now)
`)
/* присваивает уникальный публичный 10-значный ID; сигнатура .run(fields) — как у prepared-стейтмента */
export const insertUser = { run: (fields) => insertUserStmt.run({ ...fields, public_id: genPublicId() }) }
export const touchLogin = db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?')
export const updateName = db.prepare('UPDATE users SET name = ? WHERE id = ?')
export const setEmailVerified = db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?')
export const setPassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
export const attachEmail = db.prepare('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?')
export const updatePhone = db.prepare('UPDATE users SET phone = ? WHERE id = ?')
export const updatePendingUser = db.prepare('UPDATE users SET name = ?, phone = ?, password_hash = ? WHERE id = ?')
export const fillPhone = db.prepare('UPDATE users SET phone = COALESCE(phone, ?) WHERE id = ?')
export const fillEmail = db.prepare('UPDATE users SET email = COALESCE(email, ?) WHERE id = ?')
export const bumpTokenVersion = db.prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?')
export const listUsers = db.prepare('SELECT id, public_id, phone, email, vk_id, max_id, name, balance, status, consent_at, created_at, last_login_at FROM users ORDER BY created_at DESC LIMIT ? OFFSET ?')
export const countUsers = db.prepare('SELECT COUNT(*) AS n FROM users')

/* ── otp ── */
export const getOtp = db.prepare('SELECT * FROM otp WHERE dest = ?')
export const upsertOtp = db.prepare(`
  INSERT INTO otp (dest, purpose, code_hash, expires_at, attempts, last_sent_at, send_count, send_window_start)
  VALUES (@dest, @purpose, @code_hash, @expires_at, 0, @now, @send_count, @send_window_start)
  ON CONFLICT(dest) DO UPDATE SET
    purpose = @purpose, code_hash = @code_hash, expires_at = @expires_at, attempts = 0,
    last_sent_at = @now, send_count = @send_count, send_window_start = @send_window_start
`)
export const bumpOtpAttempts = db.prepare('UPDATE otp SET attempts = attempts + 1 WHERE dest = ?')
export const deleteOtp = db.prepare('DELETE FROM otp WHERE dest = ?')

/* ── sms_log ── */
export const logSms = db.prepare('INSERT INTO sms_log (phone, status, provider_id, created_at) VALUES (?, ?, ?, ?)')

/* ── биллинг ── */
export const addBalance = db.prepare('UPDATE users SET balance = balance + ? WHERE id = ?')
/** Транзакция: несколько записей атомарно (зачисление платежа = статус + баланс одним куском). */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
}
// атомарное списание: пройдёт только при достаточном балансе
export const deductBalance = db.prepare('UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ?')
export const insertPayment = db.prepare('INSERT INTO payments (user_id, stars, rub, method, status, yk_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
export const insertPaymentPurpose = db.prepare('INSERT INTO payments (user_id, stars, rub, method, status, yk_id, purpose, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
export const updatePaymentStatus = db.prepare('UPDATE payments SET status = ? WHERE id = ?')
export const findPaymentByYk = db.prepare('SELECT * FROM payments WHERE yk_id = ?')
export const findPaymentById = db.prepare('SELECT * FROM payments WHERE id = ?')
export const listPayments = db.prepare('SELECT id, stars, rub, method, status, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
export const insertOperation = db.prepare(`
  INSERT INTO operations (user_id, pid, tool_id, tool_name, kind, cost, status, prompt, params, src_images, result_image, created_at)
  VALUES (@user_id, @pid, @tool_id, @tool_name, @kind, @cost, @status, @prompt, @params, @src_images, @result_image, @created_at)
`)
export const listOperations = db.prepare('SELECT id, pid, tool_id, tool_name, kind, cost, status, created_at FROM operations WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
/* пагинация для профиля: списания БЕЗ сообщений чата (tool-11) + постраничные платежи */
export const listUserOpsPage = db.prepare("SELECT id, tool_id, tool_name, kind, cost, status, created_at FROM operations WHERE user_id = ? AND COALESCE(tool_id, '') != 'tool-11' ORDER BY created_at DESC LIMIT ? OFFSET ?")
export const countUserOpsNonChat = db.prepare("SELECT COUNT(*) AS n FROM operations WHERE user_id = ? AND COALESCE(tool_id, '') != 'tool-11'")
/* история пополнений в профиле: только реально ЗАЧИСЛЕННЫЕ платежи — брошенные
   инвойсы «Ожидание» (нажал «оплатить» и ушёл) пользователю не показываем,
   иначе история выглядит как куча пополнений, которых не было. Админ-«Финансы» видит всё. */
export const listUserPaymentsPage = db.prepare("SELECT id, stars, rub, method, status, created_at FROM payments WHERE user_id = ? AND status = 'Успешно' ORDER BY created_at DESC LIMIT ? OFFSET ?")
export const countUserPayments = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE user_id = ? AND status = 'Успешно'")
export const countOperations = db.prepare('SELECT COUNT(*) AS n FROM operations WHERE user_id = ?')

/* ── чаты ── */
export const insertChat = db.prepare('INSERT INTO chats (user_id, model, title, context_data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
export const listChats = db.prepare('SELECT id, model, title, updated_at, created_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100')
export const getChat = db.prepare('SELECT * FROM chats WHERE id = ? AND user_id = ?')
export const renameChat = db.prepare('UPDATE chats SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
export const setChatModel = db.prepare('UPDATE chats SET model = ?, updated_at = ? WHERE id = ? AND user_id = ?')
export const touchChat = db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?')
export const deleteChat = db.prepare('DELETE FROM chats WHERE id = ? AND user_id = ?')
export const insertChatMsg = db.prepare('INSERT INTO chat_messages (chat_id, role, content, images, tokens, cost_stars, created_at) VALUES (@chat_id, @role, @content, @images, @tokens, @cost_stars, @created_at)')
export const listChatMsgs = db.prepare('SELECT id, role, content, images, tokens, cost_stars, created_at FROM chat_messages WHERE chat_id = ? ORDER BY id ASC LIMIT 500')
export const deleteChatMsgs = db.prepare('DELETE FROM chat_messages WHERE chat_id = ?')
export const countChats = db.prepare('SELECT COUNT(*) AS n FROM chats WHERE user_id = ?')

/* ── админ-просмотр переписок: сводка по пользователям / чаты пользователя / любой чат ── */
export const chatUsersSummary = db.prepare(`
  SELECT c.user_id, u.public_id AS user_public_id, u.name AS user_name, u.email AS user_email,
         COUNT(DISTINCT c.id) AS chats, COUNT(m.id) AS messages,
         COALESCE(SUM(m.cost_stars), 0) AS stars, MAX(c.updated_at) AS last_at
  FROM chats c LEFT JOIN chat_messages m ON m.chat_id = c.id LEFT JOIN users u ON u.id = c.user_id
  GROUP BY c.user_id ORDER BY last_at DESC LIMIT 200
`)
export const listUserChatsAdmin = db.prepare(`
  SELECT c.id, c.model, c.title, c.created_at, c.updated_at,
         (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_id = c.id) AS messages,
         (SELECT COALESCE(SUM(cost_stars), 0) FROM chat_messages m WHERE m.chat_id = c.id) AS stars
  FROM chats c WHERE c.user_id = ? ORDER BY c.updated_at DESC LIMIT 100
`)
export const getChatAny = db.prepare('SELECT * FROM chats WHERE id = ?')

/* ── антифрод бесплатных вызовов ── */
export const dayKey = (ts = Date.now()) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const getFreeUsageStmt = db.prepare('SELECT calls, last_at FROM free_usage WHERE user_id = ? AND day = ?')
const bumpFreeUsageStmt = db.prepare(`
  INSERT INTO free_usage (user_id, day, calls, last_at) VALUES (?, ?, 1, ?)
  ON CONFLICT(user_id, day) DO UPDATE SET calls = calls + 1, last_at = excluded.last_at
`)
export const getFreeUsage = (userId) => getFreeUsageStmt.get(userId, dayKey()) || { calls: 0, last_at: 0 }
export const bumpFreeUsage = (userId) => bumpFreeUsageStmt.run(userId, dayKey(), Date.now())
/* дневной счётчик по конкретной стадии (options и т.п.) — переживает перезаход и рестарт */
const getFreeStageStmt = db.prepare('SELECT calls FROM free_stage_usage WHERE user_id = ? AND day = ? AND stage = ?')
const bumpFreeStageStmt = db.prepare(`
  INSERT INTO free_stage_usage (user_id, day, stage, calls) VALUES (?, ?, ?, 1)
  ON CONFLICT(user_id, day, stage) DO UPDATE SET calls = calls + 1
`)
export const getFreeStageUsage = (userId, stage) => (getFreeStageStmt.get(userId, dayKey(), stage) || { calls: 0 }).calls
export const bumpFreeStageUsage = (userId, stage) => bumpFreeStageStmt.run(userId, dayKey(), stage)

/* ── ход промтов: последние N вызовов нейросети с полным текстом запроса/ответа ── */
const TRACE_KEEP = 1000
const insertTraceStmt = db.prepare(`
  INSERT INTO prompt_trace (user_id, tool_id, stage_id, kind, model, req_system, req_user, req_images, resp_text, resp_image, ptok, ctok, ms, created_at)
  VALUES (@user_id, @tool_id, @stage_id, @kind, @model, @req_system, @req_user, @req_images, @resp_text, @resp_image, @ptok, @ctok, @ms, @created_at)
`)
const trimTraceStmt = db.prepare(`DELETE FROM prompt_trace WHERE id <= (SELECT id FROM prompt_trace ORDER BY id DESC LIMIT 1 OFFSET ${TRACE_KEEP})`)
export const insertPromptTrace = (row) => { insertTraceStmt.run(row); trimTraceStmt.run() }
const listTraceAllStmt = db.prepare(`
  SELECT p.*, u.name AS user_name, u.email AS user_email, u.public_id AS user_public_id
  FROM prompt_trace p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT ?
`)
const listTraceToolStmt = db.prepare(`
  SELECT p.*, u.name AS user_name, u.email AS user_email, u.public_id AS user_public_id
  FROM prompt_trace p LEFT JOIN users u ON u.id = p.user_id WHERE p.tool_id = ? ORDER BY p.id DESC LIMIT ?
`)
export const listPromptTrace = (toolId, limit = 100) =>
  toolId ? listTraceToolStmt.all(toolId, limit) : listTraceAllStmt.all(limit)
export const topFreeToday = db.prepare(`
  SELECT f.user_id, f.calls, f.last_at, u.public_id AS user_public_id, u.name AS user_name, u.email AS user_email
  FROM free_usage f LEFT JOIN users u ON u.id = f.user_id WHERE f.day = ? ORDER BY f.calls DESC LIMIT 15
`)
const getStrikesStmt = db.prepare('SELECT * FROM free_strikes WHERE user_id = ?')
const upsertStrikesStmt = db.prepare(`
  INSERT INTO free_strikes (user_id, strikes, window_start, last_strike_day, quarantined_until) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET strikes = excluded.strikes, window_start = excluded.window_start,
    last_strike_day = excluded.last_strike_day, quarantined_until = excluded.quarantined_until
`)
export const getStrikes = (userId) => getStrikesStmt.get(userId) || null
/** Страйк за упор в дневной лимит (не чаще 1/день). Возвращает true, если включён карантин. */
export function addStrike(userId, windowDays, maxStrikes, quarantineDays) {
  const now = Date.now(), today = dayKey()
  const row = getStrikes(userId) || { strikes: 0, window_start: now, last_strike_day: null, quarantined_until: 0 }
  if (row.last_strike_day === today) return false // сегодня уже засчитан
  let { strikes, window_start } = row
  if (now - window_start > windowDays * 86_400_000) { strikes = 0; window_start = now } // окно истекло — заново
  strikes += 1
  let quarantined_until = row.quarantined_until
  let activated = false
  if (strikes >= maxStrikes) { quarantined_until = now + quarantineDays * 86_400_000; strikes = 0; window_start = now; activated = true }
  upsertStrikesStmt.run(userId, strikes, window_start, today, quarantined_until)
  return activated
}
export const isQuarantined = (userId) => { const r = getStrikes(userId); return !!r && r.quarantined_until > Date.now() }
export const liftQuarantine = db.prepare('UPDATE free_strikes SET quarantined_until = 0, strikes = 0 WHERE user_id = ?')
export const listQuarantined = db.prepare(`
  SELECT s.user_id, s.quarantined_until, u.public_id AS user_public_id, u.name AS user_name, u.email AS user_email
  FROM free_strikes s LEFT JOIN users u ON u.id = s.user_id WHERE s.quarantined_until > ? ORDER BY s.quarantined_until DESC
`)
/* Себестоимость бесплатных вызовов за сегодня — глобальный стоп-кран.
   zveno_rub заполняется асинхронно, поэтому неучтённые вызовы оцениваем по средней цене
   учтённых за день (fallback 0.1 ₽) — est никогда не «застревает» на нуле. */
const freeSpendStmt = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(zveno_rub), 0) AS rub, SUM(CASE WHEN zveno_rub IS NULL THEN 1 ELSE 0 END) AS pending FROM ai_calls WHERE is_free = 1 AND created_at >= ?')
export const freeSpendToday = () => {
  const d = new Date(); d.setHours(0, 0, 0, 0)
  const r = freeSpendStmt.get(+d)
  const known = r.n - r.pending
  const avg = known > 0 ? r.rub / known : 0.1
  return { n: r.n, rub: +Number(r.rub).toFixed(4), est: +(r.rub + r.pending * avg).toFixed(4) }
}

/* ── себестоимость нейросети (учёт обращений к провайдеру) ── */
export const insertAiCall = db.prepare('INSERT INTO ai_calls (user_id, tool_id, stage_id, kind, model, prompt_tokens, completion_tokens, is_free, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
export const setAiCallCost = db.prepare('UPDATE ai_calls SET zveno_rub = ? WHERE id = ?')
export const aiCostByTool = db.prepare("SELECT tool_id, kind, COUNT(*) AS n, AVG(zveno_rub) AS avg_rub, SUM(zveno_rub) AS sum_rub, AVG(prompt_tokens + completion_tokens) AS avg_tokens FROM ai_calls WHERE zveno_rub IS NOT NULL GROUP BY tool_id, kind ORDER BY sum_rub DESC LIMIT 60")
// расход по конкретной модели: вызовы, токены вход/выход, реальный ₽ (строки без zveno_rub учитываем — токены есть всегда)
export const aiCostByModel = db.prepare("SELECT model, kind, COUNT(*) AS n, COALESCE(SUM(prompt_tokens), 0) AS in_tok, COALESCE(SUM(completion_tokens), 0) AS out_tok, COALESCE(SUM(zveno_rub), 0) AS sum_rub, AVG(zveno_rub) AS avg_rub FROM ai_calls WHERE model IS NOT NULL GROUP BY model ORDER BY sum_rub DESC LIMIT 60")
export const aiCostTotals = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(zveno_rub), 0) AS sum_rub FROM ai_calls WHERE zveno_rub IS NOT NULL')

/* ── админка: реальные данные ── */
export const setUserStatus = db.prepare("UPDATE users SET status = ? WHERE id = ?")
export const listAllOperations = db.prepare(`
  SELECT o.id, o.user_id, o.tool_id, o.tool_name, o.kind, o.cost, o.status, o.created_at,
         u.name AS user_name, u.email AS user_email, u.phone AS user_phone
  FROM operations o LEFT JOIN users u ON u.id = o.user_id
  ORDER BY o.created_at DESC LIMIT 300
`)
/* расширенная история операций для админки (с PID, исходниками/результатом, промптом и параметрами).
   Сообщения «Чата с ИИ» (tool-11) сюда НЕ попадают — для них отдельный просмотр переписок. */
/* Список БЕЗ base64-фото: страница на 50 строк весила ~48 МБ и вешала всю админку.
   Вместо блобов — флаги has_src/has_result; сами фото отдаёт getOperationMedia по клику. */
export const listOperationsRich = db.prepare(`
  SELECT o.id, o.pid, o.user_id, o.tool_id, o.tool_name, o.kind, o.cost, o.status,
         o.prompt, o.params, o.created_at,
         CASE WHEN LENGTH(COALESCE(o.src_images, '')) > 4 THEN 1 ELSE 0 END AS has_src,
         CASE WHEN o.result_image IS NOT NULL THEN 1 ELSE 0 END AS has_result,
         u.public_id AS user_public_id, u.name AS user_name, u.email AS user_email, u.phone AS user_phone
  FROM operations o LEFT JOIN users u ON u.id = o.user_id
  WHERE COALESCE(o.tool_id, '') != 'tool-11'
  ORDER BY o.created_at DESC LIMIT ? OFFSET ?
`)
export const getOperationMedia = db.prepare('SELECT id, src_images, result_image FROM operations WHERE id = ?')
export const countOpsNonChat = db.prepare("SELECT COUNT(*) AS n FROM operations WHERE COALESCE(tool_id, '') != 'tool-11'")
/* операции пользователя для админ-карточки — без чат-сообщений */
export const listUserOpsAdmin = db.prepare("SELECT id, pid, tool_id, tool_name, kind, cost, status, created_at FROM operations WHERE user_id = ? AND COALESCE(tool_id, '') != 'tool-11' ORDER BY created_at DESC LIMIT 100")
export const listAllPayments = db.prepare(`
  SELECT p.id, p.user_id, p.stars, p.rub, p.method, p.status, p.created_at,
         u.name AS user_name, u.email AS user_email
  FROM payments p LEFT JOIN users u ON u.id = p.user_id
  ORDER BY p.created_at DESC LIMIT 300
`)
export const financeTotals = db.prepare("SELECT COALESCE(SUM(rub),0) AS revenue, COUNT(*) AS payments FROM payments WHERE status = 'Успешно'")
export const operationTotals = db.prepare('SELECT COALESCE(SUM(cost),0) AS stars, COUNT(*) AS n FROM operations')
export const financeByTool = db.prepare('SELECT tool_name, COALESCE(SUM(cost),0) AS stars, COUNT(*) AS n FROM operations GROUP BY tool_name ORDER BY stars DESC LIMIT 12')
export const financeByMethod = db.prepare("SELECT method, COALESCE(SUM(rub),0) AS rub, COUNT(*) AS n FROM payments WHERE status = 'Успешно' GROUP BY method")
export const recentPaymentsRaw = db.prepare('SELECT rub, status, created_at FROM payments WHERE created_at > ?')
export const recentOperationsRaw = db.prepare('SELECT cost, created_at FROM operations WHERE created_at > ?')
// детальный срез операций за период — для помесячной аналитики (разбивка по качеству/видео)
export const opsSinceDetailed = db.prepare('SELECT cost, tool_id, params, created_at FROM operations WHERE created_at > ?')

/* ── заявки с лендинга ── */
export const insertLead = db.prepare("INSERT INTO leads (name, contact, message, plan, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)")
/* обращение в поддержку — с привязкой к аккаунту (user_id) */
export const insertSupport = db.prepare("INSERT INTO leads (name, contact, message, plan, status, user_id, created_at) VALUES (?, ?, ?, 'Поддержка', 'new', ?, ?)")
export const listLeads = db.prepare(`
  SELECT l.*, u.public_id AS user_public_id, u.email AS user_email, u.name AS user_name
  FROM leads l LEFT JOIN users u ON u.id = l.user_id
  ORDER BY l.created_at DESC LIMIT 300
`)
export const setLeadStatus = db.prepare('UPDATE leads SET status = ? WHERE id = ?')
/* ответ/отказ админа по заявке */
export const respondLead = db.prepare('UPDATE leads SET status = ?, response = ?, responded_at = ? WHERE id = ?')
/* обращения конкретного пользователя (для профиля) */
export const listSupportMine = db.prepare("SELECT id, contact, message, status, response, responded_at, created_at FROM leads WHERE user_id = ? AND plan = 'Поддержка' ORDER BY created_at DESC LIMIT 50")

/* ── подписка «Для организаций» ── */
export const listOrgPlans = db.prepare('SELECT * FROM org_plans ORDER BY sort, price_rub')
export const getOrgPlan = db.prepare('SELECT * FROM org_plans WHERE id = ?')
export const insertOrgPlan = db.prepare('INSERT INTO org_plans (name, price_rub, stars_limit, discount, features, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?)')
export const updateOrgPlan = db.prepare('UPDATE org_plans SET name=?, price_rub=?, stars_limit=?, discount=?, features=?, active=?, sort=? WHERE id=?')
export const deleteOrgPlan = db.prepare('DELETE FROM org_plans WHERE id = ?')
/* custom_* переопределяют параметры плана — индивидуальные условия для конкретного пользователя */
const activeSubStmt = db.prepare(`
  SELECT s.*, COALESCE(s.custom_name, p.name, 'Индивидуальный') AS plan_name,
         COALESCE(s.custom_limit, p.stars_limit, 0) AS stars_limit,
         COALESCE(s.custom_price, p.price_rub, 0) AS price_rub,
         COALESCE(s.custom_discount, p.discount, 0) AS discount
  FROM subscriptions s LEFT JOIN org_plans p ON p.id = s.plan_id
  WHERE s.user_id = ? AND s.status IN ('active','cancelled') AND s.ends_at > ?
  ORDER BY s.ends_at DESC LIMIT 1
`)
const spendSubStmt = db.prepare('UPDATE subscriptions SET spent_stars = spent_stars + ? WHERE id = ? AND spent_stars + ? <= ?')
export const insertSubscription = db.prepare('INSERT INTO subscriptions (user_id, plan_id, status, spent_stars, starts_at, ends_at, created_at, custom_name, custom_price, custom_limit, custom_discount) VALUES (?,?,?,0,?,?,?,?,?,?,?)')
export const setSubStatus = db.prepare('UPDATE subscriptions SET status = ? WHERE id = ?')
export const setSubEnds = db.prepare('UPDATE subscriptions SET ends_at = ?, status = ? WHERE id = ?')
export const expireUserSubs = db.prepare("UPDATE subscriptions SET status = 'expired' WHERE user_id = ? AND status IN ('active','cancelled')")
export const getSubById = db.prepare('SELECT * FROM subscriptions WHERE id = ?')
export const listSubscriptionsAdmin = db.prepare(`
  SELECT s.*, COALESCE(s.custom_name, p.name, 'Индивидуальный') AS plan_name,
         COALESCE(s.custom_limit, p.stars_limit, 0) AS stars_limit,
         COALESCE(s.custom_price, p.price_rub, 0) AS price_rub,
         u.public_id AS user_public_id, u.name AS user_name, u.email AS user_email
  FROM subscriptions s LEFT JOIN org_plans p ON p.id = s.plan_id LEFT JOIN users u ON u.id = s.user_id
  ORDER BY s.created_at DESC LIMIT 300
`)

/** Активная подписка пользователя (или null). cancelled действует до конца периода. */
export const getActiveSub = (userId) => activeSubStmt.get(userId, Date.now()) || null
/** Остаток лимита подписки, ★. */
export const subLeft = (userId) => { const s = getActiveSub(userId); return s ? Math.max(0, s.stars_limit - s.spent_stars) : 0 }
/** Хватает ли средств (лимит подписки ИЛИ баланс). */
export const canSpend = (user, cost) => cost <= 0 || user.balance >= cost || subLeft(user.id) >= cost
/** Списание: сначала лимит подписки, затем баланс. Атомарно в каждом источнике. */
export function chargeStars(userId, cost) {
  if (cost <= 0) return { ok: true, from: 'none' }
  const s = getActiveSub(userId)
  if (s && s.stars_limit - s.spent_stars >= cost) {
    const r = spendSubStmt.run(cost, s.id, cost, s.stars_limit)
    if (r.changes > 0) return { ok: true, from: 'subscription' }
  }
  const r = deductBalance.run(cost, userId, cost)
  return r.changes > 0 ? { ok: true, from: 'balance' } : { ok: false, from: 'none' }
}
/** Частичное списание переменной стоимости (чат): лимит подписки → баланс, суммарно до cost. */
export function chargeStarsCapped(userId, cost) {
  let charged = 0
  const s = getActiveSub(userId)
  if (s && cost > 0) {
    const take = Math.min(cost, Math.max(0, s.stars_limit - s.spent_stars))
    if (take > 0 && spendSubStmt.run(take, s.id, take, s.stars_limit).changes > 0) charged += take
  }
  if (charged < cost) {
    // атомарно: UPDATE с guard WHERE balance >= take; при гонке перечитываем и пробуем ещё раз
    for (let attempt = 0; attempt < 3 && charged < cost; attempt++) {
      const u = findUserById.get(userId)
      const take = Math.min(cost - charged, Math.max(0, u.balance))
      if (take <= 0) break
      if (deductBalance.run(take, userId, take).changes > 0) { charged += take; break }
    }
  }
  return charged
}
/** Активация/продление: старые подписки пользователя закрываются, создаётся новая на days дней.
    custom {name, priceRub, starsLimit, discount} — индивидуальные условия (переопределяют план). */
export function activateSubscription(userId, planId, days = 30, custom = null) {
  const now = Date.now()
  expireUserSubs.run(userId)
  insertSubscription.run(userId, planId || 0, 'active', now, now + days * 86_400_000, now,
    custom?.name ?? null, custom?.priceRub ?? null, custom?.starsLimit ?? null, custom?.discount ?? null)
  return getActiveSub(userId)
}

/* ── бэкапы: консистентный снапшот живой базы (WAL вливается в один файл) ── */
export function makeDbSnapshot() {
  const tmp = path.join(DATA_DIR, `backup-live-${Date.now()}.db`)
  db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`)
  return tmp
}
export const dataDirPath = () => DATA_DIR
export const dbFileSize = () => { try { return statSync(path.join(DATA_DIR, 'airoom.db')).size } catch { return 0 } }

/* ── журнал ошибок ── */
const insertError = db.prepare('INSERT INTO errors (scope, stage, kind, message, detail, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
const trimErrors = db.prepare('DELETE FROM errors WHERE id NOT IN (SELECT id FROM errors ORDER BY created_at DESC LIMIT 2000)')
export const listErrors = db.prepare('SELECT * FROM errors ORDER BY created_at DESC LIMIT 500')
export const clearErrors = db.prepare('DELETE FROM errors')
/** Записать ошибку/проблему в журнал (не критично — глушим исключения). */
export function recordError(scope, stage, kind, message, detail, userId) {
  try {
    insertError.run(scope || '-', stage || '-', kind || '-', String(message || 'ошибка').slice(0, 300), detail != null ? String(detail).slice(0, 1500) : null, userId ?? null, Date.now())
    if (Math.random() < 0.05) trimErrors.run() // изредка подрезаем журнал до 2000 последних
  } catch { /* журнал ошибок не критичен */ }
}

/* ── конфиг (промпты/модели/цены из админки — общий для всех пользователей) ── */
const getConfigStmt = db.prepare('SELECT value FROM config WHERE key = ?')
const setConfigStmt = db.prepare(`
  INSERT INTO config (key, value, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`)
export function getConfig(key) {
  const row = getConfigStmt.get(key)
  if (!row) return null
  try { return JSON.parse(row.value) } catch { return null }
}
export const setConfig = (key, obj) => setConfigStmt.run(key, JSON.stringify(obj), Date.now())

/** Публичное представление пользователя (без служебных полей). */
export function publicUser(u) {
  return {
    id: u.id, publicId: u.public_id, phone: u.phone, email: u.email, emailVerified: !!u.email_verified,
    name: u.name, balance: u.balance, status: u.status, createdAt: u.created_at,
    hasPassword: !!u.password_hash,
    via: { vk: !!u.vk_id, max: !!u.max_id },
  }
}
