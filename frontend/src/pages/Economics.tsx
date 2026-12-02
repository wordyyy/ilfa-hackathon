import { useQuery } from '@tanstack/react-query'
import { Calculator, TrendingUp, Users, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Card, CardHeader, ErrorBox, Field, inputClass, PageHeader, Skeleton, Stat } from '../components/ui'
import { api, type Economics as EconomicsData } from '../lib/api'
import { money, moneyCompact, number, percent } from '../lib/format'

export default function Economics() {
  const { data, error } = useQuery({ queryKey: ['economics'], queryFn: api.economics })
  if (error) return <ErrorBox error={error} />
  if (!data) return <Skeleton className="h-96" />
  return <EconomicsView data={data} />
}

function EconomicsView({ data }: { data: EconomicsData }) {
  const [conv, setConv] = useState<Record<string, number>>(() => Object.fromEntries(data.segments.map((s) => [s.code, s.conversion])))
  // допущения по умолчанию приходят с бэкенда — те же, что в отчёте для презентации (app.cli report)
  const [minutes, setMinutes] = useState(data.assumptions.minutes_per_contact)
  const [hourly, setHourly] = useState(data.assumptions.hourly_cost)
  const [fixed, setFixed] = useState(data.assumptions.fixed_cost)
  const [margin, setMargin] = useState(Math.round(data.assumptions.margin * 100))

  const rows = data.segments.filter((s) => s.count > 0).map((s) => {
    const returned = Math.round(s.count * conv[s.code]) // как round_half_up в backend/app/economics.py
    return { ...s, rate: conv[s.code], returned, revenue: returned * s.avg_check }
  })
  const patients = rows.reduce((a, r) => a + r.count, 0)
  const maxRevenue = Math.max(0, ...rows.map((r) => r.revenue))
  const returned = rows.reduce((a, r) => a + r.returned, 0)
  const revenue = rows.reduce((a, r) => a + r.revenue, 0)
  const cost = (patients * minutes / 60) * hourly + fixed
  const profit = revenue * (margin / 100) - cost  // считаем от маржи, а не от всей выручки
  const roi = cost > 0 ? profit / cost : 0
  const uplift = data.monthly_revenue > 0 ? Math.round((revenue / data.monthly_revenue) * 100) : 0
  const num = (v: number, set: (n: number) => void) => (
    <input type="number" min={0} value={v} onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))} className={inputClass} />
  )

  return (
    <>
      <PageHeader title="Экономика возврата"
        subtitle="Сколько принесёт одна волна контактов по текущей базе. Конверсии — допущения, их можно двигать" />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Ожидаемая выручка" value={moneyCompact(revenue)} hint={`+${percent(uplift / 100)} к среднему месяцу`} icon={<TrendingUp className="size-4" />} />
        <Stat label="Вернутся пациентов" value={number(returned)} hint={`из ${number(patients)} в сегментах`} icon={<Users className="size-4" />} />
        <Stat label="Затраты на волну" value={moneyCompact(cost)} hint="время администраторов и сервис" icon={<Wallet className="size-4" />} />
        <Stat label="Окупаемость (ROI)" value={`×${roi.toFixed(1).replace('.', ',')}`} hint={`прибыль ${moneyCompact(profit)} при марже ${percent(margin / 100)}`} icon={<Calculator className="size-4" />} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-x-auto xl:col-span-2">
          <CardHeader title="По сегментам" hint="Средний чек — средняя оплата за визит у пациентов сегмента" />
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
                <th className="px-4 py-2.5 font-medium">Сегмент</th>
                <th className="px-2 py-2.5 text-right font-medium">Пациентов</th>
                <th className="px-2 py-2.5 text-right font-medium">Средний чек</th>
                <th className="px-2 py-2.5 font-medium">Конверсия</th>
                <th className="px-2 py-2.5 text-right font-medium">Вернутся</th>
                <th className="px-4 py-2.5 text-right font-medium">Выручка</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code} className="border-b border-stone-100 last:border-0">
                  <td className="px-4 py-2.5 text-stone-800">{r.title}</td>
                  <td className="tabular px-2 py-2.5 text-right text-stone-600">{number(r.count)}</td>
                  <td className="tabular px-2 py-2.5 text-right whitespace-nowrap text-stone-600">{money(r.avg_check)}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <input type="range" min={0} max={0.6} step={0.01} value={r.rate} aria-label={`Конверсия: ${r.title}`}
                        onChange={(e) => setConv((c) => ({ ...c, [r.code]: Number(e.target.value) }))} className="w-20 accent-brand-600" />
                      <span className="tabular w-10 shrink-0 text-right text-stone-700">{percent(r.rate)}</span>
                    </div>
                  </td>
                  <td className="tabular px-2 py-2.5 text-right text-stone-600">{number(r.returned)}</td>
                  <td className="tabular px-4 py-2.5 text-right font-medium whitespace-nowrap text-stone-900">{moneyCompact(r.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Допущения" />
            <div className="space-y-3 px-6 pb-5">
              <Field label="Минут на один контакт">{num(minutes, setMinutes)}</Field>
              <Field label="Стоимость часа администратора, ₽">{num(hourly, setHourly)}</Field>
              <Field label="Постоянные расходы на волну, ₽ (сервер, поддержка)">{num(fixed, setFixed)}</Field>
              <Field label="Маржинальность услуг, % (прибыль с рубля выручки)">{num(margin, (n) => setMargin(Math.min(100, n)))}</Field>
            </div>
          </Card>
          <Card>
            <CardHeader title="Выручка по сегментам" />
            {/* строки с полосой вместо графика: длинные названия поводов не накладываются друг на друга */}
            <ul className="space-y-3 px-6 pb-5">
              {rows.map((r) => (
                <li key={r.title}>
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="text-stone-700">{r.title}</span>
                    <span className="tabular shrink-0 font-medium text-stone-900">{moneyCompact(r.revenue)}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${maxRevenue > 0 ? Math.max(1, Math.round((r.revenue / maxRevenue) * 100)) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-stone-500">
        Средний месяц клиники — {money(data.monthly_revenue)} (последние три месяца данных). Конверсии — стартовые допущения;
        через месяц работы их заменит фактическая доля вернувшихся из журнала коммуникаций.
      </p>
    </>
  )
}
