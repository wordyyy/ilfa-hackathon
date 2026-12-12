import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { ReportHeader, ReportLink, ReportLoading } from '../components/report/Report'
import { reportMoney, reportPercent } from '../components/report/reportFormat'
import { ErrorBox, PageHeader, ReasonMark, Segmented } from '../components/ui'
import { api, OUTCOMES, type Outcome, type Results as ResultsData, type ResultsGroup } from '../lib/api'
import { useUser } from '../lib/auth'
import { date, number, plural } from '../lib/format'
import { useListParams } from '../lib/useListParams'
import '../overview.css'

type Period = '7' | '30' | 'all'
const DEFAULTS = { days: '' }  // период — в адресе: ссылку «Результаты за 30 дней» можно переслать руководителю
const PERIODS: { value: Period; label: string }[] = [{ value: '7', label: '7 дней' }, { value: '30', label: '30 дней' }, { value: 'all', label: 'Всё время' }]

/** Факт возврата: со сколькими связались, сколько записались и вернулись, сколько принесли вернувшиеся. */
export default function Results() {
  const user = useUser()
  const [params, setParams] = useListParams(DEFAULTS)
  const period: Period = params.days === '7' || params.days === '30' ? params.days : 'all'
  const setPeriod = (p: Period) => setParams({ days: p === 'all' ? '' : p })
  const days = period === 'all' ? null : (Number(period) as 7 | 30)
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['results', days], queryFn: () => api.results(days), placeholderData: keepPreviousData,
  })

  return (
    <div className="clinic-report">
      <PageHeader title="Результаты возврата"
        subtitle={data ? `Факт по отметкам менеджеров и визитам из выгрузок · визиты в данных по ${date(data.visits_as_of)}` : ' '}
        action={<Segmented label="Период" value={period} onChange={setPeriod} options={PERIODS} />} />
      {error ? <ErrorBox error={error} retry={() => void refetch()} /> : !data ? <ReportLoading label="Загрузка результатов возврата" /> : (
        <div className={clsx('report-stack', isFetching && 'opacity-60')} aria-busy={isFetching}>
          <Funnel data={data} />
          {data.totals.contacted === 0 ? (
            <section className="report-panel" aria-labelledby="results-empty-title">
              <ReportHeader id="results-empty-title" title={data.days ? `За ${data.days} дней контактов не было` : 'Контактов пока не было'}>
                Результаты появятся после отметок об отправке в карточках пациентов.
              </ReportHeader>
              <div className="report-panel-footer"><ReportLink to="/queue?ready=1">Открыть очередь возврата</ReportLink></div>
            </section>
          ) : (
            <>
              <Breakdown id="results-reasons-title" title="По поводам" hint="Факт и допущение из прогноза «Экономики»" first="Повод"
                rows={data.by_segment.map((s) => ({ key: s.code ?? 'none', name: s.title, group: s, assumed: s.assumed, segment: s.code ?? '' }))} />
              <Breakdown id="results-managers-title" title="По менеджерам" hint="Запись, возврат и выручка относятся к первому сообщению пациенту за период" first="Менеджер"
                rows={data.by_manager.map((m) => ({ key: String(m.user_id), name: m.name, group: m, messages: m.messages }))} />
              <Outcomes outcomes={data.outcomes} messages={data.totals.messages} />
            </>
          )}
          <p className="report-note">
            Возврат засчитывается, если пациент пришёл после дня первого сообщения за период. Выручка — сумма услуг таких визитов.
            Возвраты появляются после обновления выгрузки визитов.
            {user.role === 'admin' && <> <Link to="/import" className="report-text-link">Загрузить данные</Link>.</>}
          </p>
        </div>
      )}
    </div>
  )
}

function Funnel({ data }: { data: ResultsData }) {
  const t = data.totals
  const share = (v: number) => t.contacted ? `${reportPercent(v)} от связавшихся` : 'Доля появится после контакта'
  const cells = [
    { label: 'Связались', value: number(t.contacted), unit: plural(t.contacted, 'пациент', 'пациента', 'пациентов'), hint: `${number(t.messages)} ${plural(t.messages, 'отметка', 'отметки', 'отметок')} отправки` },
    { label: 'Записались', value: number(t.booked), unit: plural(t.booked, 'пациент', 'пациента', 'пациентов'), hint: share(t.booked_rate) },
    { label: 'Вернулись', value: number(t.returned), unit: plural(t.returned, 'пациент', 'пациента', 'пациентов'), hint: share(t.conversion) },
    { label: 'Выручка вернувшихся', value: reportMoney(t.revenue), unit: '', hint: 'Услуги визитов после сообщения' },
  ]
  return (
    <section className="report-panel" aria-labelledby="funnel-period">
      <ReportHeader id="funnel-period" title={data.days ? `За ${data.days} дней${data.since ? `, с ${date(data.since)}` : ''}` : 'За всё время работы CRM'} />
      <dl className="report-metrics results-funnel">
        {cells.map(({ label, value, unit, hint }) => (
          <div key={label}>
            <dt>{label}{unit && <span className="results-unit">, {unit}</span>}</dt>
            <dd>{value}</dd>
            <dd className="report-metric-note">{hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

type Row = { key: string; name: string; group: ResultsGroup; assumed?: number | null; messages?: number; segment?: string }

function Breakdown({ id, title, hint, first, rows }: { id: string; title: string; hint: string; first: string; rows: Row[] }) {
  const withAssumed = rows.some((r) => r.assumed !== undefined)
  const withMessages = rows.some((r) => r.messages !== undefined)
  return (
    <section className="report-panel" aria-labelledby={id}>
      <ReportHeader id={id} title={title}>{hint}</ReportHeader>
      <div className="report-table-scroll" role="region" aria-labelledby={id} tabIndex={0}>
        <table className="report-table results-table">
          <thead>
            <tr>
              <th scope="col">{first}</th>
              {withMessages && <th scope="col" className="report-numeric">Отметок</th>}
              <th scope="col" className="report-numeric">Связались</th>
              <th scope="col" className="report-numeric">Записались</th>
              <th scope="col" className="report-numeric">Вернулись</th>
              <th scope="col" className="report-numeric">Конверсия</th>
              {withAssumed && <th scope="col" className="report-numeric">Допущение</th>}
              <th scope="col" className="report-numeric">Выручка</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">
                  {r.segment !== undefined && <span className="report-table-note"><ReasonMark segment={r.segment} /></span>}{r.name}
                </th>
                {withMessages && <td className="report-numeric">{number(r.messages ?? 0)}</td>}
                <td className="report-numeric">{number(r.group.contacted)}</td>
                <td className="report-numeric">{number(r.group.booked)}</td>
                <td className="report-numeric">{number(r.group.returned)}</td>
                <td className="report-numeric">{reportPercent(r.group.conversion)}</td>
                {withAssumed && <td className="report-numeric">{reportPercent(r.assumed ?? null)}</td>}
                <td className="report-numeric">{reportMoney(r.group.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Outcomes({ outcomes, messages }: { outcomes: ResultsData['outcomes']; messages: number }) {
  const items: [Outcome | 'none', string][] = [...(Object.entries(OUTCOMES) as [Outcome, string][]), ['none', 'Без итога']]
  return (
    <section className="report-panel" aria-labelledby="results-outcomes-title">
      <ReportHeader id="results-outcomes-title" title="Итоги контактов">{number(messages)} {plural(messages, 'отметка', 'отметки', 'отметок')} отправки за период</ReportHeader>
      <dl className="report-metrics results-outcomes">
        {items.map(([code, label]) => (
          <div key={code}>
            <dt>{label}</dt>
            <dd>{number(outcomes[code])}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
