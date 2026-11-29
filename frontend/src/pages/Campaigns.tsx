import { Bell, FileText, Sparkles } from 'lucide-react'
import { Card, PageHeader } from '../components/ui'

const STEPS = [
  { icon: Bell, title: 'Повод', text: 'Правила по истории лечения: пропуск коррекции брекетов, год после импланта, незавершённый план.' },
  { icon: Sparkles, title: 'Подбор шаблона', text: 'Локальная модель сопоставляет пациента с тегами шаблонов и объясняет выбор.' },
  { icon: FileText, title: 'Сообщение', text: 'Менеджер правит текст с подстановками и отмечает отправку — отклик пойдёт в дообучение.' },
]

export default function Campaigns() {
  return (
    <>
      <PageHeader title="Возврат пациентов" subtitle="Очередь «кому написать сегодня» — в разработке" />
      <div className="grid grid-cols-3 gap-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <Card key={title} className="p-6">
            <div className="flex items-center gap-3">
              <span className="grid size-9 place-items-center rounded-xl bg-brand-50 text-brand-600"><Icon className="size-[18px]" /></span>
              <span className="text-xs font-medium text-slate-400">Шаг {i + 1}</span>
            </div>
            <div className="mt-4 font-semibold text-slate-900">{title}</div>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">{text}</p>
          </Card>
        ))}
      </div>
    </>
  )
}
