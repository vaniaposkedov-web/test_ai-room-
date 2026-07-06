import { useState } from 'react'
import { BookOpen, Download, Check, Loader2 } from 'lucide-react'
import { Card } from './ui'
import { TOOLS, getTemplate, getSystem } from '@/workspace/tools'
import { TOOL_SURFACE, stageById } from './stages'

/* Подробная инструкция по написанию промтов — генерируется и скачивается файлом (.md),
   с отдельным разделом по КАЖДОЙ категории генерации. */

// общий каталог плейсхолдеров генерации
const GEN_PH: [string, string][] = [
  ['{type}', 'тип / название товара'],
  ['{category}', 'категория товара'],
  ['{specs}', 'характеристики в виде «параметр: значение, …»'],
  ['{advantages}', 'преимущества через «; » — из поля «О чём рассказать»'],
  ['{text}', 'сырой текст / описание сцены из поля ввода'],
  ['{format}', 'соотношение сторон кадра словами (из селектора «Формат»)'],
]

function toolSection(toolId: string): string {
  const t = TOOLS.find((x) => x.id === toolId)
  if (!t) return ''
  const tpl = getTemplate(toolId)
  const usedPh = [...new Set((tpl.match(/\{(\w+)\}/g) || []))]
  const surface = TOOL_SURFACE[toolId] ?? { stages: [], gen: t.kind === 'image' ? 'image' as const : 'text' as const }
  const pipeline = surface.stages.map((sid) => stageById(sid)?.step).filter(Boolean)
  const genLabel = surface.gen === 'video' ? 'Генерация видео' : surface.gen === 'text' ? 'Генерация текста' : surface.gen === 'image' ? 'Генерация изображения' : ''
  const stages = [...pipeline, ...(genLabel ? [genLabel] : [])]
  const analysis = surface.stages.some((s) => ['detect', 'detail', 'card'].includes(s))
  const refLine = surface.refAnalysis
    ? 'ДА — референс анализируется в ТЕКСТ (промт «Анализ» стиля), само фото в генерацию не уходит'
    : surface.directRefs
      ? 'ДА — референсы уходят в модель прямыми изображениями (Photo 2…N)'
      : 'НЕТ — этот инструмент работает без референса'

  const phLines = GEN_PH.map(([k, v]) => {
    const inTpl = usedPh.includes(k) ? ' — ✅ используется в текущем шаблоне' : ''
    return `- \`${k}\` — ${v}${inTpl}`
  }).join('\n')

  return `## ${t.num}. ${t.name} (${t.kind === 'image' ? 'изображение' : 'текст'})

${t.desc}

**Этапы работы:** ${stages.join(' → ')}
**Собирает данные о товаре (характеристики/преимущества):** ${analysis ? 'ДА — можно использовать {specs}, {advantages}, {type}, {category}' : 'НЕТ — {specs}/{advantages} будут пустыми; опирайтесь на фото, {text}, {format}'}
**Референс:** ${refLine}

**Плейсхолдеры для этой категории:**
${phLines}
${t.kind === 'text' ? `\n**System (роль модели), текущая:**\n\`\`\`\n${getSystem(toolId) || '(не задана)'}\n\`\`\`\n` : ''}
**Текущий шаблон промта генерации:**
\`\`\`
${tpl}
\`\`\`
`
}

function buildInstructions(): string {
  const intro = `# AIROOM — инструкция по написанию промтов

Эта инструкция объясняет, как писать промты для каждой категории генерации. Всё правится в админке (вкладка «Промты») и применяется кнопкой «Опубликовать».

## Как это работает (коротко)

Промт — это текстовое задание для нейросети. Бывает два вида:

1. **Анализ** — нейросеть «смотрит» на фото и собирает данные о товаре (характеристики, преимущества). Возвращает их в строгом виде.
2. **Генерация** — нейросеть рисует карточку (или пишет текст), используя собранные данные и ваши настройки.

## Плейсхолдеры (подстановки)

Это слова в фигурных скобках. Перед отправкой система сама заменяет их на реальные данные. Вставляйте их в промт генерации:

${GEN_PH.map(([k, v]) => `- \`${k}\` — ${v}`).join('\n')}

Плейсхолдеры анализа (внутри промтов анализа): \`{category}\`, \`{type}\`, \`{wishes}\`.
Изображения: **Photo 1** — всегда ваш товар; **Photo 2** — референс (только режим «Вдохновиться»).

> Важно: работают ТОЛЬКО эти слова. Если придумать своё (например \`{цвет}\`) — оно не сработает и останется в тексте как есть.

## Главные правила

1. Пишите простым русским и конкретно.
2. Не просите выдумывать факты, которых нет на фото (цены, размеры, состав).
3. Соотношение сторон задавайте через \`{format}\`, а не цифрами.
4. Обязательно оставляйте \`{advantages}\` (иначе преимущества не попадут на карточку) и \`{ref}\` (для режима «Вдохновиться»).
5. Если хотите, чтобы стиль брался с референса — не прописывайте жёстко свои цвета и фон: они «перебьют» референс.

---

# Инструкции по каждой категории

`
  const body = TOOLS.map((t) => toolSection(t.id)).join('\n---\n\n')
  return intro + body
}

export default function PromptGuide() {
  const [busy, setBusy] = useState(false)
  const download = () => {
    setBusy(true)
    try {
      const md = buildInstructions()
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = 'AIROOM-instrukciya-promty.md'; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } finally { setTimeout(() => setBusy(false), 600) }
  }

  return (
    <Card className="mb-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <BookOpen size={18} className="text-[#F5C800] mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold text-sm">Инструкция по написанию промтов</div>
            <p className="text-[12px] text-white/45 mt-0.5 max-w-xl">Подробное руководство с отдельным разделом по каждой категории генерации: как работают промты, какие плейсхолдеры доступны и какие данные подставляются. Скачайте файл и держите под рукой.</p>
          </div>
        </div>
        <button onClick={download} disabled={busy}
          className="shrink-0 flex items-center gap-2 rounded-xl bg-[#F5C800] text-[#111] font-semibold text-sm px-4 py-2.5 disabled:opacity-50">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Скачать инструкцию (.md)
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-white/40">
        <span className="flex items-center gap-1"><Check size={12} className="text-[#22C55E]" /> по каждой категории отдельно</span>
        <span className="flex items-center gap-1"><Check size={12} className="text-[#22C55E]" /> список плейсхолдеров и что подставляется</span>
        <span className="flex items-center gap-1"><Check size={12} className="text-[#22C55E]" /> текущий шаблон каждого инструмента</span>
      </div>
    </Card>
  )
}
