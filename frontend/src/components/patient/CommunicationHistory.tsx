import { useQuery } from '@tanstack/react-query'
import { api, OUTCOMES, type Communication } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { Badge, Card, CardHeader } from '../ui'
import { Outcome } from './Outcome'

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
    <Card>
      <CardHeader title="Коммуникации" hint="Что и когда отправляли пациенту" />
      <ul className="space-y-4 px-6 pb-5">
        {data.map((c, i) => (
          <li key={c.id} className="text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-stone-800">{c.template_title ?? 'Своё сообщение'}</span>
              <span className="flex gap-1"><OutcomeBadge c={c} /><StatusBadge c={c} /></span>
            </div>
            <div className="text-xs text-stone-400">{dateTime(c.created_at)} · {c.channel === 'telegram' ? 'Telegram' : 'вручную'}{c.user_name && ` · ${c.user_name}`}</div>
            <p className="mt-1 line-clamp-3 whitespace-pre-line text-stone-600">{c.text}</p>
            {i === 0 && c.status === 'sent' && !c.outcome && <div className="mt-3"><Outcome comm={c} /></div>}
          </li>
        ))}
      </ul>
    </Card>
  )
}
