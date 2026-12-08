import { useQuery } from '@tanstack/react-query'
import { api, CHANNEL_TITLES, OUTCOMES, type Communication } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { Badge, PanelSection } from '../ui'

export function StatusBadge({ c }: { c: Communication }) {
  if (c.status === 'failed') return <span title={c.error ?? undefined}><Badge tone="red">ошибка</Badge></span>
  if (c.returned) return <Badge tone="green">вернулся</Badge>
  return <Badge tone="brand">отправлено</Badge>
}

export function OutcomeBadge({ c }: { c: Communication }) {
  if (!c.outcome) return null
  const tone = c.outcome === 'booked' ? 'green' : c.outcome === 'declined' ? 'red' : 'amber'
  return <Badge tone={tone}>{OUTCOMES[c.outcome].toLowerCase()}</Badge>
}

export function CommunicationHistory({ patientId }: { patientId: number }) {
  const { data } = useQuery({ queryKey: ['communications', patientId], queryFn: () => api.patientCommunications(patientId) })
  if (!data?.length) return null
  return (
    <PanelSection title="Все контакты" hint="Что, когда и каким каналом отправляли пациенту">
      <ul className="divide-y divide-[#d9cebf] border-y border-[#d9cebf]">
        {data.map((c) => (
          <li key={c.id} className="py-3 text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-stone-800">{c.template_title ?? 'Своё сообщение'}</span>
              <span className="flex gap-1"><OutcomeBadge c={c} /><StatusBadge c={c} /></span>
            </div>
            <div className="tabular mt-0.5 text-[12px] text-stone-500">{dateTime(c.created_at)} · {CHANNEL_TITLES[c.channel] ?? c.channel}{c.user_name && ` · ${c.user_name}`}</div>
            <p className="mt-1 line-clamp-3 whitespace-pre-line text-stone-600">{c.text}</p>
          </li>
        ))}
      </ul>
    </PanelSection>
  )
}
