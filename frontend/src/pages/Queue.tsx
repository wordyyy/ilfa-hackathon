import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Baby, Clock, Download, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, ContactBadge, ErrorBox, inputClass, OutcomeStamp, PageHeader, Pager, ReasonMark, ReasonSquare, Segmented, Skeleton } from '../components/ui'
import { buttonClass } from '../lib/ui'
import { api, CHANNEL_TITLES, type QueueItem, type SegmentInfo } from '../lib/api'
import { ago, date, dateTime, fullName, inDays, money, number, plural } from '../lib/format'
import { REASON_TYPES, reasonType, type ReasonType } from '../lib/reasons'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'

const PAGE = 25
const TYPE_ORDER: ReasonType[] = ['treatment', 'control', 'prevention', 'retention', 'review']
const LAST_KEY = 'last-patient'  // карточка запоминает себя — очередь подсвечивает строку при возврате
const DEFAULTS = { seg: '', q: '', ready: false, page: 1 }

export default function Queue() {
  const [params, setParams] = useListParams(DEFAULTS)
  const { seg, ready } = params
  const segment = seg || null
  const page = Math.max(0, params.page - 1)
  const [text, setText] = useState(params.q)
  const [syncedQ, setSyncedQ] = useState(params.q)
  if (params.q !== syncedQ) {  // адрес поменялся снаружи (меню, «назад», сброс) — показываем его в поле поиска
    setSyncedQ(params.q)
    if (text.trim() !== params.q) setText(params.q)
  }
  const { row, from } = useRowLink()

  useEffect(() => {  // поиск уходит в адрес с небольшой задержкой, чтобы не дёргать сервер на каждую букву
    const t = setTimeout(() => { if (text.trim() !== params.q) setParams({ q: text.trim() }) }, 250)
    return () => clearTimeout(t)
  }, [text, params.q, setParams])

  const segments = useQuery({ queryKey: ['segments'], queryFn: api.segments })
  const known = !segment || !!segments.data?.segments.some((s) => s.code === segment)
  const queue = useQuery({
    queryKey: ['queue', segment, params.q, ready, page],
    queryFn: () => api.queue({ segment, q: params.q, ready, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
    enabled: !segment || (!!segments.data && known),
  })

  useEffect(() => {  // повод из старой закладки, которого больше нет, — показываем всю очередь вместо ошибки
    if (segments.data && !known) setParams({ seg: '' })
  }, [segments.data, known, setParams])

  const total = queue.data?.total ?? 0
  const empty = queue.data?.items.length === 0
  useEffect(() => {  // список сократился (пациентам написали) — со страницы за концом переходим на последнюю
    if (empty && total > 0 && page > 0) setParams({ page: Math.ceil(total / PAGE) })
  }, [empty, total, page, setParams])

  const pick = (code: string | null) => setParams({ seg: code ?? '' })
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => {  // на телефоне выбранный повод из конца строки должен быть виден, а не за краем экрана
    chips.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [segment, segments.data])
  const current = segments.data?.segments.find((s) => s.code === segment)
  const error = segments.error ?? queue.error
  const filtered = !!params.q || ready
  const [lastId] = useState(() => { try { return Number(sessionStorage.getItem(LAST_KEY)) || null } catch { return null } })
  const table = useRef<HTMLTableSectionElement>(null)
  const scrolled = useRef(false)  // к строке прокручиваем один раз — при возврате, а не при каждом обновлении списка
  const items = queue.data?.items
  useEffect(() => {  // вернулись из карточки — показываем строку, на которой остановились
    if (!items || !lastId || scrolled.current) return
    scrolled.current = true
    table.current?.querySelector(`[data-patient="${lastId}"]`)?.scrollIntoView({ block: 'center' })
  }, [items, lastId])
  const groups = TYPE_ORDER.map((type) => ({ type, items: (segments.data?.segments ?? []).filter((s) => s.count > 0 && reasonType(s.code) === type) }))
    .filter((g) => g.items.length)
  const reset = () => { setText(''); setParams({ seg: '', q: '', ready: false }) }

  return (
    <>
      <PageHeader
        title="Возврат пациентов"
        subtitle={segments.data
          ? `${number(segments.data.total)} ${plural(segments.data.total, 'пациент', 'пациента', 'пациентов')} в очереди · поводы рассчитаны на ${date(segments.data.as_of)} — последнюю дату визитов в данных`
          : ' '}
        action={
          <a href={api.queueExportUrl({ segment, q: params.q, ready })} download className={buttonClass('secondary')}>
            <Download className="size-4" /> Скачать Excel
          </a>
        }
      />
      {error ? <ErrorBox error={error} onRetry={() => { segments.refetch(); queue.refetch() }} /> : (
        <>
          {/* Поиск и «кого показывать» — над доской поводов: сначала сужаем список, потом выбираем повод */}
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <label className="relative block w-full sm:max-w-sm">
              <span className="sr-only">Поиск в очереди</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-500" />
              <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Фамилия, имя или телефон"
                className={clsx(inputClass, 'h-9 py-0 pl-9')} />
            </label>
            <Segmented label="Кого показывать" value={ready ? 'ready' : 'all'} onChange={(v) => setParams({ ready: v === 'ready' })}
              options={[
                { value: 'all', label: 'Все' },
                { value: 'ready', label: <>Готовы к контакту{queue.data ? <span className="tabular"> · {number(ready ? queue.data.total : queue.data.ready_total)}</span> : null}</> },
              ]} />
          </div>
          {/* Поводы по стоматологической сути: на большом экране — доска по типам (она же легенда цветов),
              на телефоне — строка кнопок с прокруткой */}
          <div ref={chips} role="group" aria-label="Повод для связи" className="mb-3">
            <div className="-mx-4 flex items-center gap-x-4 gap-y-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 lg:hidden">
              <Chip active={segment === null} onClick={() => pick(null)} label="Все поводы" count={segments.data?.total} />
              {groups.map((g) => (
                <div key={g.type} role="group" aria-label={REASON_TYPES[g.type].label} className="flex shrink-0 items-center gap-1.5">
                  <ReasonMark segment={g.items[0].code} className="mr-0.5" />
                  <div className="flex gap-1">
                    {g.items.map((s) => <Chip key={s.code} active={segment === s.code} onClick={() => pick(s.code)} label={s.title} count={s.count} />)}
                  </div>
                </div>
              ))}
            </div>
            <ReasonBoard groups={groups} segment={segment} total={segments.data?.total} onPick={pick} />
          </div>
          {/* активные фильтры и порядок — словами, каждый снимается отдельно */}
          <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-stone-600" role="status">
            {queue.data && <span className="tabular font-medium text-stone-900">Показано {number(queue.data.total)}</span>}
            {current && <FilterTag label={`Повод: ${current.title}`} onRemove={() => pick(null)} />}
            {ready && <FilterTag label="Готовы к контакту" onRemove={() => setParams({ ready: false })} />}
            {params.q && <FilterTag label={`Поиск: «${params.q}»`} onRemove={() => { setText(''); setParams({ q: '' }) }} />}
            <span className="text-stone-500">· сначала важные поводы, затем ценные пациенты</span>
            {(current || filtered) && <button type="button" onClick={reset} className="ml-1 font-medium text-brand-700 underline underline-offset-4 hover:text-brand-900">Сбросить всё</button>}
          </div>
          {current && <p className="mb-3 text-[13px] text-stone-600">{current.description}. Средняя сумма визитов в группе — {money(current.avg_ltv)}.</p>}
          {!queue.data ? <Skeleton className="h-[36rem]" /> : (
            <Card className={clsx('overflow-x-auto transition-opacity duration-150', queue.isFetching && 'opacity-60')}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="hidden border-b border-stone-200 bg-stone-50 text-left text-[12px] text-stone-600 sm:table-row">
                    <th className="px-4 py-2.5 font-medium sm:pl-5">Повод</th>
                    <th className="px-3 py-2.5 font-medium">Пациент</th>
                    <th className="hidden px-3 py-2.5 font-medium lg:table-cell">Основание и срок</th>
                    <th className="hidden px-3 py-2.5 font-medium whitespace-nowrap xl:table-cell">Последний контакт</th>
                    <th className="hidden px-3 py-2.5 font-medium md:table-cell">Связь</th>
                    <th className="hidden px-4 py-2.5 text-right font-medium whitespace-nowrap sm:pr-5 2xl:table-cell">Сумма визитов</th>
                  </tr>
                </thead>
                <tbody ref={table}>
                  {queue.data.items.map((q) => <Row key={q.patient_id} q={q} from={from} row={row(q.patient_id)} selected={q.patient_id === lastId} today={inDays(0)} />)}
                </tbody>
              </table>
              {queue.data.items.length === 0 && (filtered ? (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-stone-600">
                  {params.q ? `В очереди никого не нашли по запросу «${params.q}».` : 'В этой выборке пока нет пациентов, готовых к контакту.'}
                  <Button variant="secondary" onClick={reset}>Сбросить фильтры</Button>
                </div>
              ) : (
                <div className="px-6 py-12 text-center text-sm text-stone-600">В очереди нет пациентов по выбранному поводу.</div>
              ))}
              <Pager page={page} pages={Math.ceil(queue.data.total / PAGE)} onChange={(p) => setParams({ page: p + 1 })} />
            </Card>
          )}
        </>
      )}
    </>
  )
}

/** Строка очереди читается как решение: какой повод → кто → насколько срочно → когда трогали → можно ли писать. */
function Row({ q, from, row, selected, today }: { q: QueueItem; from: string; row: ReturnType<ReturnType<typeof useRowLink>['row']>; selected: boolean; today: string }) {
  const type = REASON_TYPES[reasonType(q.segment)]
  const controlOverdue = !!q.due_date && q.due_date < today  // как в «Задачах»: срок прошёл относительно сегодняшнего дня
  return (
    <tr data-patient={q.patient_id} aria-current={selected ? 'true' : undefined} {...row}
      className={clsx('cursor-pointer border-b border-stone-100 align-top transition-colors duration-100 last:border-0',
        selected ? 'animate-row-flash bg-row-selected shadow-[inset_3px_0_0_var(--color-brand-600)] hover:bg-row-selected' : 'hover:bg-stone-50')}>
      <td className="hidden max-w-[19rem] px-4 py-2.5 sm:table-cell sm:pl-5">
        <div className={clsx('flex items-baseline gap-2', type.text)}>
          <ReasonSquare segment={q.segment} className="translate-y-[-1px]" />
          <span className="min-w-0 truncate font-semibold text-stone-900"><span className="sr-only">{type.label}: </span>{q.segment_title}</span>
          {q.other_segments.length > 0 && <span className="shrink-0 text-[12px] text-stone-500">+{q.other_segments.length}</span>}
        </div>
        <div className="mt-0.5 truncate pl-4 text-[12.5px] text-stone-600" title={q.reason}>
          {q.status === 'no_template' && <span className="font-medium text-stone-700">свой текст · </span>}
          {selected && <span className="font-semibold text-brand-800">открывали последним · </span>}{q.reason}
        </div>
      </td>
      <td className="px-4 py-3 sm:px-3 sm:py-2.5">
        <div className="flex items-center gap-1.5 font-semibold text-stone-900">
          <Link to={cardUrl(q.patient_id, from)} className="underline-offset-4 hover:text-brand-700 hover:underline sm:whitespace-nowrap">{fullName(q)}</Link>
          {q.is_child && <Baby className="size-3.5 shrink-0 text-sky-700" aria-label="ребёнок"><title>Ребёнок</title></Baby>}
        </div>
        <div className="tabular mt-0.5 text-[12px] text-stone-600">был {ago(q.days_since_last)}<span className="2xl:hidden"> · {money(q.ltv)}</span></div>
        <div className="mt-1.5 sm:hidden">  {/* на телефоне строка — карточка: повод, связь, основание */}
          <div className="flex items-baseline gap-2 text-[13px]">
            <ReasonSquare segment={q.segment} className={type.text} />
            <span className="font-semibold text-stone-900"><span className="sr-only">{type.label}: </span>{q.segment_title}</span>
          </div>
          <div className="mt-0.5 line-clamp-2 pl-4 text-[12.5px] text-stone-600">{q.status === 'no_template' && <span className="font-medium text-stone-700">свой текст · </span>}{q.reason}</div>
        </div>
        <div className="mt-1.5 md:hidden"><ContactBadge p={q} /></div>
        {q.service && <div className="mt-1 line-clamp-1 text-[12px] text-stone-600 lg:hidden">{q.service}</div>}
      </td>
      <td className="hidden max-w-[15rem] px-3 py-2.5 lg:table-cell">
        <div className="truncate text-[13px] text-stone-800" title={q.service ?? undefined}>{q.service ?? 'услуга не указана'}</div>
        <div className="tabular mt-0.5 text-[12px] text-stone-600">
          {q.event_date ? <>визит {date(q.event_date)}{q.event_days != null && <> · {q.event_days} дн. назад</>}</> : 'дата не указана'}
          {q.due_date && (controlOverdue
            ? <span className="font-semibold text-overdue"> · <Clock className="inline size-3 -translate-y-px" aria-hidden="true" /> контроль просрочен с {date(q.due_date)}</span>
            : <span className="font-medium text-reason-control"> · контроль до {date(q.due_date)}</span>)}
        </div>
      </td>
      <td className="hidden px-3 py-2.5 text-[12.5px] xl:table-cell">
        {q.last_contact ? (
          <>
            <OutcomeStamp outcome={q.last_contact.outcome} />
            <div className="tabular mt-1 text-stone-600">{dateTime(q.last_contact.date)} · {CHANNEL_TITLES[q.last_contact.channel] ?? q.last_contact.channel}</div>
          </>
        ) : <span className="text-stone-500">не было</span>}
      </td>
      <td className="hidden px-3 py-2.5 md:table-cell"><ContactBadge p={q} /></td>
      <td className="tabular hidden px-4 py-2.5 text-right font-medium whitespace-nowrap text-stone-900 sm:pr-5 2xl:table-cell">{money(q.ltv)}</td>
    </tr>
  )
}

/** Доска поводов: колонка на тип (лечение, контроль, профилактика, удержание, сверка), цветной рейтер сверху,
    поводы с числами столбиком — читается как легенда и работает как фильтр. */
function ReasonBoard({ groups, segment, total, onPick }: {
  groups: { type: ReasonType; items: SegmentInfo[] }[]; segment: string | null; total?: number; onPick: (code: string | null) => void
}) {
  const item = (active: boolean) => clsx('press flex min-h-8 w-full cursor-pointer items-baseline justify-between gap-3 px-2 py-1.5 text-left text-[13px] leading-[1.3] font-medium',
    active ? 'bg-graphite text-white' : 'text-stone-800 hover:bg-stone-100')
  const count = (active: boolean) => clsx('tabular shrink-0 text-[12px]', active ? 'text-white/75' : 'text-stone-500')
  return (
    <div className="hidden lg:block">
      <div className="mb-1.5 flex items-center gap-3">
        <button type="button" onClick={() => onPick(null)} aria-pressed={segment === null}
          className={clsx('press inline-flex h-8 cursor-pointer items-center gap-2 border px-2.5 text-[13px] font-medium',
            segment === null ? 'border-graphite bg-graphite text-white' : 'border-stone-300 bg-white text-stone-800 hover:border-stone-400')}>
          Все поводы {total !== undefined && <span className={count(segment === null)}>{number(total)}</span>}
        </button>
        <span className="text-[12.5px] text-stone-600">или выберите повод — колонки сгруппированы по стоматологической сути</span>
      </div>
    <div className="grid border border-stone-200 bg-white" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0,1fr))` }}>
      {groups.map((g) => (
        <div key={g.type} role="group" aria-label={REASON_TYPES[g.type].label}
          className={clsx('border-t-[3px] p-2 not-first:border-l not-first:border-l-stone-200', g.type === 'review' ? 'border-t-reason-review [border-top-style:dashed]' : REASON_TYPES[g.type].border)}>
          <ReasonMark segment={g.items[0].code} className="mb-1.5 px-2" />
          <div className="space-y-px">
            {g.items.map((s) => (
              <button key={s.code} type="button" onClick={() => onPick(s.code)} aria-pressed={segment === s.code} className={item(segment === s.code)}>
                <span className="min-w-0 hyphens-auto wrap-anywhere">{s.title}</span>
                <span className={count(segment === s.code)}>{number(s.count)}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
    </div>
  )
}

function FilterTag({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex h-7 items-center gap-1 border border-stone-300 bg-white pr-0.5 pl-2 text-[12.5px] font-medium text-stone-800">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Снять фильтр: ${label}`} className="grid size-6 cursor-pointer place-items-center text-stone-500 hover:bg-stone-100 hover:text-stone-900">
        <X className="size-3.5" />
      </button>
    </span>
  )
}

function Chip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={clsx('press inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 border px-2.5 text-[13px] font-medium whitespace-nowrap',
        active ? 'border-graphite bg-graphite text-white' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400 hover:text-stone-900')}>
      {label}
      {count !== undefined && (
        <span className={clsx('tabular text-[12px]', active ? 'text-stone-300' : 'text-stone-500')}>{number(count)}</span>
      )}
    </button>
  )
}
