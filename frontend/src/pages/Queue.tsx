import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Baby, Download, PhoneOff, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Badge, Button, Card, ErrorBox, PageHeader, Pager, Skeleton } from '../components/ui'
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
          <a href={api.queueExportUrl({ segment, q: params.q, ready })} download
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
            <Download className="size-4" /> Скачать Excel
          </a>
        }
      />
      {error ? <ErrorBox error={error} /> : (
        <>
          {/* на телефоне поводы — одна строка с прокруткой вбок, на большом экране — ровная сетка */}
          <div ref={chips} className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_85%,transparent)] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 sm:[mask-image:none] lg:grid-cols-5">
            <Chip active={segment === null} onClick={() => pick(null)} label="Все" count={segments.data?.total} />
            {segments.data?.segments.filter((s) => s.count > 0).map((s) => (
              <Chip key={s.code} active={segment === s.code} onClick={() => pick(s.code)} label={s.title} count={s.count} />
            ))}
          </div>
          {current && (
            <p className="mb-4 text-sm text-stone-500">
              {current.description}. Средний LTV в сегменте — {money(current.avg_ltv)}.
            </p>
          )}
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label className="relative block w-full max-w-sm">
              <span className="sr-only">Поиск в очереди</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Фамилия, имя или телефон"
                className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-3 pl-9 text-sm outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-stone-700">
              <input type="checkbox" checked={ready} onChange={(e) => setParams({ ready: e.target.checked })} className="size-4 accent-brand-600" />
              Готовы к контакту{queue.data && !ready ? ` · ${number(queue.data.ready_total)}` : ''}
            </label>
            {filtered && queue.data && (
              <span className="text-sm text-stone-500">Найдено: {number(queue.data.total)}</span>
            )}
          </div>
          {!queue.data ? <Skeleton className="h-96" /> : (
            <Card className={clsx('overflow-x-auto transition-opacity', queue.isFetching && 'opacity-70')}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
                    <th className="px-5 py-3 font-medium">Пациент</th>
                    <th className="hidden px-5 py-3 font-medium sm:table-cell">Повод</th>
                    <th className="hidden px-5 py-3 text-right font-medium sm:table-cell">LTV</th>
                    <th className="hidden px-5 py-3 font-medium sm:table-cell">Был</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.data.items.map((q) => (
                    <tr key={q.patient_id} {...row(q.patient_id)}
                      className="cursor-pointer border-b border-stone-100 align-top last:border-0 hover:bg-brand-50/40">
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-3 sm:items-center">
                          <Avatar p={{ id: q.patient_id, last_name: q.last_name, first_name: q.first_name }} />
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-stone-900">
                              <Link to={cardUrl(q.patient_id, from)} className="hover:text-brand-700 focus-visible:underline">{fullName(q)}</Link>
                              {q.is_child && <Baby className="size-3.5 text-sky-500" aria-label="ребёнок"><title>Ребёнок</title></Baby>}
                            </div>
                            <div className="text-xs text-stone-500">
                              {q.phone ?? <span className="inline-flex items-center gap-1 text-amber-700"><PhoneOff className="size-3" /> нет телефона</span>}
                            </div>
                            <div className="mt-1.5 sm:hidden">  {/* на телефоне повод — под именем, без отдельной колонки */}
                              <Badge tone={q.status === 'needs_review' ? 'amber' : 'brand'}>{q.segment_title}</Badge>
                              {q.status === 'no_template' && <span className="ml-1 text-xs text-amber-700">Нет шаблона</span>}
                              <div className="mt-1.5 text-[13px] text-stone-700">{q.reason}</div>
                              <div className="mt-1.5 text-xs text-stone-500"><span className="font-medium text-stone-700">{money(q.ltv)}</span> · был {ago(q.days_since_last)}</div>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden max-w-md px-5 py-3.5 sm:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={q.status === 'needs_review' ? 'amber' : 'brand'}>{q.segment_title}</Badge>
                          {q.status === 'no_template' && <span className="text-xs text-amber-700">Нет шаблона</span>}
                          {q.other_segments.length > 0 && (
                            <span className="text-xs text-stone-500">
                              +{q.other_segments.length} {plural(q.other_segments.length, 'повод', 'повода', 'поводов')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 text-[13px] text-stone-700">{q.reason}</div>
                      </td>
                      <td className="tabular hidden px-5 py-3.5 text-right font-medium text-stone-900 sm:table-cell">{money(q.ltv)}</td>
                      <td className="hidden px-5 py-3.5 whitespace-nowrap text-stone-500 sm:table-cell">{ago(q.days_since_last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {queue.data.items.length === 0 && (filtered ? (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm text-stone-500">
                  {params.q ? `В очереди никого не нашли по запросу «${params.q}».` : 'В этой выборке пока нет пациентов, готовых к контакту.'}
                  <Button variant="secondary" onClick={() => { setText(''); setParams({ q: '', ready: false }) }}>Сбросить фильтры</Button>
                </div>
              ) : (
                <div className="px-6 py-12 text-center text-sm text-stone-500">В очереди нет пациентов по выбранному поводу.</div>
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
    <button onClick={onClick} aria-pressed={active}
      className={clsx('inline-flex shrink-0 items-center justify-between gap-2 rounded-full border px-3.5 py-1.5 text-left text-sm leading-tight font-medium whitespace-nowrap transition-colors sm:rounded-xl sm:py-2 sm:whitespace-normal',
        active ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300')}>
      {label}
      {count !== undefined && (
        <span className={clsx('tabular shrink-0 rounded-full px-1.5 py-0.5 text-xs', active ? 'bg-white/20' : 'bg-stone-100 text-stone-500')}>{number(count)}</span>
      )}
    </button>
  )
}
