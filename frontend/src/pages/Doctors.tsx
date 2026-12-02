import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, Award, ChevronDown, Repeat, Wallet } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Badge, Card, ErrorBox, PageHeader, Skeleton, Stat } from '../components/ui'
import { api, type DoctorGroup, type DoctorRow } from '../lib/api'
import { date, money, number, percent } from '../lib/format'
import { useListParams } from '../lib/useListParams'

type Sort = 'rate' | 'avg_check' | 'patients'
const SORTS: Sort[] = ['rate', 'avg_check', 'patients']
const DEFAULTS = { group: 'all', sort: 'rate' }
const pct = (v: number | null) => (v === null ? '—' : percent(v, 1))

/** «Иванова Мария Петровна» → «Иванова М. П.» */
const short = (name: string) => {
  const [last, ...rest] = name.split(' ')
  return [last, ...rest.map((p) => `${p[0]}.`)].join(' ')
}

/** Контроль за врачами: к кому пациенты возвращаются и какой у врача средний чек — в целом и по группам услуг. */
export default function Doctors() {
  const [params, setParams] = useListParams(DEFAULTS)
  const { data, error } = useQuery({ queryKey: ['doctors'], queryFn: api.doctors })
  const [open, setOpen] = useState<string | null>(null)
  if (error) return <ErrorBox error={error} />
  if (!data) return <Skeleton className="h-96" />

  const group = data.groups.find((g) => g.code === params.group) ?? data.groups[0]
  const sort: Sort = SORTS.includes(params.sort as Sort) ? (params.sort as Sort) : 'rate'
  if (!group) return <Card className="p-8 text-center text-sm text-stone-500">В выгрузках пока нет услуг с указанным врачом.</Card>

  const value = (r: DoctorRow) => (sort === 'rate' ? r.rate ?? -1 : r[sort])
  // врачи с маленькой базой — внизу: их процент возврата случаен
  const rows = data.rows.filter((r) => r.group === group.code)
    .sort((a, b) => Number(b.reliable) - Number(a.reliable) || value(b) - value(a) || a.doctor.localeCompare(b.doctor))
  const rated = rows.filter((r) => r.reliable)
  const maxRate = Math.max(0.0001, ...rated.map((r) => r.rate ?? 0))
  const topCheck = rated.length ? rated.reduce((a, b) => (b.avg_check > a.avg_check ? b : a)) : null
  const best = rated.find((r) => r.doctor === group.best)
  const title = (g: DoctorGroup) => g.title

  return (
    <>
      <PageHeader title="Врачи"
        subtitle={`Возврат пациентов к врачу за ${data.window} дней и средний чек · данные на ${date(data.as_of)}`} />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" role="group" aria-label="Группа услуг">
        {data.groups.map((g) => (
          <button key={g.code} type="button" aria-pressed={g.code === group.code}
            onClick={() => { setParams({ group: g.code }); setOpen(null) }}
            className={clsx('flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-sm leading-tight font-medium transition-colors',
              g.code === group.code ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300')}>
            <span>{g.parent && <span className="opacity-60">↳ </span>}{title(g)}</span>
            <span className={clsx('tabular shrink-0 rounded-full px-1.5 py-0.5 text-xs', g.code === group.code ? 'bg-white/20' : 'bg-stone-100 text-stone-500')}
              title="Врачей в группе">{g.doctors}</span>
          </button>
        ))}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Возврат в группе" value={pct(group.rate)} icon={<Repeat className="size-4" />}
          hint={group.rated ? `в среднем по ${number(group.rated)} врачам с базой от ${data.min_base} пациентов` : 'пока мало пациентов для сравнения'} />
        <Stat label="Лучший возврат" value={best ? pct(best.rate) : '—'} icon={<Award className="size-4" />}
          hint={best ? `${short(best.doctor)} — к нему стоит направлять чаще` : 'нужно хотя бы два врача с достаточной базой'} />
        <Stat label="Самый высокий средний чек" value={topCheck ? money(Math.round(topCheck.avg_check)) : '—'} icon={<Wallet className="size-4" />}
          hint={topCheck ? short(topCheck.doctor) : 'нет врачей с достаточной базой'} />
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-stone-100 bg-stone-50/60 text-left text-xs font-medium text-stone-500">
              <th className="px-5 py-3 font-medium">Врач</th>
              <Th label="Пациентов" active={sort === 'patients'} onClick={() => setParams({ sort: 'patients' })} />
              <th className="px-3 py-3 text-right font-medium" title={`Пациенты, у которых после первого визита к врачу прошло ${data.window} дней`}>База {data.window} дн.</th>
              <th className="px-3 py-3 text-right font-medium">Вернулись</th>
              <Th label="% возврата" active={sort === 'rate'} onClick={() => setParams({ sort: 'rate' })} className="text-left" />
              <Th label="Средний чек" active={sort === 'avg_check'} onClick={() => setParams({ sort: 'avg_check' })} />
              <th className="w-10 px-2 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const expanded = open === r.doctor
              const others = data.rows.filter((x) => x.doctor === r.doctor && x.group !== group.code)
              return (
                <Fragment key={r.doctor}>
                  <tr className={clsx('cursor-pointer border-b border-stone-100 hover:bg-brand-50/40', !r.reliable && 'text-stone-400')}
                    onClick={() => setOpen(expanded ? null : r.doctor)}>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={clsx('font-medium', r.reliable ? 'text-stone-900' : 'text-stone-500')}>{r.doctor}</span>
                        {r.doctor === group.best && <Badge tone="green">лучший возврат</Badge>}
                        {!r.reliable && <Badge>мало данных</Badge>}
                      </div>
                    </td>
                    <td className="tabular px-3 py-3 text-right">{number(r.patients)}</td>
                    <td className="tabular px-3 py-3 text-right">{number(r.base)}</td>
                    <td className="tabular px-3 py-3 text-right">{number(r.returned)}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-28 shrink-0 overflow-hidden rounded-full bg-stone-100">
                          <div className={clsx('h-full rounded-full', r.reliable ? 'bg-brand-500' : 'bg-stone-300')}
                            style={{ width: `${Math.min(100, Math.round(((r.rate ?? 0) / maxRate) * 100))}%` }} />
                        </div>
                        <span className={clsx('tabular font-medium', r.reliable && 'text-stone-900')}>{pct(r.rate)}</span>
                        {r.reliable && group.rate !== null && r.rate !== null && <Delta value={r.rate - group.rate} />}
                      </div>
                    </td>
                    <td className={clsx('tabular px-3 py-3 text-right font-medium whitespace-nowrap', r.reliable && 'text-stone-900')}>{money(Math.round(r.avg_check))}</td>
                    <td className="px-2 py-3 text-stone-400">
                      <button type="button" aria-expanded={expanded} aria-label={`${expanded ? 'Скрыть' : 'Показать'} группы услуг врача ${r.doctor}`}
                        onClick={(e) => { e.stopPropagation(); setOpen(expanded ? null : r.doctor) }} className="grid size-7 place-items-center rounded-lg hover:bg-stone-100">
                        <ChevronDown className={clsx('size-4 transition-transform', expanded && 'rotate-180')} />
                      </button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="border-b border-stone-100 bg-stone-50/60">
                      <td colSpan={7} className="px-5 py-3">
                        <div className="mb-2 text-xs font-medium text-stone-500">{short(r.doctor)} по группам услуг — в скобках возврат в среднем по группе</div>
                        <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2 xl:grid-cols-3">
                          {others.map((x) => {
                            const g = data.groups.find((y) => y.code === x.group)
                            return (
                              <button key={x.group} type="button" onClick={() => { setParams({ group: x.group }); setOpen(x.doctor) }}
                                className="flex items-baseline justify-between gap-3 rounded-lg px-2 py-1 text-left text-[13px] hover:bg-white">
                                <span className="text-stone-700">{g?.title ?? x.group} <span className="text-xs text-stone-400">· {number(x.patients)} пац.</span></span>
                                <span className="tabular shrink-0 text-stone-900">
                                  {x.reliable ? pct(x.rate) : <span className="text-stone-400">мало данных</span>}
                                  {x.reliable && g?.rate != null && <span className="text-xs text-stone-400"> ({pct(g.rate)})</span>}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </Card>

      <p className="mt-4 max-w-4xl text-xs leading-relaxed text-stone-500">
        Пациент врача — был хотя бы на одной его услуге выбранной группы. База — пациенты, у которых после первого визита к врачу уже прошло {data.window} дней.
        Вернулся — пришёл к тому же врачу по той же группе услуг ещё раз в течение {data.window} дней; после первичной консультации ортодонта считается любой повторный визит к нему.
        Средний чек — сумма услуг врача за один визит. Врачи с базой меньше {data.min_base} пациентов в рейтинг не входят: их процент случаен.
        Сравнивайте врачей внутри одной группы услуг: после гигиены возвращаются реже, чем на плановую коррекцию, у любого врача.
      </p>
    </>
  )
}

function Th({ label, active, onClick, className }: { label: string; active: boolean; onClick: () => void; className?: string }) {
  return (
    <th className={clsx('px-3 py-3 text-right font-medium', className)} aria-sort={active ? 'descending' : undefined}>
      <button type="button" onClick={onClick} className={clsx('inline-flex items-center gap-1 hover:text-stone-900', active && 'text-stone-900')}>
        {label}{active && <ArrowDown className="size-3" />}
      </button>
    </th>
  )
}

/** Отклонение от среднего по группе в процентных пунктах. */
function Delta({ value }: { value: number }) {
  const points = Math.round(value * 1000) / 10
  if (Math.abs(points) < 0.1) return null
  return (
    <span className={clsx('tabular text-xs whitespace-nowrap', points > 0 ? 'text-emerald-700' : 'text-rose-700')} title="Разница со средним по группе, процентные пункты">
      {points > 0 ? '+' : '−'}{Math.abs(points).toFixed(1).replace('.', ',')} п. п.
    </span>
  )
}
