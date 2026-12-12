import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, MessageSquare, Send } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../components/patient/CommunicationHistory'
import { Card, ErrorBox, OutcomeStamp, PageHeader, Pager, Skeleton } from '../components/ui'
import { api, CHANNEL_TITLES } from '../lib/api'
import { dateTime, number, percent, plural } from '../lib/format'
import { cardUrl, useFrom } from '../lib/rowLink'
import './secondary.css'

const PAGE = 25

export default function Journal() {
  const from = useFrom()
  const [page, setPage] = useState(0)
  const { data, error, isPlaceholderData, refetch } = useQuery({
    queryKey: ['journal', page],
    queryFn: () => api.journal({ limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })
  const stats = data?.stats

  return (
    <div className="secondary-page">
      <PageHeader title="Журнал коммуникаций" />
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : !data || !stats ? (
        <div role="status"><span className="sr-only">Загружаем журнал</span><Skeleton className="h-72" /></div>
      ) : (
        <>
          <dl className="journal-totals" aria-label="Сводка коммуникаций">
            <div>
              <dt>Отправлено</dt>
              <dd>{number(stats.sent)}</dd>
              <dd className="journal-total-hint">{number(stats.contacted)} {plural(stats.contacted, 'пациенту', 'пациентам', 'пациентам')}</dd>
            </div>
            <div>
              <dt>Записались</dt>
              <dd>{number(stats.booked)}</dd>
            </div>
            <div>
              <dt>Вернулись</dt>
              <dd className="journal-positive">{number(stats.returned)}</dd>
            </div>
            <div>
              <dt>Конверсия</dt>
              <dd>{percent(stats.conversion, 1)}</dd>
            </div>
            <div>
              <dt>Ошибки отправки</dt>
              <dd className={stats.failed ? 'journal-danger' : undefined}>{number(stats.failed)}</dd>
            </div>
          </dl>

          <div className="secondary-section-header">
            <h2>История контактов</h2>
            <p role="status">{isPlaceholderData ? 'Обновляем журнал…' : `${number(data.total)} ${plural(data.total, 'запись', 'записи', 'записей')}`}</p>
          </div>
          <Card className="secondary-ledger">
            {data.items.length ? (
              <>
                <div className="journal-columns journal-column-labels" aria-hidden="true">
                  <span>Когда и кто</span><span>Пациент и повод</span><span>Сообщение</span><span>Статус и итог</span>
                </div>
                <ul aria-label="Контакты" aria-busy={isPlaceholderData}>
                  {data.items.map((c) => (
                    <li key={c.id} className="journal-columns journal-entry">
                      <div className="journal-when">
                        <time dateTime={c.created_at}>{dateTime(c.created_at)}</time>
                        {c.user_name && <div className="secondary-detail">{c.user_name}</div>}
                      </div>
                      <div className="journal-who">
                        <Link to={cardUrl(c.patient_id, from)} className="secondary-name">
                          {c.patient_name}<ArrowUpRight aria-hidden="true" size={14} />
                        </Link>
                        {c.segment_title && <div className="secondary-detail">{c.segment_title}</div>}
                      </div>
                      <div className="journal-message">
                        <div>{c.template_title ?? 'Своё сообщение'}</div>
                        <div className="journal-channel secondary-detail">
                          {c.channel === 'manual' ? <MessageSquare aria-hidden="true" size={14} /> : <Send aria-hidden="true" size={14} />}
                          {CHANNEL_TITLES[c.channel] ?? c.channel}
                        </div>
                      </div>
                      <div className="journal-status">
                        <StatusBadge c={c} />
                        {c.outcome && <OutcomeStamp outcome={c.outcome} />}
                        {c.status === 'failed' && c.error && <div className="secondary-detail journal-danger">{c.error}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="secondary-empty">
                <p>Контактов пока нет</p>
                <div>В журнале появятся сообщения, отправленные из карточек пациентов.</div>
                <Link to="/queue" className="ui-button ui-button--secondary">Открыть очередь</Link>
              </div>
            )}
            <Pager page={page} pages={Math.ceil(data.total / PAGE)} onChange={setPage} />
          </Card>
          <p className="journal-footnote">Возврат засчитывается, если в выгрузке есть визит пациента позже дня отправки сообщения. Конверсия показывает долю вернувшихся среди тех, кому отправили сообщение.</p>
        </>
      )}
    </div>
  )
}
