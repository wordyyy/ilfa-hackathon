import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Download, Gift, HeartHandshake, Lightbulb, Search } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Button, Card, ErrorBox, PageHeader, Pager, Skeleton } from '../components/ui'
import { api, type SegmentKind, type SegmentSummary } from '../lib/api'
import { ago, date, fullName, money, moneyCompact, number, percent, plural } from '../lib/format'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'

const PAGE = 25
const DEFAULTS = { kind: 'behavior', code: '', q: '', page: 1 }
const pct = (v: number | null) => (v === null ? '—' : percent(v))
const patientsWord = (n: number) => plural(n, 'пациент', 'пациента', 'пациентов')

/** Все сегменты пациентов в одном месте: доля каждого и список пациентов — для рассылок и реактивации. */
export default function Segments() {
  const [params, setParams] = useListParams(DEFAULTS)
  const kind: SegmentKind = params.kind === 'reason' ? 'reason' : 'behavior'
  const catalog = useQuery({ queryKey: ['segment-catalog'], queryFn: api.segmentCatalog })
  const list = kind === 'behavior' ? catalog.data?.behavior : catalog.data?.reasons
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

      <Group title="По поведению" hint="Давность последнего визита × частота. Каждый пациент входит ровно в один сегмент — доли в сумме дают 100 %">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {data.behavior.map((s) => (
            <SegmentCard key={s.code} s={s} active={kind === 'behavior' && params.code === s.code} onClick={() => choose('behavior', s.code)}
              footer={`${pct(s.revenue_share)} выручки · LTV ${moneyCompact(s.avg_ltv)}`} />
          ))}
        </div>
      </Group>

      <Group title="По поводу для связи" hint="Причина написать из истории лечения. У пациента может быть несколько поводов, поэтому доли в сумме больше 100 %">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.reasons.map((s) => (
            <SegmentCard key={s.code} s={s} active={kind === 'reason' && params.code === s.code} onClick={() => choose('reason', s.code)} />
          ))}
        </div>
      </Group>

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

function Group({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="text-[15px] font-semibold text-stone-900">{title}</h2>
      <p className="mt-0.5 mb-3 text-[13px] text-stone-500">{hint}</p>
      {children}
    </section>
  )
}

function SegmentCard({ s, active, onClick, footer }: { s: SegmentSummary; active: boolean; onClick: () => void; footer?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={clsx('flex h-full flex-col rounded-2xl border bg-white p-4 text-left shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors',
        active ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-stone-200/80 hover:border-brand-500/60')}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-stone-900">{s.title}</span>
        <span className="tabular shrink-0 text-sm font-semibold text-stone-900">{pct(s.share)}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100">
        <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, Math.round((s.share ?? 0) * 100))}%` }} />
      </div>
      <div className="tabular mt-2 text-[13px] text-stone-700">{number(s.patients)} {patientsWord(s.patients)}</div>
      <div className="mt-1 text-xs text-stone-500">{s.description}</div>
      {footer && <div className="tabular mt-auto pt-2 text-xs text-stone-500">{footer}</div>}
    </button>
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
          <p className="mt-0.5 text-[13px] text-stone-500">
            {s.description} · {number(s.patients)} {patientsWord(s.patients)}, {pct(s.share)} базы ·
            {' '}можно написать {number(s.reachable)} (есть телефон и согласие)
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
                <th className="hidden px-5 py-3 font-medium lg:table-cell">{kind === 'behavior' ? 'Повод для связи' : 'Сегмент'}</th>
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
                    {(kind === 'behavior' ? p.reason : p.behavior) ?? <span className="text-stone-400">нет повода</span>}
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
