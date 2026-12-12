import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ReportBar, ReportHeader, ReportLoading } from '../components/report/Report'
import { reportMoney, reportPercent } from '../components/report/reportFormat'
import { ErrorBox, Field, inputClass, PageHeader } from '../components/ui'
import { api, type Economics as EconomicsData } from '../lib/api'
import { date, number } from '../lib/format'
import '../overview.css'

export default function Economics() {
  const query = useQuery({ queryKey: ['economics'], queryFn: api.economics })
  const data = query.data
  const hasPatients = data?.segments.some((segment) => segment.count > 0)

  return (
    <div className="clinic-report">
      <PageHeader title="Экономика возврата" subtitle={hasPatients && data
        ? `Прогноз одной волны контактов · данные на ${date(data.as_of)}`
        : 'Прогноз одной волны контактов'} />
      {query.error ? <ErrorBox error={query.error} retry={() => void query.refetch()} />
        : !data ? <ReportLoading label="Загрузка экономики возврата" />
          : hasPatients ? <EconomicsView data={data} />
            : (
              <section className="report-panel" aria-labelledby="economics-empty-title">
                <ReportHeader id="economics-empty-title" title="Пока нет пациентов для расчёта">
                  Прогноз появится, когда в истории визитов найдутся пациенты с поводом для связи.
                </ReportHeader>
              </section>
            )}
    </div>
  )
}

function EconomicsView({ data }: { data: EconomicsData }) {
  const [conversions, setConversions] = useState<Record<string, number>>({})
  const [minutes, setMinutes] = useState(data.assumptions.minutes_per_contact)
  const [hourly, setHourly] = useState(data.assumptions.hourly_cost)
  const [fixed, setFixed] = useState(data.assumptions.fixed_cost)
  const [margin, setMargin] = useState(data.assumptions.margin * 100)

  const rows = data.segments.filter((segment) => segment.count > 0).map((segment) => {
    const rate = conversions[segment.code] ?? segment.conversion
    const returned = Math.round(segment.count * rate) // round_half_up in backend/app/economics.py
    return { ...segment, rate, returned, revenue: returned * segment.avg_check }
  })
  const patients = rows.reduce((total, row) => total + row.count, 0)
  const returned = rows.reduce((total, row) => total + row.returned, 0)
  const revenue = rows.reduce((total, row) => total + row.revenue, 0)
  const cost = patients * minutes / 60 * hourly + fixed
  const profit = revenue * margin / 100 - cost
  const roi = cost > 0 ? profit / cost : null
  const maxRevenue = Math.max(0, ...rows.map((row) => Math.abs(row.revenue)))
  const hasNegativeRevenue = rows.some((row) => row.revenue < 0)

  return (
    <div className="economics-layout">
      <section className="report-panel economics-results" aria-labelledby="economics-results-title">
        <ReportHeader id="economics-results-title" title="Расчёт на одну волну">
          Модель охватывает {number(patients)} пациентов, по одному контакту на пациента.
        </ReportHeader>
        <dl className="report-metrics economics-metrics">
          <div><dt>Прогноз выручки</dt><dd>{reportMoney(revenue)}</dd></div>
          <div><dt>Прогноз возврата, чел.</dt><dd>{number(returned)}</dd></div>
          <div><dt>Затраты на волну</dt><dd>{reportMoney(cost)}</dd></div>
          <div>
            <dt>Прибыль после затрат</dt>
            <dd className={profit < 0 ? 'economics-negative' : profit > 0 ? 'economics-positive' : undefined}>{reportMoney(profit)}</dd>
          </div>
          <div>
            <dt>Окупаемость (ROI)</dt><dd>{reportPercent(roi)}</dd>
            {roi === null && <dd className="report-metric-note">Затраты равны нулю</dd>}
          </div>
        </dl>
        <p className="report-panel-footer report-note">
          {data.monthly_revenue > 0
            ? `Выручка волны — ${reportPercent(revenue / data.monthly_revenue)} от среднего месяца (${reportMoney(data.monthly_revenue)}). База сравнения — до трёх последних закрытых месяцев с визитами.`
            : 'Для сравнения нужна положительная средняя выручка закрытых месяцев с визитами.'}
        </p>
      </section>

      <section className="report-panel economics-assumptions" aria-labelledby="economics-assumptions-title">
        <ReportHeader id="economics-assumptions-title" title="Допущения">
          Изменяйте параметры и конверсии в таблице, чтобы пересчитать прогноз.
        </ReportHeader>
        <div className="economics-fields">
          <Assumption label="Минут на один контакт" value={minutes} onChange={setMinutes} />
          <Assumption label="Час работы администратора, ₽" value={hourly} onChange={setHourly} />
          <Assumption label="Постоянные расходы, ₽" value={fixed} onChange={setFixed} />
          <Assumption label="Маржинальность услуг, %" value={margin} onChange={setMargin} max={100} />
        </div>
      </section>

      <section className="report-panel economics-segments" aria-labelledby="economics-segments-title">
        <ReportHeader id="economics-segments-title" title="Прогноз по поводам для связи">
          Средний чек по оплаченным визитам пациентов сегмента. Конверсия — доля тех, кто вернётся в рамках сценария.
        </ReportHeader>
        <div className="report-table-scroll" role="region" aria-label="Таблица прогноза по сегментам" tabIndex={0}>
          <table className="report-table economics-table">
            <thead>
              <tr>
                <th scope="col">Повод для связи</th>
                <th scope="col" className="report-numeric">Пациенты</th>
                <th scope="col" className="report-numeric">Средний чек</th>
                <th scope="col">Конверсия</th>
                <th scope="col" className="report-numeric">Вернутся, чел.</th>
                <th scope="col" className="report-numeric">Выручка</th>
              </tr>
            </thead>
            <tbody>{rows.map((row) => (
              <tr key={row.code}>
                <th scope="row">{row.title}</th>
                <td className="report-numeric">{number(row.count)}</td>
                <td className="report-numeric">{reportMoney(row.avg_check)}</td>
                <td>
                  <div className="economics-range">
                    <input type="range" min={0} max={0.6} step={0.01} value={row.rate}
                      aria-label={`Конверсия: ${row.title}`} aria-valuetext={reportPercent(row.rate)}
                      onChange={(event) => {
                        const rate = Number(event.target.value)
                        setConversions((current) => ({ ...current, [row.code]: rate }))
                      }} />
                    <span>{reportPercent(row.rate)}</span>
                  </div>
                </td>
                <td className="report-numeric">{number(row.returned)}</td>
                <td className="report-numeric">
                  <span className="analytics-bar-value">{reportMoney(row.revenue)}</span>
                  <ReportBar value={row.revenue} max={maxRevenue} signed={hasNegativeRevenue} />
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Assumption({ label, value, onChange, max }: { label: string; value: number; onChange: (value: number) => void; max?: number }) {
  return (
    <Field label={label}>
      <input type="number" min={0} max={max} step="any" value={value}
        onChange={(event) => {
          const next = event.target.valueAsNumber
          onChange(Number.isFinite(next) ? Math.min(max ?? Infinity, Math.max(0, next)) : 0)
        }} className={inputClass} />
    </Field>
  )
}
