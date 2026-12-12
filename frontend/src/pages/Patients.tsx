import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ArrowUp, ArrowUpRight, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Card, ErrorBox, inputClass, PageHeader, Pager, RecencyBadge, Skeleton } from '../components/ui'
import { api, type PatientStatus } from '../lib/api'
import { ago, date, fullName, initials, money, number, plural } from '../lib/format'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'
import './secondary.css'

type Sort = 'last_visit' | 'ltv' | 'visits' | 'name'
const PAGE = 25
const SORTS: Sort[] = ['last_visit', 'ltv', 'visits', 'name']
const DEFAULTS = { q: '', status: '', sort: 'last_visit', desc: true, page: 1 }
const STATUSES: { code: PatientStatus; label: string; dot: string }[] = [
  { code: 'active', label: 'Активен', dot: 'positive' },
  { code: 'cooling', label: 'Остывает', dot: 'waiting' },
  { code: 'lost', label: 'Потерян', dot: 'danger' },
]

const COLUMNS: { key: Sort | null; label: string; className?: string }[] = [
  { key: 'name', label: 'Пациент', className: 'registry-name' },
  { key: 'visits', label: 'Визитов', className: 'registry-visits text-right' },
  { key: 'ltv', label: 'Сумма визитов', className: 'registry-money text-right' },
  { key: 'last_visit', label: 'Последний визит', className: 'registry-last-visit' },
  { key: null, label: 'Статус', className: 'registry-status' },
]

const MOBILE_SORTS: { key: Sort; desc: boolean; label: string }[] = [
  { key: 'last_visit', desc: true, label: 'Последний визит · недавние' },
  { key: 'last_visit', desc: false, label: 'Последний визит · давние' },
  { key: 'name', desc: false, label: 'Фамилия · А–Я' },
  { key: 'name', desc: true, label: 'Фамилия · Я–А' },
  { key: 'visits', desc: true, label: 'Визиты · больше' },
  { key: 'visits', desc: false, label: 'Визиты · меньше' },
  { key: 'ltv', desc: true, label: 'Сумма визитов · больше' },
  { key: 'ltv', desc: false, label: 'Сумма визитов · меньше' },
]

export default function Patients() {
  const [params, setParams] = useListParams(DEFAULTS)
  const query = params.q
  const sort: Sort = SORTS.includes(params.sort as Sort) ? (params.sort as Sort) : 'last_visit'
  const desc = params.desc
  const status = STATUSES.find((s) => s.code === params.status)?.code ?? null
  const page = Math.max(0, params.page - 1)
  const search = useRef<HTMLInputElement>(null)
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

  const { data, error, isFetching, isPending, isPlaceholderData, refetch } = useQuery({
    queryKey: ['patients', query, status, sort, desc, page],
    queryFn: () => api.patients({ q: query, status, sort, desc, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })

  const toggleSort = (key: Sort) => {
    if (key === sort) setParams({ desc: !desc })
    else setParams({ sort: key, desc: key !== 'name' })
  }

  const pages = data ? Math.ceil(data.total / PAGE) : 0
  const empty = !isPlaceholderData && data?.items.length === 0
  useEffect(() => {  // страница из адреса оказалась за концом списка — переходим на последнюю
    if (empty && pages > 0 && page > 0) setParams({ page: pages })
  }, [empty, pages, page, setParams])

  const clearSearch = () => {
    setQ('')
    setParams({ q: '' })
    search.current?.focus()
  }

  return (
    <div className="secondary-page">
      <PageHeader title="Пациенты" subtitle={data && `Данные о визитах на ${date(data.as_of)}`} />

      <section className="registry-tools" aria-label="Поиск и фильтры">
        <div className="registry-search">
          <div className="min-w-0">
            <label htmlFor="patients-search" className="ui-label">Найти пациента</label>
            <div className="registry-search-input">
              <Search aria-hidden="true" size={19} />
              <input ref={search} id="patients-search" type="search" value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="Фамилия, имя или телефон" className={inputClass} />
              {q && (
                <button type="button" className="registry-clear" onClick={clearSearch} aria-label="Очистить поиск">
                  <X aria-hidden="true" size={17} />
                </button>
              )}
            </div>
          </div>
          <div className="registry-mobile-sort">
            <label htmlFor="patients-sort" className="ui-label">Сортировка</label>
            <select id="patients-sort" className={inputClass} value={`${sort}/${desc}`} onChange={(e) => {
              const [key, descending] = e.target.value.split('/')
              setParams({ sort: key, desc: descending === 'true' })
            }}>
              {MOBILE_SORTS.map(({ key, desc, label }) => <option key={`${key}/${desc}`} value={`${key}/${desc}`}>{label}</option>)}
            </select>
          </div>
        </div>

        <div className="registry-filters" role="group" aria-label="Статус пациента">
          <StatusChip active={status === null} onClick={() => setParams({ status: '' })} label="Все пациенты"
            count={data ? data.statuses.active + data.statuses.cooling + data.statuses.lost : undefined} />
          {STATUSES.map((s) => (
            <StatusChip key={s.code} active={status === s.code} onClick={() => setParams({ status: s.code })}
              label={s.label} dot={s.dot} count={data?.statuses[s.code]} />
          ))}
        </div>
      </section>

      <div className="secondary-section-header">
        <h2>Список пациентов</h2>
        <p role="status">{isFetching && isPlaceholderData ? 'Обновляем список…' : data ? `${number(data.total)} ${plural(data.total, 'пациент', 'пациента', 'пациентов')}` : ''}</p>
      </div>
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : isPending ? (
        <div role="status"><span className="sr-only">Загружаем пациентов</span><Skeleton className="h-72" /></div>
      ) : (
        <Card className="secondary-ledger">
          {data?.items.length ? (
            <table className="registry-table" aria-label="Пациенты" aria-busy={isFetching}>
              <thead>
                <tr>
                  {COLUMNS.map(({ key, label, className }) => (
                    <th key={label} scope="col" aria-sort={sort === key ? (desc ? 'descending' : 'ascending') : undefined}
                      className={className}>
                      {key === null ? label : (
                        <>
                          <span className="registry-static-heading">{label}</span>
                          <button type="button" onClick={() => toggleSort(key)} className="registry-sort-button">
                            {label}
                            {sort === key && (desc ? <ArrowDown aria-hidden="true" size={14} /> : <ArrowUp aria-hidden="true" size={14} />)}
                          </button>
                        </>
                      )}
                    </th>
                  ))}
                  <th scope="col" className="registry-open"><span className="sr-only">Карточка</span></th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} {...row(p.id)}>
                    <td className="registry-name">
                      <div className="registry-identity">
                        <span className="secondary-initials" aria-hidden="true">{initials(p)}</span>
                        <div className="min-w-0">
                          <Link to={cardUrl(p.id, from)} className="secondary-name">{fullName(p)}</Link>
                          <div className="secondary-detail registry-demographics">
                            {p.sex === 'F' ? 'Жен' : p.sex === 'M' ? 'Муж' : 'Пол не указан'} · с {date(p.first_visit)}
                          </div>
                          <div className="secondary-detail registry-compact-visit">{ago(p.days_since_last)}</div>
                        </div>
                      </div>
                    </td>
                    <td className="registry-visits tabular text-right">{number(p.visits)}</td>
                    <td className="registry-money tabular text-right">{money(p.ltv)}</td>
                    <td className="registry-last-visit">
                      <div>{date(p.last_visit)}</div>
                      <div className="secondary-detail">{ago(p.days_since_last)}</div>
                    </td>
                    <td className="registry-status"><RecencyBadge days={p.days_since_last} /></td>
                    <td className="registry-open"><ArrowUpRight aria-hidden="true" size={17} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : !isPlaceholderData && (
            <div className="secondary-empty" role="status">
              <p>{query ? `Никого не нашли по запросу «${query}»${status ? ' с таким статусом' : ''}.`
                : status ? 'Пациентов с таким статусом нет.' : 'В списке пока нет пациентов.'}</p>
              {query && <div>Проверьте написание или попробуйте поиск по телефону.</div>}
              {query
                ? <Button variant="secondary" onClick={clearSearch}>Сбросить поиск</Button>
                : status && <Button variant="secondary" onClick={() => setParams({ status: '' })}>Все пациенты</Button>}
            </div>
          )}
          <Pager page={page} pages={pages} onChange={(n) => setParams({ page: n + 1 })} />
        </Card>
      )}
    </div>
  )
}

function StatusChip({ active, onClick, label, count, dot }: { active: boolean; onClick: () => void; label: string; count?: number; dot?: string }) {
  return (
    <button type="button" className="registry-filter" onClick={onClick} aria-pressed={active}>
      <span>{dot && <span aria-hidden="true" className={clsx('registry-dot', `registry-dot--${dot}`)} />}{label}</span>
      {count !== undefined && <span className="tabular">{number(count)}</span>}
    </button>
  )
}
