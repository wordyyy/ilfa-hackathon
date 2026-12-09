import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Card, CardHeader, ErrorBox, PageHeader, ReasonMark, Segmented, Skeleton } from '../components/ui'
import { api, OUTCOMES, type Outcome, type Results as ResultsData, type ResultsGroup } from '../lib/api'
import { useUser } from '../lib/auth'
import { date, money, number, percent, plural } from '../lib/format'
import { useListParams } from '../lib/useListParams'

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
    <>
      <PageHeader title="Результаты возврата"
        subtitle={data ? `Факт по отметкам менеджеров и визитам из выгрузок · визиты в данных по ${date(data.visits_as_of)}` : ' '}
        action={<Segmented label="Период" value={period} onChange={setPeriod} options={PERIODS} />} />
      {error ? <ErrorBox error={error} onRetry={() => refetch()} /> : !data ? <Skeleton className="h-96" /> : (
        <div className={clsx('space-y-4 transition-opacity duration-150', isFetching && 'opacity-60')}>
          <Funnel data={data} />
          {data.totals.contacted === 0 ? (
            <Card className="px-6 py-10 text-center text-sm text-stone-600">
              <p className="font-medium text-stone-900">{data.days ? `За ${data.days} дней контактов не было` : 'Контактов пока не было'}</p>
              <p className="mt-1">Цифры появятся, как только менеджеры начнут отмечать отправку в карточках пациентов.</p>
              <Link to="/queue?ready=1" className="mt-3 inline-block font-medium text-brand-700 underline underline-offset-4">Открыть очередь возврата</Link>
            </Card>
          ) : (
            <>
              <Breakdown title="По поводам" hint="Факт рядом с допущением, на котором построен прогноз «Экономики»" first="Повод"
                rows={data.by_segment.map((s) => ({ key: s.code ?? 'none', name: s.title, group: s, assumed: s.assumed, segment: s.code ?? '' }))} />
              <Breakdown title="По менеджерам" hint="Запись, возврат и выручка засчитываются тому, кто написал пациенту первым за период" first="Менеджер"
                rows={data.by_manager.map((m) => ({ key: String(m.user_id), name: m.name, group: m, messages: m.messages }))} />
              <Outcomes outcomes={data.outcomes} messages={data.totals.messages} />
            </>
          )}
          <p className="text-[12.5px] leading-relaxed text-stone-600">
            «Вернулся» — у пациента есть визит после дня первого сообщения за период; выручка — сумма услуг этих визитов.
            Возвраты видны после загрузки свежей выгрузки визитов{user.role === 'admin'
              ? <>: <Link to="/import" className="font-medium text-brand-700 underline underline-offset-4">загрузить данные</Link>.</> : '.'}
          </p>
        </div>
      )}
    </>
  )
}

function Funnel({ data }: { data: ResultsData }) {
  const t = data.totals
  // ноль и «нет базы» — разные состояния: доля от нуля связавшихся не 0 %, а не определена
  const share = (v: number) => (t.contacted ? `${percent(v, 1)} от связавшихся` : 'доля не считается: никто не связался')
  const cells = [
    { label: 'Связались', value: number(t.contacted), unit: plural(t.contacted, 'пациент', 'пациента', 'пациентов'), hint: `${number(t.messages)} ${plural(t.messages, 'отметка', 'отметки', 'отметок')} отправки` },
    { label: 'Записались', value: number(t.booked), unit: plural(t.booked, 'пациент', 'пациента', 'пациентов'), hint: share(t.booked_rate) },
    { label: 'Вернулись', value: number(t.returned), unit: plural(t.returned, 'пациент', 'пациента', 'пациентов'), hint: share(t.conversion) },
    { label: 'Выручка вернувшихся', value: money(t.revenue), unit: '', hint: 'услуги визитов после сообщения' },
  ]
  return (
    <section aria-labelledby="funnel-period">
    <h2 id="funnel-period" className="mb-2 text-[13px] font-semibold text-stone-900">
      {data.days ? `За ${data.days} дней${data.since ? `, с ${date(data.since)}` : ''}` : 'За всё время работы CRM'}
    </h2>
    <Card className="grid grid-cols-2 lg:grid-cols-4">
      {cells.map((c, i) => (
        <div key={c.label} className={clsx('min-w-0 px-4 py-3.5 sm:px-5', i % 2 === 1 && 'border-l border-stone-200',
          i >= 2 && 'border-t border-stone-200 lg:border-t-0', i === 2 && 'lg:border-l')}>
          <div className="text-[12px] font-medium tracking-[0.01em] text-stone-500">{c.label}</div>
          <div className="mt-1 flex min-w-0 items-baseline gap-1.5">
            <span className="tabular truncate text-[22px] leading-tight font-semibold tracking-[-0.02em] text-stone-900">{c.value}</span>
            {c.unit && <span className="text-[12px] text-stone-600">{c.unit}</span>}
          </div>
          <div className="mt-0.5 text-[12px] text-stone-500">{c.hint}</div>
        </div>
      ))}
    </Card>
    </section>
  )
}

type Row = { key: string; name: string; group: ResultsGroup; assumed?: number | null; messages?: number; segment?: string }

function Breakdown({ title, hint, first, rows }: { title: string; hint: string; first: string; rows: Row[] }) {
  const withAssumed = rows.some((r) => r.assumed !== undefined)
  const withMessages = rows.some((r) => r.messages !== undefined)
  const th = 'px-3 py-2.5 text-right font-medium whitespace-nowrap'
  const td = 'tabular px-3 py-2.5 text-right whitespace-nowrap'
  return (
    <Card>
      <CardHeader title={title} hint={hint} />
      <div className="overflow-x-auto border-t border-stone-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-[12px] tracking-[0.01em] text-stone-500">
              <th className="sticky left-0 z-10 bg-stone-50 px-5 py-2.5 text-left font-medium">{first}</th>
              {withMessages && <th className={th}>Отметок</th>}
              <th className={th}>Связались</th>
              <th className={th}>Записались</th>
              <th className={th}>Вернулись</th>
              <th className={th}>Конверсия</th>
              {withAssumed && <th className={th}>Допущение</th>}
              <th className={clsx(th, 'pr-5')}>Выручка</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-stone-100 last:border-0">
                <td className="sticky left-0 z-10 min-w-36 bg-white px-5 py-2.5 font-medium text-stone-900">
                  {r.segment !== undefined && <div className="mb-1"><ReasonMark segment={r.segment} /></div>}{r.name}
                </td>
                {withMessages && <td className={clsx(td, 'text-stone-600')}>{number(r.messages ?? 0)}</td>}
                <td className={td}>{number(r.group.contacted)}</td>
                <td className={td}>{number(r.group.booked)}</td>
                <td className={td}>{number(r.group.returned)}</td>
                <td className={clsx(td, 'font-medium text-stone-900')}>{percent(r.group.conversion, 1)}</td>
                {withAssumed && <td className={clsx(td, 'text-stone-500')}>{r.assumed == null ? '—' : percent(r.assumed, 1)}</td>}
                <td className={clsx(td, 'pr-5 font-medium text-stone-900')}>{money(r.group.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Outcomes({ outcomes, messages }: { outcomes: ResultsData['outcomes']; messages: number }) {
  const items: [Outcome | 'none', string][] = [...(Object.entries(OUTCOMES) as [Outcome, string][]), ['none', 'Без итога']]
  return (
    <Card>
      <CardHeader title="Итоги контактов" hint={`Чем закончились ${number(messages)} ${plural(messages, 'отметка', 'отметки', 'отметок')} за период`} />
      <dl className="grid grid-cols-2 border-t border-stone-200 sm:grid-cols-5">
        {items.map(([code, label], i) => (
          <div key={code} className={clsx('px-5 py-3', i > 0 && 'sm:border-l', i % 2 === 1 && 'border-l', i >= 2 && 'max-sm:border-t', 'border-stone-200')}>
            <dt className="text-[12px] font-medium text-stone-500">{label}</dt>
            <dd className="tabular mt-0.5 text-[17px] font-semibold text-stone-900">{number(outcomes[code])}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
