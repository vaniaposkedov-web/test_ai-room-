/* Реквизиты правообладателя и контакты поддержки — единый источник для футеров и юр-страниц.
   Статус — самозанятый (плательщик НПД), поэтому ОГРН/ОГРНИП отсутствует. */
export const COMPANY = {
  brand: 'AIROOM',
  site: 'airoom-app.ru',
  legalName: 'Поскедов Иван Алексеевич',
  legalStatus: 'Самозанятый (плательщик НПД)',
  inn: '667355473420',
  supportEmail: 'web14329@gmail.com',
  supportTgUrl: 'https://t.me/bnbslow',
  year: 2026,
}

/** Реквизиты одной строкой (для компактных мест). */
export const COMPANY_LINE = `${COMPANY.legalStatus} · ${COMPANY.legalName} · ИНН ${COMPANY.inn}`
