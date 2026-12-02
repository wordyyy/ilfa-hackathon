import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download, Gift, HeartHandshake, Lightbulb, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Button, Card, CardHeader, ErrorBox, PageHeader, Pager, Skeleton } from '../components/ui'
import { api, type SegmentKind, type SegmentSummary } from '../lib/api'
import { ago, date, fullName, money, number, percent, plural } from '../lib/format'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'

const PAGE = 25
const DEFAULTS = { kind: 'behavior', code: '', q: '', page: 1 }
const pct = (v: number | null) => (v === null ? '—' : percent(v))
const patientsWord = (n: number) => plural(n, 'пациент', 'пациента', 'пациентов')

/** Все сегменты пациентов в одном месте: доля каждого и список пациентов — для рассылок и реактивации. */
export default function Segments() {
  const [params, setParams] = useListParams(DEFAULTS)
  const kind: SegmentKind = params.kind === 'reason' || params.kind === 'link' ? params.kind : 'behavior'
  const catalog = useQuery({ queryKey: ['segment-catalog'], queryFn: api.segmentCatalog })
  const list = kind === 'behavior' ? catalog.data?.behavior : kind === 'reason' ? catalog.data?.reasons : catalog.data?.links
  const selected = list?.find((s) => s.code === params.code)
  const panel = useRef<HTMLDivElement>(null)

  const scrollNext = useRef(false)

  const choose = (k: SegmentKind, code: string) => {
    if (k === kind && code === params.code) {  // сегмент уже выбран — просто подводим к списку
      panel.current?.scrollIntoView({ block: 'start' })
      return
    }
    scrollNext.current = true
    setParams({ kind: k, code, q: '' })
  }
  useEffect(() => {  // список лежит под карточками сегментов — после выбора подводим к нему
    if (!scrollNext.current) return
    scrollNext.current = false
    panel.current?.scrollIntoView({ block: 'start' })
  }, [kind, params.code])

  if (catalog.error) return <ErrorBox error={catalog.error} />
  if (!catalog.data) return <Skeleton className="h-96" />
  const data = catalog.data

  return (
    <>
      <PageHeader title="Сегменты пациентов"
        subtitle={`${number(data.patients)} ${patientsWord(data.patients)} · данные на ${date(data.as_of)} · нажмите на сегмент, чтобы получить список для рассылки`} />

      <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader title="По поведению" hint="Давность последнего визита × частота. Каждый пациент — ровно в одном сегменте" />
          <div className="flex h-2.5 gap-px overflow-hidden rounded-full px-6" role="img" aria-label="Доли сегментов в базе">
            {data.behavior.filter((s) => s.patients > 0).map((s, i, all) => (
              <div key={s.code} title={`${s.title} — ${pct(s.share)}`} style={{ flexGrow: s.patients, background: TONES[s.code] ?? '#a8a29e' }}
                className={clsx('h-full basis-0', i === 0 && 'rounded-l-full', i === all.length - 1 && 'rounded-r-full')} />
            ))}
          </div>
          <ul className="p-2">
            {data.behavior.map((s) => (
              <SegmentRow key={s.code} s={s} tone={TONES[s.code]} active={kind === 'behavior' && params.code === s.code}
                onClick={() => choose('behavior', s.code)} extra={`${pct(s.revenue_share)} выручки`} />
            ))}
          </ul>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="По поводу для связи"
            hint={`У пациента может быть несколько поводов${data.reason_as_of ? ` · расчёт на ${date(data.reason_as_of)}` : ''}`} />
          <ul className="p-2 pt-0">
            {data.reasons.map((s) => (
              <SegmentRow key={s.code} s={s} active={kind === 'reason' && params.code === s.code} onClick={() => choose('reason', s.code)} bar />
            ))}
          </ul>
        </Card>
        {data.links.length > 0 && (
          <Card className="overflow-hidden xl:col-span-2">
            <CardHeader title="По связке услуг"
              hint="Что обычно идёт следом за первым визитом. В списке — пациенты, которые были на первой услуге, а на вторую не пришли: им стоит напомнить" />
            <ul className="grid grid-cols-1 p-2 pt-0 xl:grid-cols-2">
              {data.links.map((s) => (
                <SegmentRow key={s.code} s={s} active={kind === 'link' && params.code === s.code} onClick={() => choose('link', s.code)}
                  description={`${number(s.happened ?? 0)} из ${number(s.base ?? 0)} пришли на вторую услугу за 90 дней`}
                  extra={pct(s.rate ?? null)} value={number(s.patients)} sub="напомнить" />
              ))}
            </ul>
          </Card>
        )}
      </div>

      {/* высота держится, пока список грузится: иначе странице некуда прокрутиться к нему */}
      <div ref={panel} className={clsx('scroll-mt-20 md:scroll-mt-6', selected && 'min-h-[calc(100vh-3rem)]')}>
        {selected
          ? <Members key={`${kind}:${selected.code}`} kind={kind} s={selected} q={params.q} page={params.page} setParams={setParams} />
          : (
            <Card className="p-8 text-center text-sm text-stone-500">
              {params.code ? 'Такого сегмента нет — выберите сегмент из списка выше.' : 'Выберите сегмент выше — здесь появятся его пациенты и рекомендации, что им предлагать.'}
            </Card>
          )}
      </div>
    </>
  )
}

/** Цвета сегментов по поведению: от «держим» (тёмная бронза) до «теряем» (тёплый красный) и «случайных» (серый). */
const TONES: Record<string, string> = {
  loyal: '#6f5238', growing: '#a8825c', new: '#d8c19f', cooling: '#e0a84f', episodic: '#a8a29e', lost: '#d9776a', casual: '#d6d3d1',
}

function SegmentRow({ s, active, onClick, tone, extra, bar, description, value, sub }: {
  s: SegmentSummary; active: boolean; onClick: () => void; tone?: string; extra?: string; bar?: boolean
  description?: string; value?: string; sub?: string  // свои подписи вместо «доля базы · пациентов»
}) {
  return (
    <li>
      <button type="button" onClick={onClick} aria-pressed={active}
        className={clsx('flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left transition-colors',
          active ? 'bg-brand-50 ring-1 ring-brand-500/30 ring-inset' : 'hover:bg-stone-50')}>
        {tone && <span className="size-2.5 shrink-0 rounded-full" style={{ background: tone }} />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-stone-900">{s.title}</span>
          <span className="mt-0.5 block text-xs text-stone-500">{description ?? s.description}</span>
        </span>
        {extra && <span className="tabular hidden w-28 shrink-0 text-right text-xs text-stone-500 sm:block">{extra}</span>}
        {bar && (
          <span className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-stone-100 sm:block">
            <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.round((s.share ?? 0) * 100))}%` }} />
          </span>
        )}
        <span className="w-16 shrink-0 text-right">
          <span className="tabular block text-sm font-semibold text-stone-900">{value ?? pct(s.share)}</span>
          <span className="tabular block text-xs text-stone-500">{sub ?? `${number(s.patients)} пац.`}</span>
        </span>
      </button>
    </li>
  )
}

function Members({ kind, s, q: query, page: pageParam, setParams }: {
  kind: SegmentKind; s: SegmentSummary; q: string; page: number; setParams: (patch: Partial<typeof DEFAULTS>) => void
}) {
  const page = Math.max(0, pageParam - 1)
  const [q, setQ] = useState(query)
  const { row, from } = useRowLink()

  useEffect(() => {  // поиск уходит в адрес с небольшой задержкой
    const t = setTimeout(() => { if (q.trim() !== query) setParams({ q: q.trim() }) }, 250)
    return () => clearTimeout(t)
  }, [q, query, setParams])

  const { data, error, isFetching } = useQuery({
    queryKey: ['segment-patients', kind, s.code, query, page],
    queryFn: () => api.segmentPatients(kind, s.code, { q: query, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })
  const pages = data ? Math.ceil(data.total / PAGE) : 0
  const empty = data?.items.length === 0
  useEffect(() => {  // страница из адреса оказалась за концом списка — переходим на последнюю
    if (empty && pages > 0 && page > 0) setParams({ page: pages })
  }, [empty, pages, page, setParams])

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-stone-900">{s.title}</h2>
          <p className="mt-0.5 text-[13px] text-stone-500">{s.description}</p>
          <p className="mt-2 text-[13px] text-stone-700">
            <span className="font-semibold text-stone-900">{number(s.patients)}</span> {patientsWord(s.patients)}, {pct(s.share)} базы ·
            {' '}можно написать <span className="font-semibold text-stone-900">{number(s.reachable)}</span> (есть телефон и согласие)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {kind === 'reason' && (
            <Link to={`/queue?seg=${s.code}`}
              className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
              <HeartHandshake className="size-4" /> В очередь возврата
            </Link>
          )}
          <a href={api.segmentExportUrl(kind, s.code, { q: query })} download
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
            <Download className="size-4" /> Скачать Excel
          </a>
        </div>
      </div>

      {(s.action || s.offer) && (
        <div className="mx-5 mt-4 grid gap-3 rounded-xl bg-brand-50/60 p-4 text-[13px] sm:mx-6 sm:grid-cols-2">
          {s.action && (
            <div className="flex gap-2.5">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-600" />
              <div><div className="font-medium text-stone-900">Что делать</div><div className="text-stone-700">{s.action}</div></div>
            </div>
          )}
          {s.offer && (
            <div className="flex gap-2.5">
              <Gift className="mt-0.5 size-4 shrink-0 text-brand-600" />
              <div><div className="font-medium text-stone-900">Что предлагать</div><div className="text-stone-700">{s.offer}</div></div>
            </div>
          )}
        </div>
      )}

      <label className="relative mx-5 mt-4 block sm:mx-6 sm:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск в сегменте: фамилия, имя или телефон"
          className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-3 pl-9 text-sm outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
      </label>

      {error ? <div className="p-5"><ErrorBox error={error} /></div> : (
        <div className={clsx('mt-4 overflow-x-auto transition-opacity', isFetching && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-stone-100 bg-stone-50/60 text-left text-xs font-medium text-stone-500">
                <th className="px-5 py-3 font-medium sm:px-6">Пациент</th>
                <th className="hidden px-5 py-3 font-medium md:table-cell">Телефон</th>
                <th className="hidden px-5 py-3 text-right font-medium sm:table-cell">Визитов</th>
                <th className="px-5 py-3 text-right font-medium">LTV</th>
                <th className="hidden px-5 py-3 font-medium sm:table-cell">Последний визит</th>
                <th className="hidden px-5 py-3 font-medium lg:table-cell">{kind === 'reason' ? 'Сегмент' : 'Повод для связи'}</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((p) => (
                <tr key={p.id} {...row(p.id)} className="cursor-pointer border-b border-stone-100 last:border-0 hover:bg-brand-50/40">
                  <td className="px-5 py-3 sm:px-6">
                    <div className="flex items-center gap-3">
                      <Avatar p={p} />
                      <div className="min-w-0">
                        <Link to={cardUrl(p.id, from)} className="font-medium text-stone-900 hover:text-brand-700 focus-visible:underline">{fullName(p)}</Link>
                        <div className="text-xs text-stone-500 sm:hidden">был {ago(p.days_since_last)}</div>
                        <div className="text-xs text-stone-500 md:hidden">{p.phone ?? (p.consent ? 'нет телефона' : 'нет согласия на сообщения')}</div>
                      </div>
                    </div>
                  </td>
                  <td className="tabular hidden px-5 py-3 whitespace-nowrap md:table-cell">
                    {p.phone ?? <span className="text-xs text-amber-700">{p.consent ? 'нет телефона' : 'нет согласия'}</span>}
                  </td>
                  <td className="tabular hidden px-5 py-3 text-right text-stone-700 sm:table-cell">{p.visits}</td>
                  <td className="tabular px-5 py-3 text-right font-medium whitespace-nowrap text-stone-900">{money(p.ltv)}</td>
                  <td className="hidden px-5 py-3 sm:table-cell">
                    <div className="text-stone-700">{date(p.last_visit)}</div>
                    <div className="text-xs text-stone-500">{ago(p.days_since_last)}</div>
                  </td>
                  <td className="hidden px-5 py-3 text-stone-700 lg:table-cell">
                    {(kind === 'reason' ? p.behavior : p.reason) ?? <span className="text-stone-400">нет повода</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.total === 0 && (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center text-sm text-stone-500">
              {query.trim() ? <>Никого не нашли по запросу «{query.trim()}» в этом сегменте.<Button variant="secondary" onClick={() => setQ('')}>Сбросить поиск</Button></>
                : 'В этом сегменте сейчас нет пациентов.'}
            </div>
          )}
          <Pager page={page} pages={pages} onChange={(n) => setParams({ page: n + 1 })} />
        </div>
      )}
    </Card>
  )
}
