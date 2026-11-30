import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Button, Card, ErrorBox, PageHeader, Pager, RecencyBadge } from '../components/ui'
import { api } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'

type Sort = 'last_visit' | 'ltv' | 'visits' | 'name'
const PAGE = 25

const COLUMNS: { key: Sort | null; label: string; className?: string }[] = [
  { key: 'name', label: 'Пациент' },
  { key: 'visits', label: 'Визитов', className: 'text-right' },
  { key: 'ltv', label: 'LTV', className: 'text-right' },
  { key: 'last_visit', label: 'Последний визит' },
  { key: null, label: 'Статус' },
]

export default function Patients() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('last_visit')
  const [desc, setDesc] = useState(true)
  const [page, setPage] = useState(0)

  useEffect(() => {
    const t = setTimeout(() => { setQuery(q); setPage(0) }, 250)
    return () => clearTimeout(t)
  }, [q])

  const { data, error, isFetching } = useQuery({
    queryKey: ['patients', query, sort, desc, page],
    queryFn: () => api.patients({ q: query, sort, desc, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })

  const toggleSort = (key: Sort) => {
    if (key === sort) setDesc(!desc)
    else { setSort(key); setDesc(key !== 'name') }
    setPage(0)
  }

  const pages = data ? Math.ceil(data.total / PAGE) : 0

  return (
    <>
      <PageHeader
        title="Пациенты"
        subtitle={data ? `${number(data.total)} ${plural(data.total, 'пациент', 'пациента', 'пациентов')} · данные на ${date(data.as_of)}` : ' '}
        action={
          <label className="relative block w-80">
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
                  onClick={() => navigate(`/patients/${p.id}`)}
                  className="cursor-pointer border-b border-stone-100 last:border-0 hover:bg-brand-50/40"
                >
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar p={p} />
                      <div>
                        <div className="font-medium text-stone-900">{fullName(p)}</div>
                        <div className="text-xs text-stone-500">
                          {p.sex === 'F' ? 'Жен' : p.sex === 'M' ? 'Муж' : 'Пол не указан'} · с {date(p.first_visit)}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="tabular px-5 py-3 text-right text-stone-700">{p.visits}</td>
                  <td className="tabular px-5 py-3 text-right font-medium text-stone-900">{money(p.ltv)}</td>
                  <td className="px-5 py-3">
                    <div className="text-stone-700">{date(p.last_visit)}</div>
                    <div className="text-xs text-stone-500">{ago(p.days_since_last)}</div>
                  </td>
                  <td className="px-5 py-3"><RecencyBadge days={p.days_since_last} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.total === 0 && query.trim() && (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center text-sm text-stone-500">
              Никого не нашли по запросу «{query.trim()}». Проверьте написание или ищите по телефону.
              <Button variant="secondary" onClick={() => setQ('')}>Сбросить поиск</Button>
            </div>
          )}
          <Pager page={page} pages={pages} onChange={setPage} />
        </Card>
      )}
    </>
  )
}

