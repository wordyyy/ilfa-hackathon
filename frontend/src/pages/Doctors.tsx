import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowDown, ChevronDown } from 'lucide-react'
import { Fragment, useState } from 'react'
import { ReportBar, ReportHeader, ReportLoading } from '../components/report/Report'
import { reportMoney, reportPercent } from '../components/report/reportFormat'
import { Badge, ErrorBox, PageHeader } from '../components/ui'
import { api, type DoctorRow, type DoctorStats } from '../lib/api'
import { date, number } from '../lib/format'
import { useListParams } from '../lib/useListParams'
import '../overview.css'

type Sort = 'rate' | 'avg_check' | 'patients'
const SORTS: Sort[] = ['rate', 'avg_check', 'patients']
const DEFAULTS = { group: 'all', sort: 'rate' }

/** «Иванова Мария Петровна» → «Иванова М. П.» */
const short = (name: string) => {
  const [last, ...rest] = name.split(' ')
  return [last, ...rest.map((p) => `${p[0]}.`)].join(' ')
}

/** Контроль за врачами: к кому пациенты возвращаются и какой у врача средний чек — в целом и по группам услуг. */
export default function Doctors() {
  const { data, error, refetch } = useQuery({ queryKey: ['doctors'], queryFn: api.doctors })

  return (
    <div className="clinic-report">
      <PageHeader title="Врачи" subtitle={data
        ? `Возврат пациентов к врачу за ${data.window} дней и средний чек · данные на ${date(data.as_of)}`
        : 'Возврат пациентов и средний чек по группам услуг'} />
      {error ? <ErrorBox error={error} retry={() => void refetch()} />
        : !data ? <ReportLoading label="Загрузка показателей врачей" /> : <DoctorReport data={data} />}
    </div>
  )
}

function DoctorReport({ data }: { data: DoctorStats }) {
  const [params, setParams] = useListParams(DEFAULTS)
  const [open, setOpen] = useState<string | null>(null)

  const group = data.groups.find((g) => g.code === params.group) ?? data.groups[0]
  const sort: Sort = SORTS.includes(params.sort as Sort) ? (params.sort as Sort) : 'rate'
  if (!group) return (
    <section className="report-panel" aria-labelledby="doctors-empty-title">
      <ReportHeader id="doctors-empty-title" title="Пока нет данных по врачам">В выгрузках нет услуг с указанным врачом.</ReportHeader>
    </section>
  )

  const value = (r: DoctorRow) => (sort === 'rate' ? r.rate ?? -1 : r[sort])
  // врачи с маленькой базой — внизу: их процент возврата случаен
  const rows = data.rows.filter((r) => r.group === group.code)
    .sort((a, b) => Number(b.reliable) - Number(a.reliable) || value(b) - value(a) || a.doctor.localeCompare(b.doctor))
  const rated = rows.filter((r) => r.reliable)
  const maxRate = Math.max(0, ...rated.map((r) => r.rate ?? 0))
  const topCheck = rated.length ? rated.reduce((a, b) => (b.avg_check > a.avg_check ? b : a)) : null
  const best = rated.find((r) => r.doctor === group.best)

  return (
    <>
      <section className="report-panel" aria-labelledby="doctor-filters-title">
        <ReportHeader id="doctor-filters-title" title="Группы услуг" />
        <div className="doctor-groups" role="group" aria-labelledby="doctor-filters-title">
          {data.groups.map((g) => (
            <button key={g.code} type="button" aria-pressed={g.code === group.code}
              onClick={() => { setParams({ group: g.code }); setOpen(null) }}>
              <span>{g.parent && <span aria-hidden="true">↳ </span>}{g.title}</span>
              <small title="Врачей в группе">{number(g.doctors)}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="report-panel" aria-labelledby="doctors-group-title">
        <ReportHeader id="doctors-group-title" title={group.title} />
        <dl className="report-metrics doctor-metrics">
          <div>
            <dt>Возврат в группе</dt><dd>{reportPercent(group.rate)}</dd>
            <dd className="report-metric-note">{group.rated ? `В среднем по ${number(group.rated)} врачам с базой от ${data.min_base} пациентов` : 'Пока мало пациентов для сравнения'}</dd>
          </div>
          <div>
            <dt>Лучший возврат</dt><dd>{reportPercent(best?.rate ?? null)}</dd>
            <dd className="report-metric-note">{best ? short(best.doctor) : 'Нужны два врача с достаточной базой'}</dd>
          </div>
          <div>
            <dt>Самый высокий средний чек</dt><dd>{topCheck ? reportMoney(topCheck.avg_check) : '—'}</dd>
            <dd className="report-metric-note">{topCheck ? short(topCheck.doctor) : 'Нет врачей с достаточной базой'}</dd>
          </div>
        </dl>
      </section>

      <section className="report-panel" aria-labelledby="doctors-report-title">
        <ReportHeader id="doctors-report-title" title="Показатели по врачам">{group.title}</ReportHeader>
        <div className="report-table-scroll" role="region" aria-labelledby="doctors-report-title" tabIndex={0}>
        <table className="report-table doctors-table">
          <thead>
            <tr>
              <th scope="col">Врач</th>
              <Th label="Пациентов" active={sort === 'patients'} onClick={() => setParams({ sort: 'patients' })} />
              <th scope="col" className="report-numeric" title={`Пациенты, у которых после первого визита к врачу прошло ${data.window} дней`}>База {data.window} дн.</th>
              <th scope="col" className="report-numeric">Вернулись</th>
              <Th label="% возврата" active={sort === 'rate'} onClick={() => setParams({ sort: 'rate' })} />
              <Th label="Средний чек" active={sort === 'avg_check'} onClick={() => setParams({ sort: 'avg_check' })} />
              <th scope="col"><span className="sr-only">Другие группы</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const expanded = open === r.doctor
              const others = data.rows.filter((x) => x.doctor === r.doctor && x.group !== group.code)
              return (
                <Fragment key={r.doctor}>
                  <tr className={clsx('doctor-row', !r.reliable && 'doctor-row-unrated')}
                    onClick={() => setOpen(expanded ? null : r.doctor)}>
                    <th scope="row">
                      {r.doctor}
                      {r.doctor === group.best && <span className="report-table-note"><Badge tone="green">лучший возврат</Badge></span>}
                      {!r.reliable && <span className="report-table-note"><Badge>мало данных</Badge></span>}
                    </th>
                    <td className="report-numeric">{number(r.patients)}</td>
                    <td className="report-numeric">{number(r.base)}</td>
                    <td className="report-numeric">{number(r.returned)}</td>
                    <td className="report-numeric doctor-rate">
                      {r.rate === null ? '—' : (
                        <>
                          <div className="doctor-rate-value">
                            <strong>{reportPercent(r.rate)}</strong>
                            {r.reliable && group.rate !== null && <Delta value={r.rate - group.rate} />}
                          </div>
                          <ReportBar value={r.rate} max={maxRate} color={r.reliable ? 'var(--series-positive)' : 'var(--series-neutral)'} />
                        </>
                      )}
                    </td>
                    <td className="report-numeric">{reportMoney(r.avg_check)}</td>
                    <td>
                      <button type="button" aria-expanded={expanded} aria-label={`${expanded ? 'Скрыть' : 'Показать'} группы услуг врача ${r.doctor}`}
                        onClick={(e) => { e.stopPropagation(); setOpen(expanded ? null : r.doctor) }} className="doctor-expand">
                        <ChevronDown size={16} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="doctor-details">
                      <td colSpan={7}>
                        <p className="report-note">{short(r.doctor)} по группам услуг. В скобках указан средний возврат по группе.</p>
                        {others.length === 0 && <p className="report-note">В других группах услуг данных нет.</p>}
                        <div className="doctor-other-groups">
                          {others.map((x) => {
                            const g = data.groups.find((y) => y.code === x.group)
                            return (
                              <button key={x.group} type="button" onClick={() => { setParams({ group: x.group }); setOpen(x.doctor) }}
                                >
                                <span>{g?.title ?? x.group} <small>· {number(x.patients)} пац.</small></span>
                                <span>
                                  {x.reliable ? reportPercent(x.rate) : <small>мало данных</small>}
                                  {x.reliable && g?.rate != null && <small> ({reportPercent(g.rate)})</small>}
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
        </div>
      </section>

      <p className="report-note max-w-4xl">
        Пациент врача — был хотя бы на одной его услуге выбранной группы. База — пациенты, у которых после первого визита к врачу уже прошло {data.window} дней.
        Вернулся — пришёл к тому же врачу по той же группе услуг ещё раз в течение {data.window} дней; после первичной консультации ортодонта считается любой повторный визит к нему.
        Средний чек — сумма услуг врача за один визит. Врачи с базой меньше {data.min_base} пациентов в рейтинг не входят: их процент случаен.
        Сравнивайте врачей внутри одной группы услуг: после гигиены возвращаются реже, чем на плановую коррекцию, у любого врача.
      </p>
    </>
  )
}

function Th({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <th scope="col" className="report-numeric" aria-sort={active ? 'descending' : undefined}>
      <button type="button" onClick={onClick} className="doctor-sort">
        {label}{active && <ArrowDown size={13} aria-hidden="true" />}
      </button>
    </th>
  )
}

/** Отклонение от среднего по группе в процентных пунктах. */
function Delta({ value }: { value: number }) {
  const points = Math.round(value * 1000) / 10
  if (Math.abs(points) < 0.1) return null
  return (
    <span className={clsx('doctor-delta', points > 0 ? 'doctor-delta-positive' : 'doctor-delta-negative')} title="Разница со средним по группе, процентные пункты">
      {points > 0 ? '+' : '−'}{Math.abs(points).toFixed(1).replace('.', ',')} п. п.
    </span>
  )
}
