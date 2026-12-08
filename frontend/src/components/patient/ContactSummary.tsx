import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, X } from 'lucide-react'
import { api, CHANNEL_TITLES, OUTCOMES, type PatientCard } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { PanelSection } from '../ui'

/** Можно ли писать и когда трогали последний раз — первое, что нужно перед контактом. */
export function ContactSummary({ patient }: { patient: PatientCard }) {
  const { data } = useQuery({ queryKey: ['communications', patient.id], queryFn: () => api.patientCommunications(patient.id) })
  const last = data?.find((c) => c.status === 'sent')
  const conditions = [
    { ok: !!patient.phone, label: patient.phone ? `телефон ${patient.phone}` : 'телефон не указан' },
    { ok: patient.marketing_consent, label: patient.marketing_consent ? 'согласие на сообщения есть' : 'согласия на сообщения нет' },
  ]
  const blocked = conditions.find((c) => !c.ok)
  return (
    <PanelSection title="Связь и последнее касание">
      <ul className="space-y-1 text-[13px]">
        {conditions.map((c) => (
          <li key={c.label} className={clsx('flex items-center gap-2', c.ok ? 'text-stone-800' : 'font-medium text-overdue')}>
            {c.ok ? <Check className="size-3.5 shrink-0 text-ok" aria-hidden="true" /> : <X className="size-3.5 shrink-0" aria-hidden="true" />}
            <span className="tabular">{c.label}</span>
          </li>
        ))}
      </ul>
      {blocked && <p className="mt-2 text-[12.5px] text-stone-700">Писать пока нельзя — заполните «Телефон и согласие» ниже.</p>}
      <div className="mt-3 border-t border-[#d9cebf] pt-3 text-[13px]">
        {data === undefined ? <span className="text-stone-600">Загружаем контакты…</span>
          : last ? (
            <>
              <div className="text-stone-900"><span className="tabular font-medium">{dateTime(last.created_at)}</span> · {CHANNEL_TITLES[last.channel] ?? last.channel}</div>
              <div className="text-stone-700">
                {last.outcome ? `Итог: ${OUTCOMES[last.outcome].toLowerCase()}` : 'Итог ещё не отмечен'}{last.user_name && ` · ${last.user_name}`}
              </div>
            </>
          ) : <span className="text-stone-700">С пациентом ещё не связывались</span>}
      </div>
    </PanelSection>
  )
}
