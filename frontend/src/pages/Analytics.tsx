import { useQuery } from '@tanstack/react-query'
import { CalendarClock, Repeat, TrendingUp, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, ErrorBox, PageHeader, Skeleton, Stat } from '../components/ui'
import { api, type Analytics as Data } from '../lib/api'
import { date, moneyCompact, monthLabel, number, percent, plural } from '../lib/format'

const pct = (v: number | null) => (v === null ? '—' : percent(v))
const TICK = { fontSize: 12, fill: '#78716c' }
const TOOLTIP = { borderRadius: 12, border: '1px solid #e7e5e4', fontSize: 13 }

/** Цвет ячейки тепловой карты: чем больше вернулось, тем насыщеннее бронза. */
function heat(v: number | null, max: number) {
  if (v === null) return { background: 'transparent', color: '#d6d3d1' }
  const a = max > 0 ? 0.08 + 0.72 * (v / max) : 0.08
  return { background: `rgba(139, 106, 74, ${a.toFixed(2)})`, color: a > 0.55 ? '#fff' : '#1c1917' }
}

/** Аналитика пациентов: где деньги, где теряем, с какой услуги приходят самые верные. */
export default function Analytics() {
  const { data, error } = useQuery({ queryKey: ['analytics'], queryFn: api.analytics })
  const catalog = useQuery({ queryKey: ['segment-catalog'], queryFn: api.segmentCatalog })
  const maxLinkRate = Math.max(0.0001, ...(catalog.data?.links ?? []).map((l) => l.rate ?? 0))
  if (error) return <ErrorBox error={error} />
  if (!data) return <Skeleton className="h-96" />
  const k = data.kpi

  return (
    <>
      <PageHeader title="Аналитика пациентов"
        subtitle={`По выгрузкам с ${date(data.first_date)} по ${date(data.as_of)} · ${number(k.patients)} ${plural(k.patients, 'пациент', 'пациента', 'пациентов')}`} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Выручка от повторных визитов" value={pct(k.repeat_revenue_share)} icon={<TrendingUp className="size-4" />} hint="всё, кроме первого визита" />
        <Stat label="Приходят повторно" value={pct(k.repeat_share)} icon={<Repeat className="size-4" />} hint={`пациентов с 2+ визитами; ${pct(k.one_visit_share)} пришли один раз`} />
        <Stat label="Вернулись за 90 дней" value={pct(k.returned_90)} icon={<Undo2 className="size-4" />}
          hint={`с оплатой — ${pct(k.returned_paid_90)}; из ${number(k.returned_90_judged)} новых пациентов`} />
        <Stat label="Второй визит" value={k.median_days_to_second === null ? '—' : `${number(k.median_days_to_second)} дн.`}
          icon={<CalendarClock className="size-4" />} hint="медиана после первого, у новых пациентов" />
      </div>

      <Card className="mt-4 overflow-x-auto">
        <CardHeader title="Удержание по месяцу первого визита"
          hint={`Доля пациентов когорты, пришедших снова через 1–6 месяцев; считаются только закончившиеся месяцы.${data.start_month ? ` Когорта «${monthLabel(data.start_month)}» — начало выгрузок: в ней и давние пациенты, поэтому она выше.` : ''}`} />
        <Cohorts data={data} />
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="overflow-x-auto xl:col-span-3">
          <CardHeader title="RFM-сегменты" hint="Давность последнего визита × частота визитов: кто приносит деньги и что с ним делать" />
          <Rfm data={data} />
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader title="С какой услуги приходят самые верные"
            hint="Новые пациенты: направление первого визита → доля вернувшихся за 90 дней и средний LTV. «Другие услуги» — анестезия, седация и всё без отдельного направления" />
          <Entry data={data} />
        </Card>
      </div>

      {catalog.data && catalog.data.links.length > 0 && (
        <Card className="mt-4 overflow-x-auto">
          <CardHeader title="Что идёт следом за первым визитом"
            hint="Связки услуг: пациент впервые пришёл на первую услугу, а следующий визит за 90 дней был на вторую. Тем, кто на вторую не пришёл, стоит напомнить" />
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-y border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
                <th className="px-5 py-2.5 font-medium">Первый визит → следующий</th>
                <th className="px-3 py-2.5 text-right font-medium">База с первой услугой</th>
                <th className="px-3 py-2.5 text-right font-medium">Пришли на вторую</th>
                <th className="px-3 py-2.5 font-medium">% от базы</th>
                <th className="px-5 py-2.5 text-right font-medium">Напомнить</th>
              </tr>
            </thead>
            <tbody>
              {catalog.data.links.map((l) => (
                <tr key={l.code} className="border-b border-stone-100 last:border-0">
                  <td className="px-5 py-2.5">
                    <Link to={`/segments?kind=link&code=${l.code}`} className="font-medium text-stone-900 hover:text-brand-700 focus-visible:underline">{l.title}</Link>
                  </td>
                  <td className="tabular px-3 py-2.5 text-right text-stone-700">{number(l.base ?? 0)}</td>
                  <td className="tabular px-3 py-2.5 text-right text-stone-700">{number(l.happened ?? 0)}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-stone-100">
                        <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round(((l.rate ?? 0) / maxLinkRate) * 100)}%` }} />
                      </div>
                      <span className="tabular text-stone-900">{l.rate == null ? '—' : percent(l.rate, 1)}</span>
                    </div>
                  </td>
                  <td className="tabular px-5 py-2.5 text-right text-stone-700">{number(l.patients)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader title="Визиты по дням недели" hint="Когда клиника загружена — и когда удобнее звонить пациентам" />
        <div className="h-64 px-3 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.weekdays} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#f0ebe5" vertical={false} />
              <XAxis dataKey="weekday" tickLine={false} axisLine={false} tick={TICK} />
              <YAxis tickLine={false} axisLine={false} tick={TICK} width={48} />
              <Tooltip contentStyle={TOOLTIP} cursor={{ fill: '#faf5ef' }}
                formatter={(v, _name, item) => [`${number(Number(v))} · ${moneyCompact(Number(item.payload.revenue))}`, 'Визитов · выручка']} />
              <Bar dataKey="visits" fill="#a8825c" radius={[6, 6, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </>
  )
}

function Cohorts({ data }: { data: Data }) {
  const max = Math.max(0, ...data.cohorts.flatMap((c) => c.retention.filter((v): v is number => v !== null)))
  return (
    <table className="w-full min-w-[560px] text-sm">
      <thead>
        <tr className="border-y border-stone-100 bg-stone-50/60 text-xs text-stone-500">
          <th className="px-5 py-2.5 text-left font-medium">Первый визит</th>
          <th className="px-3 py-2.5 text-right font-medium">Пациентов</th>
          {[1, 2, 3, 4, 5, 6].map((m) => <th key={m} className="px-1 py-2.5 text-center font-medium">+{m} мес.</th>)}
        </tr>
      </thead>
      <tbody>
        {data.cohorts.map((c) => (
          <tr key={c.month} className="border-b border-stone-100 last:border-0">
            <td className="px-5 py-1.5 text-stone-700">{monthLabel(c.month)}</td>
            <td className="tabular px-3 py-1.5 text-right text-stone-500">{number(c.patients)}</td>
            {c.retention.map((v, i) => (
              <td key={i} className="px-1 py-1">
                <div className="tabular rounded-md py-1.5 text-center text-xs font-medium" style={heat(v, max)}
                  title={v === null ? 'Месяц ещё не наступил в выгрузках' : `${percent(v)} из ${number(c.patients)}`}>
                  {v === null ? '·' : percent(v)}
                </div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Rfm({ data }: { data: Data }) {
  return (
    <table className="w-full min-w-[560px] text-sm">
      <thead>
        <tr className="border-y border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
          <th className="px-5 py-2.5 font-medium">Сегмент</th>
          <th className="px-3 py-2.5 text-right font-medium">Пациентов</th>
          <th className="px-3 py-2.5 font-medium">Доля выручки</th>
          <th className="px-5 py-2.5 text-right font-medium">Средний LTV</th>
        </tr>
      </thead>
      <tbody>
        {data.rfm.map((s) => (
          <tr key={s.code} className="border-b border-stone-100 align-top last:border-0">
            <td className="px-5 py-3">
              <Link to={`/segments?code=${s.code}`} className="font-semibold text-stone-900 hover:text-brand-700 focus-visible:underline"
                title="Пациенты сегмента">{s.title}</Link>
              <div className="mt-0.5 text-xs text-stone-500">{s.description}</div>
              {/* действие — плашкой: его не спутать с описанием сегмента */}
              <div className="mt-1.5 inline-flex items-baseline gap-1.5 rounded-md bg-brand-50 px-2 py-1 text-xs font-medium text-brand-800">
                <span aria-hidden="true">→</span>{s.action}
              </div>
            </td>
            <td className="tabular px-3 py-2.5 text-right whitespace-nowrap text-stone-700">
              {number(s.patients)} <span className="text-xs text-stone-400">· {pct(s.share)}</span>
            </td>
            <td className="px-3 py-2.5">
              <div className="flex items-center gap-2">
                <div className="h-2 w-24 shrink-0 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((s.revenue_share ?? 0) * 100)}%` }} />
                </div>
                <span className="tabular text-stone-700">{pct(s.revenue_share)}</span>
              </div>
            </td>
            <td className="tabular px-5 py-2.5 text-right whitespace-nowrap text-stone-900">{s.patients ? moneyCompact(s.avg_ltv) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Entry({ data }: { data: Data }) {
  const rows = data.entry.filter((e) => e.judged >= 10)  // по паре пациентов процент ничего не значит
  return (
    <ul className="space-y-3 px-6 pb-5">
      {rows.map((e) => (
        <li key={e.category}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-stone-800">{e.title} <span className="text-xs text-stone-400">· {number(e.patients)}</span></span>
            <span className="tabular shrink-0 text-xs text-stone-500">LTV {moneyCompact(e.avg_ltv)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-stone-100">
              <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.round((e.returned ?? 0) * 100)}%` }} />
            </div>
            <span className="tabular w-10 text-right text-sm font-medium text-stone-900">{pct(e.returned)}</span>
          </div>
        </li>
      ))}
      {data.entry.length > rows.length && (
        <li className="text-xs text-stone-400">Направления, где судить можно меньше чем по 10 пациентам, скрыты.</li>
      )}
    </ul>
  )
}
