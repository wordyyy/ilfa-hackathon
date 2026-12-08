import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, CalendarCheck, HeartPulse, Users, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardHeader, ErrorBox, PageHeader, Skeleton, Stat } from '../components/ui'
import { api } from '../lib/api'
import { date, money, moneyCompact, monthLabel, number, percent } from '../lib/format'

export default function Dashboard() {
  const { data, error, isLoading } = useQuery({ queryKey: ['summary'], queryFn: api.summary })

  if (error) return <ErrorBox error={error} />
  if (isLoading || !data) return <DashboardSkeleton />

  const maxService = Math.max(...data.top_services.map((s) => s.revenue))
  const chart = data.by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))

  return (
    <>
      <PageHeader title="Обзор клиники" subtitle={`Работа команды — по отметкам в CRM; данные клиники — по визитам до ${date(data.as_of)} включительно`} />

      <TeamWork />

      <h2 className="mt-7 mb-3 text-[15px] font-semibold text-stone-900">Клиника за весь период</h2>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Выручка" value={moneyCompact(data.revenue)} hint="за весь период" icon={<Wallet className="size-4" />} />
        <Stat label="Пациентов" value={number(data.patients)} hint="уникальных ФИО" icon={<Users className="size-4" />} />
        <Stat label="Визитов" value={number(data.visits)} hint="карточек в базе" icon={<CalendarCheck className="size-4" />} />
        <Stat
          label="Сумма визитов на пациента"
          value={money(data.revenue / Math.max(data.patients, 1))}
          hint="средняя, за весь период"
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
                <div className="mt-1.5 h-1.5 overflow-hidden bg-stone-100">
                  <div className="h-full bg-brand-500" style={{ width: `${(s.revenue / maxService) * 100}%` }} />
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
                  <td className="tabular w-20 py-2.5 pl-3 text-right whitespace-nowrap text-stone-500">{number(d.visits)}</td>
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

/** Что изменилось за неделю, где нужна реакция и что открыть дальше — первым экраном у руководителя. */
function TeamWork() {
  const results = useQuery({ queryKey: ['results', 7], queryFn: () => api.results(7) })
  const today = useQuery({ queryKey: ['today'], queryFn: api.today })
  const segments = useQuery({ queryKey: ['segments'], queryFn: api.segments })
  const review = segments.data?.segments.find((x) => x.code === 'needs_review')?.count
  const r = results.data?.totals
  const actions = [
    { label: 'Просроченные задачи', value: today.data?.tasks_overdue, to: '/tasks', urgent: (today.data?.tasks_overdue ?? 0) > 0,
      hint: 'пациенты ждут обещанного звонка' },
    { label: 'Готовы к контакту', value: today.data?.ready, to: '/queue?ready=1', urgent: false, hint: 'есть телефон, согласие и шаблон' },
    { label: 'Требуют сверки истории', value: review, to: '/queue?seg=needs_review', urgent: false, hint: 'отправка откроется после сверки визитов' },
  ]
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader title="Что изменилось за 7 дней" hint="По отметкам менеджеров: сегодня и шесть предыдущих дней"
          action={<Link to="/results?days=7" className="shrink-0 text-[13px] font-medium text-brand-700 underline-offset-4 hover:underline">Результаты</Link>} />
        {results.error ? <div className="px-5 pb-5"><ErrorBox error={results.error} onRetry={() => results.refetch()} /></div>
          : !r ? <Skeleton className="mx-5 mb-5 h-20" /> : (
            <dl className="grid grid-cols-2 border-t border-stone-200 sm:grid-cols-4">
              {[
                { label: 'Связались', value: number(r.contacted), hint: `${number(r.messages)} отметок` },
                { label: 'Записались', value: number(r.booked), hint: `${percent(r.booked_rate, 1)} от связавшихся` },
                { label: 'Вернулись', value: number(r.returned), hint: 'визит после сообщения' },
                { label: 'Выручка вернувшихся', value: money(r.revenue), hint: 'по загруженным визитам' },
              ].map((c, i) => (
                <div key={c.label} className={clsx('px-5 py-3', i % 2 === 1 && 'border-l border-stone-200', i >= 2 && 'max-sm:border-t sm:border-l', 'border-stone-200')}>
                  <dt className="text-[12px] font-medium text-stone-500">{c.label}</dt>
                  <dd className="tabular mt-0.5 truncate text-lg font-semibold text-stone-900">{c.value}</dd>
                  <dd className="text-[12px] text-stone-500">{c.hint}</dd>
                </div>
              ))}
            </dl>
          )}
      </Card>
      <Card>
        <CardHeader title="Где нужна реакция" hint="Что открыть дальше" />
        <ul className="border-t border-stone-200">
          {actions.map((a) => (
            <li key={a.label} className="border-b border-stone-100 last:border-0">
              <Link to={a.to} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-stone-50">
                <div className="min-w-0 flex-1">
                  <div className={clsx('text-sm font-medium', a.urgent ? 'text-overdue' : 'text-stone-900')}>{a.label}</div>
                  <div className="text-[12px] text-stone-500">{a.hint}</div>
                </div>
                <span className={clsx('tabular text-lg font-semibold', a.urgent ? 'text-overdue' : 'text-stone-900')}>{a.value === undefined ? '…' : number(a.value)}</span>
                <ArrowRight className="size-4 text-stone-400 group-hover:text-brand-700" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
