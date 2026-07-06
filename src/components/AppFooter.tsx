import { Link } from 'react-router-dom'
import { Mail, Send, ShieldCheck, FileText } from 'lucide-react'
import { COMPANY } from '@/lib/company'

/* Небольшой футер для страниц рабочей области (Инструменты / Тарифы / Профиль):
   поддержка, реквизиты самозанятого, документы и копирайт. */
export default function AppFooter() {
  return (
    <footer className="relative z-10 border-t border-white/[0.07] bg-[#1a1a1a]/70 mt-12 font-['Onest']">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-24 sm:pb-8">
        <div className="grid gap-7 sm:grid-cols-3 text-[13px]">
          {/* Поддержка */}
          <div>
            <div className="text-[11px] uppercase tracking-wider text-white/40 mb-3">Поддержка</div>
            <div className="flex flex-col gap-2 text-white/55">
              <a href={`mailto:${COMPANY.supportEmail}`} className="flex items-center gap-2 hover:text-[#F5C800] transition-colors"><Mail size={13} className="text-[#F5C800]/70" /> {COMPANY.supportEmail}</a>
              <a href={COMPANY.supportTgUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 hover:text-[#F5C800] transition-colors"><Send size={13} className="text-[#F5C800]/70" /> Telegram</a>
            </div>
          </div>

          {/* Реквизиты правообладателя */}
          <div>
            <div className="text-[11px] uppercase tracking-wider text-white/40 mb-3">Реквизиты</div>
            <div className="flex flex-col gap-1.5 text-white/55">
              <span className="flex items-center gap-2"><ShieldCheck size={13} className="text-[#F5C800]/70" /> {COMPANY.legalStatus}</span>
              <span>{COMPANY.legalName}</span>
              <span className="tabular-nums">ИНН {COMPANY.inn}</span>
            </div>
          </div>

          {/* Документы */}
          <div>
            <div className="text-[11px] uppercase tracking-wider text-white/40 mb-3">Документы</div>
            <div className="flex flex-col gap-2 text-white/55">
              <Link to="/terms" className="flex items-center gap-2 hover:text-[#F5C800] transition-colors"><FileText size={13} className="text-[#F5C800]/70" /> Публичная оферта</Link>
              <Link to="/privacy" className="flex items-center gap-2 hover:text-[#F5C800] transition-colors"><FileText size={13} className="text-[#F5C800]/70" /> Политика конфиденциальности</Link>
            </div>
          </div>
        </div>

        <div className="mt-7 pt-5 border-t border-white/[0.06] text-[12px] text-white/30">
          © {COMPANY.year} {COMPANY.brand}. Все права защищены.
        </div>
      </div>
    </footer>
  )
}
