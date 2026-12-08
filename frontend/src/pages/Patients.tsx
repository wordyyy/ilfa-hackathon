import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Button, Card, ErrorBox, PageHeader, Pager, RecencyBadge } from '../components/ui'
import { api, type PatientStatus } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'

type Sort = 'last_visit' | 'ltv' | 'visits' | 'name'
const PAGE = 25
const SORTS: Sort[] = ['last_visit', 'ltv', 'visits', 'name']
const DEFAULTS = { q: '', status: '', sort: 'last_visit', desc: true, page: 1 }
// те же границы и цвета, что у метки в колонке «Статус»
const STATUSES: { code: PatientStatus; label: string; dot: string }[] = [
  { code: 'active', label: 'Активен', dot: 'bg-emerald-500' },
  { code: 'cooling', label: 'Остывает', dot: 'bg-amber-500' },
  { code: 'lost', label: 'Потерян', dot: 'bg-rose-500' },
]

const COLUMNS: { key: Sort | null; label: string; className?: string }[] = [
  { key: 'name', label: 'Пациент' },
  { key: 'visits', label: 'Визитов', className: 'hidden text-right sm:table-cell' },
  { key: 'ltv', label: 'LTV', className: 'text-right' },
  { key: 'last_visit', label: 'Последний визит', className: 'hidden sm:table-cell' },
  { key: null, label: 'Статус', className: 'hidden md:table-cell' },
]

export default function Patients() {
  const [params, setParams] = useListParams(DEFAULTS)
  const query = params.q
  const sort: Sort = SORTS.includes(params.sort as Sort) ? (params.sort as Sort) : 'last_visit'
  const desc = params.desc
  const status = STATUSES.find((s) => s.code === params.status)?.code ?? null
  const page = Math.max(0, params.page - 1)
  const [q, setQ] = useState(params.q)
  const [syncedQ, setSyncedQ] = useState(params.q)
  if (params.q !== syncedQ) {  // адрес поменялся снаружи (меню, «назад») — показываем его в поле поиска
    setSyncedQ(params.q)
    if (q.trim() !== params.q) setQ(params.q)
  }
  const { row, from } = useRowLink()

  useEffect(() => {  // поиск уходит в адрес с небольшой задержкой
    const t = setTimeout(() => { if (q.trim() !== params.q) setParams({ q: q.trim() }) }, 250)
    return () => clearTimeout(t)
  }, [q, params.q, setParams])

  const { data, error, isFetching } = useQuery({
    queryKey: ['patients', query, status, sort, desc, page],
    queryFn: () => api.patients({ q: query, status, sort, desc, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })

  const toggleSort = (key: Sort) => {
    if (key === sort) setParams({ desc: !desc })
    else setParams({ sort: key, desc: key !== 'name' })
  }

  const pages = data ? Math.ceil(data.total / PAGE) : 0
  const empty = data?.items.length === 0
  useEffect(() => {  // страница из адреса оказалась за концом списка — переходим на последнюю
    if (empty && pages > 0 && page > 0) setParams({ page: pages })
  }, [empty, pages, page, setParams])

  return (
    <>
      <PageHeader
        title="Пациенты"
        subtitle={data ? `${number(data.total)} ${plural(data.total, 'пациент', 'пациента', 'пациентов')} · данные на ${date(data.as_of)}` : ' '}
        action={
          <label className="relative block w-full sm:w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поиск по фамилии, имени или телефону"
              className="w-full rounded-xl border border-stone-200 bg-white py-2 pr-3 pl-9 text-sm outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
            />
          </label>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Статус пациента">
        <StatusChip active={status === null} onClick={() => setParams({ status: '' })} label="Все"
          count={data ? data.statuses.active + data.statuses.cooling + data.statuses.lost : undefined} />
        {STATUSES.map((s) => (
          <StatusChip key={s.code} active={status === s.code} onClick={() => setParams({ status: s.code })}
            label={s.label} dot={s.dot} count={data?.statuses[s.code]} />
        ))}
      </div>

      {error ? <ErrorBox error={error} /> : (
        <Card className={clsx('overflow-x-auto transition-opacity', isFetching && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-100 bg-stone-50/60 text-left text-xs font-medium text-stone-500">
                {COLUMNS.map((c) => (
                  <th key={c.label} className={clsx('px-5 py-3 font-medium', c.className)}>
                    {c.key ? (
                      <button onClick={() => toggleSort(c.key!)} className="inline-flex items-center gap-1 hover:text-stone-900">
                        {c.label}
                        {sort === c.key && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                      </button>
                    ) : c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((p) => (
                <tr
                  key={p.id}
                  {...row(p.id)}
                  className="cursor-pointer border-b border-stone-100 last:border-0 hover:bg-brand-50/40"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar p={p} />
                      <div>
                        <Link to={cardUrl(p.id, from)} className="font-medium text-stone-900 hover:text-brand-700 focus-visible:underline">{fullName(p)}</Link>
                        <div className="text-xs text-stone-500">
                          {p.sex === 'F' ? 'Жен' : p.sex === 'M' ? 'Муж' : 'Пол не указан'} · с {date(p.first_visit)}
                          <span className="sm:hidden"> · был {ago(p.days_since_last)}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="tabular hidden px-5 py-3 text-right text-stone-700 sm:table-cell">{p.visits}</td>
                  <td className="tabular px-5 py-3 text-right font-medium text-stone-900">{money(p.ltv)}</td>
                  <td className="hidden px-5 py-3 sm:table-cell">
                    <div className="text-stone-700">{date(p.last_visit)}</div>
                    <div className="text-xs text-stone-500">{ago(p.days_since_last)}</div>
                  </td>
                  <td className="hidden px-5 py-3 md:table-cell"><RecencyBadge days={p.days_since_last} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.total === 0 && query.trim() && (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center text-sm text-stone-500">
              Никого не нашли по запросу «{query.trim()}»{status ? ' с таким статусом' : ''}. Проверьте написание или ищите по телефону.
              <Button variant="secondary" onClick={() => setQ('')}>Сбросить поиск</Button>
            </div>
          )}
          {data && data.total === 0 && !query.trim() && status && (
            <div className="px-5 py-12 text-center text-sm text-stone-500">Пациентов с таким статусом нет.</div>
          )}
          <Pager page={page} pages={pages} onChange={(n) => setParams({ page: n + 1 })} />
        </Card>
      )}
    </>
  )
}

function StatusChip({ active, onClick, label, count, dot }: { active: boolean; onClick: () => void; label: string; count?: number; dot?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={clsx('inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
        active ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300')}>
      {dot && <span className={clsx('size-2 rounded-full', dot)} />}
      {label}
      {count !== undefined && (
        <span className={clsx('tabular rounded-full px-1.5 text-xs', active ? 'bg-white/20' : 'bg-stone-100 text-stone-500')}>{number(count)}</span>
      )}
    </button>
  )
}

