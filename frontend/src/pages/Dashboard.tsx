import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, CalendarClock, CircleAlert, ClipboardCheck, ListRestart } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ReportBar, ReportHeader, ReportLink, ReportLoading } from '../components/report/Report'
import { reportMoney, reportPercent } from '../components/report/reportFormat'
import { ErrorBox, PageHeader } from '../components/ui'
import { api, type Summary } from '../lib/api'
import { useUser } from '../lib/auth'
import { date, monthLabel, number, plural } from '../lib/format'
import '../overview.css'

export default function Dashboard() {
  const summary = useQuery({ queryKey: ['summary'], queryFn: api.summary })
  const data = summary.data
  const months = data?.by_month ?? []

  return (
    <div className="clinic-report clinic-overview">
      <PageHeader title="Обзор клиники" subtitle={months.length > 0 && data
        ? `Визиты из выгрузок · ${monthLabel(months[0].month)} — ${date(data.as_of)}`
        : 'Визиты из выгрузок и задачи команды'} />

      <div className="overview-workbench">
        <div className="overview-actions">
          <Operations />
          <WeekResults />
        </div>
        <div className="overview-history">
          {summary.error ? <ErrorBox error={summary.error} retry={() => void summary.refetch()} />
            : !data ? <ReportLoading label="Загрузка показателей клиники" />
              : <VisitReport data={data} />}
        </div>
      </div>

      <nav className="overview-drilldown" aria-label="Подробные отчёты">
        <ReportLink to="/analytics">Повторные визиты</ReportLink>
        <ReportLink to="/segments">Сегменты пациентов</ReportLink>
        <ReportLink to="/economics">Экономика возврата</ReportLink>
      </nav>

      {data && !summary.error && data.visits > 0 && <Rankings data={data} />}
    </div>
  )
}

function VisitReport({ data }: { data: Summary }) {
  const recent = data.by_month.slice(-6)
  const latest = recent.at(-1)
  const max = Math.max(0, ...recent.map(({ revenue }) => Math.abs(revenue)))
  const hasNegative = recent.some(({ revenue }) => revenue < 0)

  return (
    <section className="report-panel overview-period" aria-labelledby="overview-period-title">
      <ReportHeader id="overview-period-title" title="Визиты и выручка">
        Суммы услуг после скидок за весь период выгрузок
      </ReportHeader>
      {data.visits === 0 && <p className="report-empty">В выгрузках пока нет визитов. Выручка по месяцам появится после загрузки данных.</p>}
      <dl className="report-metrics overview-metrics">
        <div><dt>Выручка</dt><dd>{reportMoney(data.revenue)}</dd></div>
        <div><dt>Визиты</dt><dd>{number(data.visits)}</dd></div>
        <div><dt>Пациенты в базе</dt><dd>{number(data.patients)}</dd></div>
        <div><dt>Выручка на пациента</dt><dd>{data.patients ? reportMoney(data.revenue / data.patients) : '—'}</dd></div>
      </dl>
      {latest && (
        <>
          <div className="overview-month-head">
            <h3>Выручка по месяцам</h3>
            <p>{recent.length > 1 ? `${monthLabel(recent[0].month)} — ` : ''}{monthLabel(latest.month)}</p>
          </div>
          <ul className="overview-month-chart" aria-label="Выручка по последним месяцам с визитами, ₽">
            {recent.map(({ month, revenue }) => (
              <li key={month}>
                <span>{monthLabel(month)}</span>
                <ReportBar value={revenue} max={max} signed={hasNegative} />
                <strong>{reportMoney(revenue)}</strong>
              </li>
            ))}
          </ul>
          <details className="overview-month-detail">
            <summary>Помесячная таблица — визиты и выручка</summary>
            <table className="report-table overview-small-table">
              <thead><tr><th scope="col">Месяц</th><th scope="col">Визиты</th><th scope="col">Выручка</th></tr></thead>
              <tbody>
                {data.by_month.toReversed().map(({ month, visits, revenue }) => (
                  <tr key={month}><th scope="row">{monthLabel(month)}</th><td>{number(visits)}</td><td>{reportMoney(revenue)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  )
}

function Operations() {
  const query = useQuery({ queryKey: ['today'], queryFn: api.today })
  const segments = useQuery({ queryKey: ['segments'], queryFn: api.segments })
  const day = query.data
  const review = segments.data?.segments.find((segment) => segment.code === 'needs_review')?.count ?? 0
  const taskLabel = (n: number) => plural(n, 'задача', 'задачи', 'задач')

  return (
    <section className="overview-operations" aria-labelledby="overview-operations-title">
      <header className="report-panel-header">
        <h2 id="overview-operations-title">На контроле</h2>
        <p>{day ? `Рабочий день · ${date(day.date)}` : 'Рабочий день клиники'}</p>
      </header>
      {query.error ? (
        <div className="overview-operations-state" role="alert">
          <p>Не удалось загрузить задачи и очередь.</p>
          <button type="button" onClick={() => void query.refetch()}>Повторить</button>
        </div>
      ) : !day && <p role="status" className="overview-operations-state">Загружаем задачи и очередь…</p>}
      <ul className="overview-operation-list">
        {day && !query.error && <>
          <li>
            <Link to="/tasks?due=overdue" className={day.tasks_overdue > 0 ? 'overview-operation-overdue' : undefined}>
              <CircleAlert size={18} aria-hidden="true" />
              <span><strong>Просрочено</strong><small>Открытые задачи с истёкшим сроком</small></span>
              <b className="overview-operation-number" aria-label={`${number(day.tasks_overdue)} ${taskLabel(day.tasks_overdue)}`}>{number(day.tasks_overdue)}</b>
              <ArrowUpRight size={17} aria-hidden="true" className="overview-operation-arrow" />
            </Link>
          </li>
          <li>
            <Link to="/tasks?due=today">
              <CalendarClock size={18} aria-hidden="true" />
              <span><strong>Задачи на сегодня</strong><small>Открытые задачи со сроком сегодня</small></span>
              <b className="overview-operation-number" aria-label={`${number(day.tasks_today)} ${taskLabel(day.tasks_today)}`}>{number(day.tasks_today)}</b>
              <ArrowUpRight size={17} aria-hidden="true" className="overview-operation-arrow" />
            </Link>
          </li>
          <li>
            <Link to="/queue?ready=1">
              <ListRestart size={18} aria-hidden="true" />
              <span><strong>Готовы к контакту</strong><small>Есть повод, телефон и согласие</small></span>
              <b className="overview-operation-number" aria-label={`${number(day.ready)} ${plural(day.ready, 'пациент', 'пациента', 'пациентов')}`}>{number(day.ready)}</b>
              <ArrowUpRight size={17} aria-hidden="true" className="overview-operation-arrow" />
            </Link>
          </li>
        </>}
        <li>
          <Link to="/queue?seg=needs_review">
            <ClipboardCheck size={18} aria-hidden="true" />
            <span><strong>Требуют сверки истории</strong><small>Отправка доступна после сверки визитов</small></span>
            <b className="overview-operation-number">{segments.error ? '—' : segments.data ? number(review) : '…'}</b>
            <ArrowUpRight size={17} aria-hidden="true" className="overview-operation-arrow" />
          </Link>
        </li>
      </ul>
      {segments.error && (
        <div className="overview-operations-state" role="alert">
          <p>Не удалось загрузить число пациентов для сверки.</p>
          <button type="button" onClick={() => void segments.refetch()}>Повторить</button>
        </div>
      )}

      <div className="overview-operations-footer"><ReportLink to="/today">Открыть рабочий день</ReportLink></div>
    </section>
  )
}

function WeekResults() {
  const query = useQuery({ queryKey: ['results', 7], queryFn: () => api.results(7) })
  const totals = query.data?.totals

  return (
    <section className="report-panel overview-week" aria-labelledby="overview-week-title">
      <ReportHeader id="overview-week-title" title="Возврат за 7 дней">По отметкам менеджеров и загруженным визитам</ReportHeader>
      {query.error ? <div className="report-panel-footer"><ErrorBox error={query.error} retry={() => void query.refetch()} /></div>
        : !totals ? <p className="report-empty" role="status">Загружаем результаты…</p> : (
          <dl className="report-metrics">
            <div>
              <dt>Связались</dt><dd>{number(totals.contacted)}</dd>
              <dd className="report-metric-note">{number(totals.messages)} {plural(totals.messages, 'отметка', 'отметки', 'отметок')} отправки</dd>
            </div>
            <div>
              <dt>Записались</dt><dd>{number(totals.booked)}</dd>
              <dd className="report-metric-note">{totals.contacted ? `${reportPercent(totals.booked_rate)} от связавшихся` : 'Доля появится после контакта'}</dd>
            </div>
            <div>
              <dt>Вернулись</dt><dd>{number(totals.returned)}</dd>
              <dd className="report-metric-note">Визит после сообщения</dd>
            </div>
            <div><dt>Выручка вернувшихся</dt><dd>{reportMoney(totals.revenue)}</dd></div>
          </dl>
        )}
      <div className="report-panel-footer"><ReportLink to="/results?days=7">Открыть результаты возврата</ReportLink></div>
    </section>
  )
}

function Rankings({ data }: { data: Summary }) {
  const user = useUser()
  return (
    <div className="overview-rankings">
      <section className="report-panel" aria-labelledby="overview-services-title">
        <ReportHeader id="overview-services-title" title="Услуги по выручке">До 10 услуг за весь период выгрузок</ReportHeader>
        {data.top_services.length ? (
          <table className="report-table overview-small-table">
            <thead><tr><th scope="col">Услуга</th><th scope="col">Выручка</th></tr></thead>
            <tbody>{data.top_services.map(({ service, revenue }) => (
              <tr key={service}><th scope="row">{service}</th><td>{reportMoney(revenue)}</td></tr>
            ))}</tbody>
          </table>
        ) : <p className="report-empty">В визитах нет данных об услугах.</p>}
      </section>
      <section className="report-panel" aria-labelledby="overview-doctors-title">
        <ReportHeader id="overview-doctors-title" title="Врачи по выручке">До 10 врачей по услугам, где указан исполнитель</ReportHeader>
        {data.doctors.length ? (
          <table className="report-table overview-small-table">
            <thead><tr><th scope="col">Врач</th><th scope="col">Визиты</th><th scope="col">Выручка</th></tr></thead>
            <tbody>{data.doctors.slice(0, 10).map(({ doctor, visits, revenue }) => (
              <tr key={doctor}><th scope="row">{doctor}</th><td>{number(visits)}</td><td>{reportMoney(revenue)}</td></tr>
            ))}</tbody>
          </table>
        ) : <p className="report-empty">В услугах нет данных о врачах.</p>}
        {user.role === 'admin' && <div className="report-panel-footer"><ReportLink to="/doctors">Открыть аналитику по врачам</ReportLink></div>}
      </section>
    </div>
  )
}
