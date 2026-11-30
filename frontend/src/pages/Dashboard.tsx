import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, Users, Wallet, HeartPulse } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, ErrorBox, PageHeader, Skeleton, Stat } from '../components/ui'
import { api } from '../lib/api'
import { date, money, moneyCompact, monthLabel, number } from '../lib/format'

export default function Dashboard() {
  const { data, error, isLoading } = useQuery({ queryKey: ['summary'], queryFn: api.summary })

  if (error) return <ErrorBox error={error} />
  if (isLoading || !data) return <DashboardSkeleton />

  const maxService = Math.max(...data.top_services.map((s) => s.revenue))
  const chart = data.by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))

  return (
    <>
      <PageHeader title="Обзор клиники" subtitle={`Данные по ${date(data.as_of)} включительно`} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Выручка" value={moneyCompact(data.revenue)} hint="за весь период" icon={<Wallet className="size-4" />} />
        <Stat label="Пациентов" value={number(data.patients)} hint="уникальных ФИО" icon={<Users className="size-4" />} />
        <Stat label="Визитов" value={number(data.visits)} hint="карточек в базе" icon={<CalendarCheck className="size-4" />} />
        <Stat
          label="Средний LTV"
          value={money(data.revenue / Math.max(data.patients, 1))}
          hint="выручка на пациента"
          icon={<HeartPulse className="size-4" />}
        />
      </div>

      <Card className="mt-4">
        <CardHeader title="Выручка по месяцам" hint="Сумма к оплате с учётом скидок" />
        <div className="h-72 px-3 pb-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
              <defs>
                <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#a8825c" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#a8825c" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#f0ebe5" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#78716c' }} />
              <YAxis
                tickFormatter={(v) => moneyCompact(v)}
                tickLine={false}
                axisLine={false}
                width={72}
                tick={{ fontSize: 12, fill: '#78716c' }}
              />
              <Tooltip
                cursor={{ stroke: '#d6d3d1' }}
                contentStyle={{ borderRadius: 12, border: '1px solid #e7e5e4', fontSize: 13 }}
                formatter={(v, name) => (name === 'revenue' ? [money(Number(v)), 'Выручка'] : [v, name])}
                labelFormatter={(l) => l}
              />
              <Area type="monotone" dataKey="revenue" stroke="#8b6a4a" strokeWidth={2.5} fill="url(#rev)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Самые прибыльные услуги" hint="Топ-10 по выручке" />
          <ul className="px-6 pb-5">
            {data.top_services.map((s) => (
              <li key={s.service} className="py-2.5">
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <span className="truncate text-stone-700" title={s.service}>{s.service}</span>
                  <span className="tabular shrink-0 font-medium text-stone-900">{moneyCompact(s.revenue)}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${(s.revenue / maxService) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Врачи" hint="Выручка и число визитов" />
          {/* фиксированная раскладка: длинные ФИО обрезаются многоточием, а не раздвигают страницу на телефоне */}
          <table className="w-full table-fixed text-sm">
            <tbody>
              {data.doctors.slice(0, 10).map((d) => (
                <tr key={d.doctor} className="border-t border-stone-100">
                  <td className="truncate py-2.5 pl-6 text-stone-700" title={d.doctor}>{d.doctor}</td>
                  <td className="tabular w-14 py-2.5 pl-3 text-right whitespace-nowrap text-stone-500">{number(d.visits)}</td>
                  <td className="tabular w-32 py-2.5 pr-6 pl-3 text-right font-medium whitespace-nowrap text-stone-900">{moneyCompact(d.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  )
}

function DashboardSkeleton() {
  return (
    <>
      <Skeleton className="mb-6 h-8 w-64" />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[118px]" />)}
      </div>
      <Skeleton className="mt-4 h-80" />
    </>
  )
}
