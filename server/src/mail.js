/* Отправка кодов на e-mail. Разрешена ТОЛЬКО российская почта (требование
   законодательства об авторизации): домены .ru / .su / .рф + российские
   почтовики с другими TLD (vk.com). SMTP задаётся через env (Mail.ru/Yandex);
   без SMTP — дев-режим: код пишется в лог и отдаётся в ответе API. */
import nodemailer from 'nodemailer'

const HOST = process.env.SMTP_HOST || ''
const PORT = Number(process.env.SMTP_PORT || 465)
const USER = process.env.SMTP_USER || ''
const PASS = process.env.SMTP_PASS || ''
const FROM = process.env.SMTP_FROM || USER

const RU_TLDS = ['.ru', '.su', '.рф', '.xn--p1ai']
const RU_WHITELIST = new Set(['vk.com']) // российские почтовики на иностранных TLD

export const mailConfigured = () => !!(HOST && USER && PASS)

/** Проверка: корректный адрес и российский домен. */
export function isRussianEmail(raw) {
  const email = String(raw || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null
  const domain = email.split('@')[1]
  const ok = RU_TLDS.some((t) => domain.endsWith(t)) || RU_WHITELIST.has(domain)
  return ok ? email : null
}

let transporter = null
const getTransporter = () => {
  if (!transporter) transporter = nodemailer.createTransport({ host: HOST, port: PORT, secure: PORT === 465, auth: { user: USER, pass: PASS } })
  return transporter
}

export async function sendMailCode(email, code) {
  if (!mailConfigured()) {
    console.log(`[MAIL DEV] -> ${email}: код ${code}`)
    return { ok: true, dev: true }
  }
  await getTransporter().sendMail({
    from: `AIROOM <${FROM}>`,
    to: email,
    subject: `Код входа AIROOM: ${code}`,
    text: `Ваш код входа в AIROOM: ${code}\n\nКод действует 5 минут. Никому не сообщайте его.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;padding:24px;background:#1c1c1c;color:#fff;border-radius:16px">
      <div style="font-weight:900;font-size:20px;margin-bottom:16px">AI<span style="color:#F5C800">ROOM</span></div>
      <p style="color:#bbb;font-size:14px">Ваш код входа:</p>
      <div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#F5C800;margin:12px 0">${code}</div>
      <p style="color:#777;font-size:12px">Код действует 5 минут. Никому не сообщайте его.</p>
    </div>`,
  })
  return { ok: true }
}
