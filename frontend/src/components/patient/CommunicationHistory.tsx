import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { api, CHANNEL_TITLES, type Communication } from '../../lib/api'
import { dateTime, number } from '../../lib/format'
import { Badge, OutcomeStamp, Skeleton } from '../ui'

export function StatusBadge({ c }: { c: Communication }) {
  if (c.status === 'failed') return <span title={c.error ?? undefined}><Badge tone="red">ошибка</Badge></span>
  if (c.returned) return <Badge tone="green">вернулся</Badge>
  return <Badge>отправлено</Badge>
}

export function CommunicationHistory({ patientId }: { patientId: number }) {
  const { hash } = useLocation()
  const disclosure = useRef<HTMLDetailsElement>(null)
  const history = useQuery({ queryKey: ['communications', patientId], queryFn: () => api.patientCommunications(patientId) })
  const targetId = history.data?.find((item) => hash === `#contact-${item.id}`)?.id

  useLayoutEffect(() => {
    if (!targetId || !disclosure.current) return
    const item = document.getElementById(`contact-${targetId}`)
    if (!item) return
    disclosure.current.open = true
    const message = item.querySelector('details')
    if (message) message.open = true
    item.scrollIntoView({ block: 'start' })
    item.focus({ preventScroll: true })
  }, [targetId])

  return (
    <section className="recall-record" aria-labelledby="recall-history-heading">
      <details className="recall-record-disclosure" ref={disclosure} id="patient-communication-history">
        <summary>
          <h2 id="recall-history-heading">История контактов</h2>
          {history.data && <span className="recall-record-count tabular">{number(history.data.length)}</span>}
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        {history.isLoading && <div className="recall-record-message"><Skeleton className="h-16" /></div>}
        {history.isError && !history.data && <p role="alert" className="recall-record-message recall-error">
          История не загрузилась. <button className="recall-text-button" onClick={() => void history.refetch()}>Повторить</button>
        </p>}
        {history.data?.length === 0 && <p className="recall-record-message recall-subtle">Контактов пока нет.</p>}
        {!!history.data?.length && (
          <ul className="recall-history-list">
            {history.data.map((item) => (
              <li key={item.id} id={`contact-${item.id}`} tabIndex={-1}>
                <details>
                  <summary>
                    <span>
                      <strong>{item.template_title ?? 'Своё сообщение'}</strong>
                      <small>
                        <time dateTime={item.created_at}>{dateTime(item.created_at)}</time> · {CHANNEL_TITLES[item.channel] ?? item.channel}
                        {item.user_name && ` · ${item.user_name}`}
                      </small>
                    </span>
                    <span className="recall-history-status">{item.outcome && <OutcomeStamp outcome={item.outcome} />}<StatusBadge c={item} /></span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </summary>
                  <div className="recall-history-body">
                    <p>{item.text}</p>
                    {item.error && <p className="recall-error">{item.error}</p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  )
}
