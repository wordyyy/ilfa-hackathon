import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Baby, Download, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Card, ContactBadge, ErrorBox, inputClass, PageHeader, Pager, Segmented, Skeleton } from '../components/ui'
import { buttonClass } from '../lib/ui'
import { api } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'

const PAGE = 25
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

  return (
    <>
      <PageHeader
        title="Возврат пациентов"
        subtitle={segments.data
          ? `${number(segments.data.total)} ${plural(segments.data.total, 'пациент', 'пациента', 'пациентов')} в очереди · расчёт на ${date(segments.data.as_of)}`
          : ' '}
        action={
          <a href={api.queueExportUrl({ segment, q: params.q, ready })} download className={buttonClass('secondary')}>
            <Download className="size-4" /> Скачать Excel
          </a>
        }
      />
      {error ? <ErrorBox error={error} onRetry={() => { segments.refetch(); queue.refetch() }} /> : (
        <>
          {/* на телефоне поводы — одна строка с прокруткой вбок, на большом экране — ровная сетка */}
          <div ref={chips} role="group" aria-label="Повод для связи"
            className="-mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_85%,transparent)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 sm:[mask-image:none]">
            <Chip active={segment === null} onClick={() => pick(null)} label="Все" count={segments.data?.total} />
            {segments.data?.segments.filter((s) => s.count > 0).map((s) => (
              <Chip key={s.code} active={segment === s.code} onClick={() => pick(s.code)} label={s.title} count={s.count} />
            ))}
          </div>
          {current && (
            <p className="mb-3 text-[13px] text-stone-600">
              {current.description}. Средняя сумма визитов в сегменте — {money(current.avg_ltv)}.
            </p>
          )}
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
            {filtered && queue.data && (
              <span className="tabular text-[13px] text-stone-500" role="status">Найдено: {number(queue.data.total)}</span>
            )}
          </div>
          {!queue.data ? <Skeleton className="h-96" /> : (
            <Card className={clsx('overflow-x-auto transition-opacity duration-150', queue.isFetching && 'opacity-60')}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="hidden border-b border-stone-200 bg-stone-50 text-left text-[12px] tracking-[0.01em] text-stone-500 sm:table-row">
                    <th className="px-4 py-2.5 font-medium sm:pl-5">Пациент</th>
                    <th className="hidden px-3 py-2.5 font-medium md:table-cell">Связь</th>
                    <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Повод</th>
                    <th className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap lg:table-cell">Сумма визитов</th>
                    <th className="hidden px-4 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:pr-5">Последний визит</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.data.items.map((q) => (
                    <tr key={q.patient_id} {...row(q.patient_id)}
                      className="cursor-pointer border-b border-stone-100 align-top transition-colors duration-100 last:border-0 hover:bg-stone-50">
                      <td className="px-4 py-2.5 sm:pl-5">
                        <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                          <Link to={cardUrl(q.patient_id, from)} className="underline-offset-4 hover:text-brand-700 hover:underline">{fullName(q)}</Link>
                          {q.is_child && <Baby className="size-3.5 shrink-0 text-sky-600" aria-label="ребёнок"><title>Ребёнок</title></Baby>}
                        </div>
                        {q.phone && <div className="tabular mt-0.5 text-[12px] text-stone-500">{q.phone}</div>}
                        <div className="mt-2 space-y-1.5 sm:hidden">  {/* на телефоне строка — карточка: связь, повод, сумма */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ContactBadge p={q} />
                            <Badge tone={q.status === 'needs_review' ? 'amber' : 'brand'}>{q.segment_title}</Badge>
                            {q.status === 'no_template' && <span className="text-[12px] text-amber-800">нет шаблона</span>}
                          </div>
                          <div className="line-clamp-2 text-[13px] text-stone-700">{q.reason}</div>
                          <div className="tabular text-[12px] text-stone-500"><span className="font-medium text-stone-700">{money(q.ltv)}</span> · был {ago(q.days_since_last)}</div>
                        </div>
                      </td>
                      <td className="hidden px-3 py-2.5 md:table-cell"><ContactBadge p={q} /></td>
                      <td className="hidden max-w-[30rem] px-3 py-2.5 sm:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="md:hidden"><ContactBadge p={q} /></span>
                          <Badge tone={q.status === 'needs_review' ? 'amber' : 'brand'}>{q.segment_title}</Badge>
                          {q.status === 'no_template' && <span className="text-[12px] text-amber-800">нет шаблона</span>}
                          {q.other_segments.length > 0 && (
                            <span className="text-[12px] text-stone-500">
                              +{q.other_segments.length} {plural(q.other_segments.length, 'повод', 'повода', 'поводов')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate text-[13px] text-stone-600" title={q.reason}>{q.reason}</div>
                      </td>
                      <td className="tabular hidden px-3 py-2.5 text-right font-medium whitespace-nowrap text-stone-900 lg:table-cell">{money(q.ltv)}</td>
                      <td className="tabular hidden px-4 py-2.5 text-right whitespace-nowrap text-stone-600 sm:table-cell sm:pr-5">{ago(q.days_since_last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {queue.data.items.length === 0 && (filtered ? (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-stone-600">
                  {params.q ? `В очереди никого не нашли по запросу «${params.q}».` : 'В этой выборке пока нет пациентов, готовых к контакту.'}
                  <Button variant="secondary" onClick={() => { setText(''); setParams({ q: '', ready: false }) }}>Сбросить фильтры</Button>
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
