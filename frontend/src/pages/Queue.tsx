import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowUpRight, ChevronDown, LockKeyhole, Search, SearchCheck, ShieldCheck, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, ErrorBox, OutcomeStamp, Pager, ReasonMark, Skeleton } from '../components/ui'
import { api, CHANNEL_TITLES, type QueueItem, type SegmentInfo } from '../lib/api'
import { ago, date, dateTime, fullName, inDays, money, number, plural } from '../lib/format'
import { contactRestriction, QUEUE_ORDERS, queueCardUrl, queueOrder } from '../lib/recall'
import { REASON_TYPES, reasonType, type ReasonType } from '../lib/reasons'
import { useListParams } from '../lib/useListParams'
import '../workflows.css'

const PAGE = 25
const DEFAULTS = { seg: '', q: '', ready: false, restricted: false, sort: 'priority', page: 1 }
const REASON_ORDER: ReasonType[] = ['treatment', 'control', 'prevention', 'retention', 'review', 'none']

// Сохраняем место только в памяти вкладки, пока менеджер работает с карточками из этой очереди.
let lastPosition: { from: string; patientId: number; index: number; viewportTop: number } | null = null

export default function Queue() {
  const [params, setParams] = useListParams(DEFAULTS)
  const { seg: segment, ready } = params
  const restricted = params.restricted && !ready
  const sort = queueOrder(params.sort)
  const page = Math.max(0, Math.floor(params.page) - 1)
  const [text, setText] = useState(params.q)
  const [syncedQ, setSyncedQ] = useState(params.q)
  if (params.q !== syncedQ) {
    setSyncedQ(params.q)
    if (text.trim() !== params.q) setText(params.q)
  }
  const location = useLocation()
  const navigate = useNavigate()
  const from = location.pathname + location.search
  const position = lastPosition?.from === from ? lastPosition : null
  const restored = useRef<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => { if (text.trim() !== params.q) setParams({ q: text.trim() }) }, 250)
    return () => clearTimeout(timer)
  }, [text, params.q, setParams])

  const segments = useQuery({ queryKey: ['segments'], queryFn: api.segments })
  const known = !segment || !!segments.data?.segments.some((s) => s.code === segment)
  const filters = { segment, q: params.q, ready, restricted, sort }
  const queue = useQuery({
    queryKey: ['queue', filters, page],
    queryFn: () => api.queue({ ...filters, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
    enabled: known,
  })
  const total = queue.data?.total ?? 0
  const pages = Math.ceil(total / PAGE)
  const items = queue.data?.items
  const settled = !queue.isPlaceholderData && !queue.isFetching

  useEffect(() => {
    if (segments.data && !known) setParams({ seg: '' })
  }, [segments.data, known, setParams])

  useEffect(() => {
    const lastPage = Math.max(1, pages)
    if (settled && items && page >= lastPage) setParams({ page: lastPage })
  }, [settled, items, page, pages, setParams])

  useLayoutEffect(() => {
    if (!position || !settled || !items?.length || restored.current === location.key) return
    restored.current = location.key
    const patientId = items.find((item) => item.patient_id === position.patientId)?.patient_id
      ?? items[Math.min(position.index, items.length - 1)].patient_id
    const anchor = document.getElementById(`recall-patient-${patientId}`)
    if (!anchor) return
    window.scrollBy({ top: anchor.getBoundingClientRect().top - position.viewportTop, behavior: 'instant' })
    if (document.activeElement === document.body) anchor.focus({ preventScroll: true })
  }, [items, location.key, position, settled])

  const options = segments.data?.segments ?? []
  const reasonNames = new Map(options.map((option) => [option.code, option.title]))
  const currentReason = options.find((option) => option.code === segment)
  const reasonGroups = REASON_ORDER.map((type) => ({
    type,
    reasons: options.filter((option) => (option.count > 0 || option.code === segment) && reasonType(option.code) === type),
  })).filter((group) => group.reasons.length > 0)
  const active = !!params.q || !!segment || ready || restricted
  const reset = () => { setText(''); setParams({ q: '', seg: '', ready: false, restricted: false }) }
  const selectedStatus = ready ? 'ready' : restricted ? 'restricted' : 'all'
  const today = inDays(0)
  const error = segments.error ?? queue.error

  return (
    <div className="recall-page">
      <header className="recall-page-heading">
        <div>
          <h1 className="ui-page-title">Возврат пациентов</h1>
          {segments.data && (
            <p className="recall-queue-summary">
              <strong className="tabular">{number(segments.data.total)}</strong>{' '}
              {plural(segments.data.total, 'пациент в очереди', 'пациента в очереди', 'пациентов в очереди')}
              {' · Поводы рассчитаны на '}<time dateTime={segments.data.as_of}>{date(segments.data.as_of)}</time>
              {' — последнюю дату визитов в данных'}
            </p>
          )}
        </div>
        <a href={api.queueExportUrl(filters)} download className="ui-button ui-button--secondary recall-export">
          <ArrowDownToLine size={17} aria-hidden="true" /> Скачать Excel
        </a>
      </header>

      <section className="recall-register" aria-label="Очередь пациентов">
        <div className="recall-controls" role="group" aria-label="Настройки очереди">
          <label className="recall-field recall-search">
            <span>Поиск</span>
            <span className="recall-search-input">
              <Search size={16} aria-hidden="true" />
              <input className="ui-input" type="search" value={text} placeholder="Фамилия, имя или телефон"
                onChange={(event) => setText(event.target.value)} />
            </span>
          </label>
          <label className="recall-field">
            <span>Повод</span>
            <select className="ui-input" value={segment} onChange={(event) => setParams({ seg: event.target.value })}>
              <option value="">Все поводы</option>
              {reasonGroups.map(({ type, reasons }) => (
                <optgroup key={type} label={REASON_TYPES[type].label}>
                  {reasons.map((item) => <option key={item.code} value={item.code}>{item.title} · {number(item.count)}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="recall-field">
            <span>Контакт</span>
            <select className="ui-input" value={selectedStatus}
              onChange={(event) => setParams({ ready: event.target.value === 'ready', restricted: event.target.value === 'restricted' })}>
              <option value="all">Все статусы</option>
              <option value="ready">Готовы к контакту{settled && queue.data ? ` · ${number(queue.data.ready_total)}` : ''}</option>
              <option value="restricted">Нет телефона или согласия{settled && queue.data?.restricted_total != null ? ` · ${number(queue.data.restricted_total)}` : ''}</option>
            </select>
          </label>
          <label className="recall-field recall-sort">
            <span>Сортировка</span>
            <select className="ui-input" value={sort} onChange={(event) => setParams({ sort: event.target.value })}>
              {QUEUE_ORDERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>

        {reasonGroups.length > 0 && (
          <ReasonBoard groups={reasonGroups} selected={segment} onSelect={(code) => setParams({ seg: code })} />
        )}
        {error ? <ErrorBox error={error} retry={() => void (segments.error ? segments.refetch() : queue.refetch())} /> : !items ? (
          <div className="recall-queue-loading" aria-busy="true"><Skeleton className="h-72" /></div>
        ) : (
          <>
            <div className="recall-results-bar">
              <p role="status" className="tabular">
                {!settled ? 'Обновляем список…' : total > 0 && items.length > 0
                  ? `${number(page * PAGE + 1)}–${number(page * PAGE + items.length)} из ${number(total)}`
                  : 'Нет пациентов'}
              </p>
              {active && (
                <div className="recall-active-filters">
                  {currentReason && <FilterTag label={currentReason.title} onRemove={() => setParams({ seg: '' })} />}
                  {ready && <FilterTag label="Готовы к контакту" onRemove={() => setParams({ ready: false })} />}
                  {restricted && <FilterTag label="Нет телефона или согласия" onRemove={() => setParams({ restricted: false })} />}
                  {params.q && <FilterTag label={`«${params.q}»`} onRemove={() => { setText(''); setParams({ q: '' }) }} />}
                  <button type="button" className="recall-text-button" onClick={reset}>Сбросить всё</button>
                </div>
              )}
            </div>
            {currentReason && (
              <p className="recall-queue-note">{currentReason.description}. Средняя сумма визитов в группе — {money(currentReason.avg_ltv)}.</p>
            )}
            {items.length > 0 ? (
              <table className="recall-table" aria-label="Пациенты, которым пора вернуться" aria-busy={!settled} role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">Пациент</th>
                    <th scope="col" role="columnheader">Повод для связи</th>
                    <th scope="col" role="columnheader" aria-sort={sort === 'deadline' ? 'ascending' : undefined}>Срок задачи</th>
                    <th scope="col" role="columnheader" aria-sort={sort === 'last_contact' ? 'descending' : undefined}>Последний контакт</th>
                    <th scope="col" role="columnheader">Статус контакта</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {items.map((item, index) => {
                    const anchor = sort === 'deadline' ? item.task_due_date : item.last_contact_at ?? item.last_contact?.date
                    const to = queueCardUrl(item.patient_id, from, sort, anchor)
                    return (
                      <QueueRow key={item.patient_id} item={item} to={to} today={today} selected={position?.patientId === item.patient_id}
                        otherReasons={item.other_segments.map((code) => reasonNames.get(code) ?? code)}
                        onOpen={(event) => {
                          const link = (event.target as Element).closest('a')
                          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                            if (!link && (event.metaKey || event.ctrlKey)) window.open(to, '_blank', 'noopener')
                            return
                          }
                          if (event.defaultPrevented && !link) return
                          lastPosition = {
                            from, patientId: item.patient_id, index,
                            viewportTop: (event.currentTarget.querySelector('a') ?? event.currentTarget).getBoundingClientRect().top,
                          }
                          if (!link) navigate(to)
                        }} />
                    )
                  })}
                </tbody>
              </table>
            ) : (
              <div className="recall-empty">
                <p>{params.q ? `В очереди никого не нашли по запросу «${params.q}».`
                  : ready ? 'В этой выборке пока нет пациентов, готовых к контакту.'
                    : active ? 'По этим условиям пациентов не найдено.' : 'Сейчас в очереди нет пациентов.'}</p>
                {active && <Button variant="secondary" onClick={reset}>Сбросить фильтры</Button>}
              </div>
            )}
            <Pager page={page} pages={pages} onChange={(nextPage) => setParams({ page: nextPage + 1 })} />
          </>
        )}
      </section>
    </div>
  )
}

function QueueRow({ item, to, today, selected, otherReasons, onOpen }: {
  item: QueueItem; to: string; today: string; selected: boolean; otherReasons: string[]
  onOpen: MouseEventHandler<HTMLTableRowElement>
}) {
  const restricted = contactRestriction(item)
  const review = item.status === 'needs_review'
  const StatusIcon = review ? SearchCheck : restricted ? LockKeyhole : ShieldCheck
  const lastContact = item.last_contact_at ?? item.last_contact?.date
  const taskOverdue = item.overdue ?? (!!item.task_due_date && item.task_due_date < today)
  return (
    <tr role="row" className={selected ? 'recall-row is-selected' : 'recall-row'} onClick={onOpen}
      onAuxClick={(event) => { if (event.button === 1 && !(event.target as Element).closest('a')) window.open(to, '_blank', 'noopener') }}>
      <td className="recall-person-cell" role="cell">
        <Link id={`recall-patient-${item.patient_id}`} to={to} className="recall-person-link"
          aria-current={selected ? 'true' : undefined}>
          {fullName(item)} <ArrowUpRight size={14} aria-hidden="true" />
        </Link>
        <span className="recall-cell-detail">
          {item.last_visit ? <>Визит <time dateTime={item.last_visit}>{date(item.last_visit)}</time></> : `Визит ${ago(item.days_since_last)}`}
          {item.is_child && ' · ребёнок'}
          {' · '}{money(item.ltv)}
        </span>
      </td>
      <td className="recall-reason-cell" role="cell">
        <ReasonMark segment={item.segment} />
        <strong className="recall-row-reason">{item.segment_title}</strong>
        <span className="recall-cell-detail">
          {item.reason}
          {otherReasons.length > 0 && <span className="recall-other-reasons" title={otherReasons.join(', ')}>
            {' · +'}{otherReasons.length} {plural(otherReasons.length, 'повод', 'повода', 'поводов')}
          </span>}
        </span>
        {(item.service || item.event_date) && <span className="recall-cell-detail">
          {item.service}{item.service && item.event_date && ' · '}
          {item.event_date && <>визит <time dateTime={item.event_date}>{date(item.event_date)}</time></>}
          {item.event_days != null && item.event_date && ` · ${number(item.event_days)} дн. назад`}
        </span>}
      </td>
      <td className="recall-due-cell" role="cell">
        <span className="recall-mobile-label" aria-hidden="true">Срок задачи</span>
        {item.task_due_date ? (
          <div className={taskOverdue ? 'recall-date is-overdue' : 'recall-date'}>
            <time dateTime={item.task_due_date}>{date(item.task_due_date)}</time>
            {taskOverdue && <span>Просрочено</span>}
          </div>
        ) : <span className="recall-cell-detail">Без задачи</span>}
        {item.due_date && <span className={item.due_date < today ? 'recall-cell-detail recall-overdue-text' : 'recall-cell-detail'}>
          {item.due_date < today ? 'Контроль просрочен с ' : 'Контроль до '}
          <time dateTime={item.due_date}>{date(item.due_date)}</time>
        </span>}
      </td>
      <td className="recall-touch-cell" role="cell">
        <span className="recall-mobile-label" aria-hidden="true">Последний контакт</span>
        {lastContact ? <>
          {item.last_contact && <OutcomeStamp outcome={item.last_contact.outcome} />}
          <time className="recall-date mt-1" dateTime={lastContact}>{dateTime(lastContact)}</time>
          {item.last_contact && <span className="recall-cell-detail">{CHANNEL_TITLES[item.last_contact.channel] ?? item.last_contact.channel}</span>}
        </>
          : <span className="recall-cell-detail">Не отмечен</span>}
      </td>
      <td className="recall-status-cell" role="cell">
        <span className="recall-contact-status" data-restricted={!!restricted} data-review={review || undefined}>
          <StatusIcon size={16} aria-hidden="true" />{review ? 'Требуется сверка' : restricted ? 'Ограничен' : 'Можно связаться'}
        </span>
        <span className="recall-cell-detail">{restricted ?? item.phone}</span>
        {item.status === 'no_template' && <span className="recall-cell-detail">Свой текст</span>}
      </td>
    </tr>
  )
}

function ReasonBoard({ groups, selected, onSelect }: {
  groups: { type: ReasonType; reasons: SegmentInfo[] }[]; selected: string; onSelect: (code: string) => void
}) {
  return (
    <details className="recall-reason-board">
      <summary>Поводы и количество пациентов <ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="recall-reason-groups">
        {groups.map(({ type, reasons }) => (
          <div key={type} role="group" aria-label={REASON_TYPES[type].label}>
            <ReasonMark segment={reasons[0].code} />
            {reasons.map(({ code, title, count }) => (
              <button type="button" key={code} aria-pressed={selected === code}
                onClick={() => onSelect(selected === code ? '' : code)}>
                <span>{title}</span><span className="tabular">{number(count)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </details>
  )
}

function FilterTag({ label, onRemove }: { label: string; onRemove: () => void }) {
  return <button type="button" className="recall-filter-tag" onClick={onRemove} aria-label={`Снять фильтр «${label}»`}>
    <span>{label}</span><X size={14} aria-hidden="true" />
  </button>
}
