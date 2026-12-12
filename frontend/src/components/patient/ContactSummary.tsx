import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, CHANNEL_TITLES } from '../../lib/api'
import { dateTime } from '../../lib/format'
import { OutcomeStamp, Skeleton } from '../ui'

export function ContactSummary({ patientId }: { patientId: number }) {
  const history = useQuery({ queryKey: ['communications', patientId], queryFn: () => api.patientCommunications(patientId) })
  const last = history.data?.find((contact) => contact.status === 'sent')
  const stampKey = last ? String(last.id) + ':' + (last.outcome ?? '') : null
  const [stamp, setStamp] = useState<{ key: string | null; id: number; fresh: boolean }>()
  if (history.data && stampKey !== stamp?.key) {
    setStamp({ key: stampKey, id: last?.id ?? 0, fresh: !!stamp && !!last && last.id >= stamp.id })
  }

  return (
    <section className="recall-contact-context" aria-labelledby="recall-last-touch-heading">
      <h3 id="recall-last-touch-heading">Последний контакт</h3>
      {last ? (
        <div className="recall-last-contact">
          <OutcomeStamp key={stampKey} outcome={last.outcome} fresh={stamp?.fresh} />
          <p>
            <time dateTime={last.created_at}>{dateTime(last.created_at)}</time> · {CHANNEL_TITLES[last.channel] ?? last.channel}
            {last.user_name && ' · ' + last.user_name}
          </p>
        </div>
      ) : history.isPending ? <Skeleton className="h-6" /> : history.isError ? (
        <p role="alert" className="recall-error">
          Контакты не загрузились. <button type="button" className="recall-text-button" onClick={() => void history.refetch()}>Повторить</button>
        </p>
      ) : <p className="recall-subtle">Отмеченных контактов нет.</p>}
    </section>
  )
}
