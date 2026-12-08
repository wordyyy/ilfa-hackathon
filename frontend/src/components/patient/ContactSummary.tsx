import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, Lock } from 'lucide-react'
import { useState } from 'react'
import { api, CHANNEL_TITLES, OUTCOMES, type PatientCard } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { OutcomeStamp, PanelSection } from '../ui'

/** Можно ли писать и когда трогали последний раз — первое, что нужно перед контактом. */
export function ContactSummary({ patient }: { patient: PatientCard }) {
  const { data } = useQuery({ queryKey: ['communications', patient.id], queryFn: () => api.patientCommunications(patient.id) })
  const last = data?.find((c) => c.status === 'sent')
  const conditions = [
    { ok: !!patient.phone, label: patient.phone ? `телефон ${patient.phone}` : 'телефон не указан' },
    { ok: patient.marketing_consent, label: patient.marketing_consent ? 'согласие на сообщения есть' : 'согласия на сообщения нет' },
  ]
  const blocked = conditions.find((c) => !c.ok)
  // оттиск «ложится» только когда итог появился при менеджере, а не при каждом открытии карточки
  const key = data === undefined ? undefined : last ? `${last.id}:${last.outcome ?? ''}` : null
  // «новый» — только более поздний контакт или появившийся итог; отмена отметки возвращает прежний оттиск без анимации
  const [seen, setSeen] = useState<{ id: number; outcome: string | null } | null | undefined>(undefined)
  const current = data === undefined ? undefined : last ? { id: last.id, outcome: last.outcome } : null
  if (seen === undefined && current !== undefined) setSeen(current)
  const fresh = !!current && seen !== undefined && (seen === null || current.id > seen.id || (current.id === seen.id && current.outcome !== seen.outcome))
  return (
    <PanelSection title="Связь и последнее касание">
      <ul className="space-y-1 text-[13px]">
        {conditions.map((c) => (
          <li key={c.label} className={clsx('flex items-center gap-2', c.ok ? 'text-stone-800' : 'hatch -mx-1 px-1 py-0.5 font-medium text-stone-800')}>
            {c.ok ? <Check className="size-3.5 shrink-0 text-ok" aria-hidden="true" /> : <Lock className="size-3.5 shrink-0 text-restricted" aria-hidden="true" />}
            <span className="tabular">{c.label}</span>
          </li>
        ))}
      </ul>
      {blocked && <p className="mt-2 text-[12.5px] text-stone-700">Писать пока нельзя — заполните «Телефон и согласие» ниже.</p>}
      <div className="mt-3 border-t border-context-line pt-3 text-[13px]">
        {data === undefined ? <span className="text-stone-600">Загружаем контакты…</span>
          : last ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <OutcomeStamp key={key ?? ''} outcome={last.outcome} fresh={fresh} />
                <span className="text-stone-900"><span className="tabular font-medium">{dateTime(last.created_at)}</span> · {CHANNEL_TITLES[last.channel] ?? last.channel}</span>
              </div>
              <div className="mt-1 text-stone-700">
                {last.outcome ? `Итог: ${OUTCOMES[last.outcome].toLowerCase()}` : 'Отправка отмечена, итог ещё не записан'}{last.user_name && ` · ${last.user_name}`}
              </div>
            </>
          ) : <span className="text-stone-700">С пациентом ещё не связывались</span>}
      </div>
    </PanelSection>
  )
}
