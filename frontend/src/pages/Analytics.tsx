import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ReportBar, ReportHeader, ReportLink, ReportLoading } from '../components/report/Report'
import { behaviorColor, reportMoney, reportPercent } from '../components/report/reportFormat'
import { ErrorBox, PageHeader } from '../components/ui'
import { api, type Analytics as AnalyticsData } from '../lib/api'
import { cohortHeat } from '../lib/chart'
import { date, monthLabel, number } from '../lib/format'
import '../overview.css'

export default function Analytics() {
  const query = useQuery({ queryKey: ['analytics'], queryFn: api.analytics })
  const data = query.data
  const kpi = data?.kpi

  return (
    <div className="clinic-report">
      <PageHeader title="Аналитика пациентов" subtitle={data?.first_date
        ? `Визиты из выгрузок · ${date(data.first_date)} — ${date(data.as_of)}`
        : 'Повторные визиты и удержание'} />

      {query.error ? <ErrorBox error={query.error} retry={() => void query.refetch()} />
        : !data || !kpi ? <ReportLoading label="Загрузка аналитики пациентов" />
          : kpi.patients === 0 ? (
            <section className="report-panel" aria-labelledby="analytics-empty-title">
              <ReportHeader id="analytics-empty-title" title="Пока нет визитов">Показатели удержания появятся после загрузки истории визитов.</ReportHeader>
            </section>
          ) : (
            <>
              <dl className="report-metrics analytics-metrics" aria-label="Основные показатели удержания">
                <div>
                  <dt>Пациенты с повторным визитом</dt>
                  <dd>{reportPercent(kpi.repeat_share)}</dd>
                  <dd className="report-metric-note">С одним визитом — {reportPercent(kpi.one_visit_share)} · всего {number(kpi.patients)} пациентов</dd>
                </div>
                <div>
                  <dt>Вернулись за 90 дней</dt>
                  <dd>{reportPercent(kpi.returned_90)}</dd>
                  <dd className="report-metric-note">{kpi.returned_90_judged > 0
                    ? `С оплатой — ${reportPercent(kpi.returned_paid_90)} · оценено ${number(kpi.returned_90_judged)}`
                    : 'Окно наблюдения ещё не закрылось ни для одного нового пациента'}</dd>
                </div>
                <div>
                  <dt>Медиана до второго визита</dt>
                  <dd>{kpi.median_days_to_second === null ? '—' : `${number(kpi.median_days_to_second)} дн.`}</dd>
                  <dd className="report-metric-note">{kpi.median_days_to_second === null
                    ? 'Среди новых пациентов ещё не было повторных визитов'
                    : 'Среди новых пациентов с повторным визитом'}</dd>
                </div>
                <div>
                  <dt>Доля выручки повторных визитов</dt>
                  <dd>{reportPercent(kpi.repeat_revenue_share)}</dd>
                  <dd className="report-metric-note">{kpi.repeat_revenue_share === null ? 'Выручка за период равна нулю' : 'От всей выручки периода'}</dd>
                </div>
              </dl>

              <section className="report-panel analytics-cohorts" aria-labelledby="cohort-title">
                <ReportHeader id="cohort-title" title="Удержание по месяцу первого визита">
                  Доля пациентов из каждой группы, которые пришли снова через 1–6 месяцев
                </ReportHeader>
                <Cohorts data={data} />
                <div className="analytics-cohort-notes">
                  <div className="analytics-legend" aria-label="Шкала долей и обозначение неполных месяцев">
                    <span><i className="analytics-heat-zero" />0%</span>
                    <span><i className="analytics-heat-low" />25%</span>
                    <span><i className="analytics-heat-mid" />50%</span>
                    <span><i className="analytics-heat-high" />100%</span>
                    <span><i className="analytics-cohort-pending" />— Месяц ещё не закрыт</span>
                  </div>
                  {data.start_month && (
                    <p className="report-note">В группу «{monthLabel(data.start_month)}» могут входить пациенты, которые посещали клинику до начала выгрузок.</p>
                  )}
                </div>
              </section>

              <div className="analytics-comparisons">
                <section className="report-panel" aria-labelledby="entry-title">
                  <ReportHeader id="entry-title" title="Возврат по услуге первого визита">Новые пациенты, чей первый визит попал в выгрузки после первого месяца</ReportHeader>
                  <Entry data={data} />
                </section>
                <section className="report-panel" aria-labelledby="weekday-title">
                  <ReportHeader id="weekday-title" title="Визиты по дням недели">Количество и выручка за весь период</ReportHeader>
                  <Weekdays data={data} />
                </section>
              </div>

              <ServiceLinks />

              <section className="report-panel" aria-labelledby="rfm-title">
                <ReportHeader id="rfm-title" title="Пациенты по давности и частоте визитов">
                  Число пациентов, доля выручки и средняя выручка на пациента в сегменте
                </ReportHeader>
                <Rfm data={data} />
                <div className="report-panel-footer"><ReportLink to="/segments">Открыть сегменты пациентов</ReportLink></div>
              </section>
            </>
          )}
    </div>
  )
}

function Cohorts({ data }: { data: AnalyticsData }) {
  return (
    <div className="report-table-scroll" role="region" aria-label="Удержание по месяцам" tabIndex={0}>
      <table className="report-table analytics-cohort-table">
        <thead>
          <tr>
            <th scope="col">Первый визит</th>
            <th scope="col" className="report-numeric">Пациенты</th>
            {[1, 2, 3, 4, 5, 6].map((month) => <th scope="col" key={month}>+{month} мес.</th>)}
          </tr>
        </thead>
        <tbody>
          {data.cohorts.map((cohort) => (
            <tr key={cohort.month}>
              <th scope="row">{monthLabel(cohort.month)}</th>
              <td className="report-numeric">{number(cohort.patients)}</td>
              {cohort.retention.map((value, i) => (
                <td key={i}>
                  {value === null ? <span className="analytics-cohort-cell analytics-cohort-pending" aria-label="Месяц ещё не закрыт">—</span>
                    : <span className="analytics-cohort-cell" style={{ background: cohortHeat(value) }}>{reportPercent(value)}</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Entry({ data }: { data: AnalyticsData }) {
  const rows = data.entry.filter((group) => group.judged >= 10)
  return rows.length ? (
    <>
      <div className="report-table-scroll" role="region" aria-label="Возврат по направлению первого визита" tabIndex={0}>
        <table className="report-table analytics-entry-table">
          <thead>
            <tr>
              <th scope="col">Направление</th><th scope="col" className="report-numeric">Оценено</th>
              <th scope="col" className="report-numeric">Возврат за 90 дн.</th><th scope="col" className="report-numeric">Средний LTV</th>
            </tr>
          </thead>
          <tbody>{rows.map(({ category, title, patients, returned, judged, avg_ltv }) => (
            <tr key={category}>
              <th scope="row">{title}</th>
              <td className="report-numeric">{number(judged)}<span className="report-table-note">из {number(patients)}</span></td>
              <td className="report-numeric">
                <span className="analytics-bar-value">{reportPercent(returned)}</span>
                {returned !== null && <ReportBar value={returned} color="var(--series-positive)" />}
              </td>
              <td className="report-numeric">{reportMoney(avg_ltv)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {data.entry.length > rows.length && (
        <p className="report-panel-footer report-note">Показаны направления с 10 и более пациентами, для которых прошло 90 дней.</p>
      )}
    </>
  ) : (
    <p className="report-empty">Пока нет направлений с 10 пациентами, для которых прошло 90 дней после первого визита.</p>
  )
}

function Weekdays({ data }: { data: AnalyticsData }) {
  const max = Math.max(0, ...data.weekdays.map((day) => day.visits))
  return (
    <table className="report-table analytics-weekdays">
      <thead><tr><th scope="col">День</th><th scope="col" className="report-numeric">Визиты</th><th scope="col" className="report-numeric">Выручка</th></tr></thead>
      <tbody>{data.weekdays.map(({ weekday, visits, revenue }) => (
        <tr key={weekday}>
          <th scope="row">{weekday}</th>
          <td className="report-numeric">
            <div className="analytics-weekday-bar"><ReportBar value={visits} max={max} color="var(--series-blue)" />{number(visits)}</div>
          </td>
          <td className="report-numeric">{reportMoney(revenue)}</td>
        </tr>
      ))}</tbody>
    </table>
  )
}

function ServiceLinks() {
  const catalog = useQuery({ queryKey: ['segment-catalog'], queryFn: api.segmentCatalog })
  const links = catalog.data?.links
  if (links?.length === 0) return null
  const maxRate = Math.max(0, ...(links ?? []).map(({ rate }) => rate ?? 0))

  return (
    <section className="report-panel" aria-labelledby="service-links-title">
      <ReportHeader id="service-links-title" title="Что идёт следом за первым визитом">
        Какие услуги пациенты получили на следующем визите в течение 90 дней. По ссылке можно открыть список пациентов для напоминания.
      </ReportHeader>
      {catalog.error ? <div className="report-panel-footer"><ErrorBox error={catalog.error} retry={() => void catalog.refetch()} /></div>
        : !links ? <p className="report-empty" role="status">Загружаем связки услуг…</p> : (
          <div className="report-table-scroll" role="region" aria-label="Связки услуг" tabIndex={0}>
            <table className="report-table analytics-links-table">
              <thead>
                <tr>
                  <th scope="col">Первый визит → следующий</th>
                  <th scope="col" className="report-numeric">База с первой услугой</th>
                  <th scope="col" className="report-numeric">Пришли на вторую</th>
                  <th scope="col" className="report-numeric">Доля базы</th>
                  <th scope="col" className="report-numeric">Напомнить</th>
                </tr>
              </thead>
              <tbody>{links.map(({ code, title, base, happened, rate, patients }) => (
                <tr key={code}>
                  <th scope="row"><Link to={`/segments?kind=link&code=${code}`} className="report-text-link">{title}</Link></th>
                  <td className="report-numeric">{number(base ?? 0)}</td>
                  <td className="report-numeric">{number(happened ?? 0)}</td>
                  <td className="report-numeric">
                    <span className="analytics-bar-value">{reportPercent(rate ?? null)}</span>
                    {rate != null && <ReportBar value={rate} max={maxRate} color="var(--series-blue)" />}
                  </td>
                  <td className="report-numeric">{number(patients)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
    </section>
  )
}

function Rfm({ data }: { data: AnalyticsData }) {
  const signed = data.rfm.some((segment) => (segment.revenue_share ?? 0) < 0)
  const max = Math.max(1, ...data.rfm.map((segment) => Math.abs(segment.revenue_share ?? 0)))
  return (
    <div className="report-table-scroll" role="region" aria-label="Распределение пациентов по сегментам" tabIndex={0}>
      <table className="report-table analytics-rfm-table">
        <thead>
          <tr>
            <th scope="col">Сегмент</th><th scope="col" className="report-numeric">Пациенты</th><th scope="col" className="report-numeric">Доля выручки</th>
            <th scope="col" className="report-numeric">Средний LTV</th>
          </tr>
        </thead>
        <tbody>{data.rfm.map((segment) => (
          <tr key={segment.code}>
            <th scope="row">
              <Link to={`/segments?code=${segment.code}`} className="report-text-link">{segment.title}</Link>
              <span className="report-table-note">{segment.description}</span>
              {segment.action && <span className="analytics-segment-action">{segment.action}</span>}
            </th>
            <td className="report-numeric">{number(segment.patients)}<span className="report-table-note">{reportPercent(segment.share)} базы</span></td>
            <td className="report-numeric">
              <span className="analytics-bar-value">{reportPercent(segment.revenue_share)}</span>
              {segment.revenue_share !== null && <ReportBar value={segment.revenue_share} max={max} signed={signed} color={behaviorColor(segment.code)} />}
            </td>
            <td className="report-numeric">{segment.patients ? reportMoney(segment.avg_ltv) : '—'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}
