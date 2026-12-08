import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../components/patient/CommunicationHistory'
import { Card, ErrorBox, OutcomeStamp, PageHeader, Pager, Skeleton, Stat } from '../components/ui'
import { api, CHANNEL_TITLES } from '../lib/api'
import { dateTime, number, percent, plural } from '../lib/format'
import { cardUrl, useFrom } from '../lib/rowLink'

const PAGE = 25

export default function Journal() {
  const from = useFrom()
  const [page, setPage] = useState(0)
  const { data, error } = useQuery({
    queryKey: ['journal', page],
    queryFn: () => api.journal({ limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })
  if (error) return <ErrorBox error={error} />
  if (!data) return <Skeleton className="h-96" />
  const { stats } = data

  return (
    <>
      <PageHeader title="Журнал коммуникаций"
        subtitle="Пациент считается вернувшимся, когда после сообщения в выгрузке появляется его новый визит" />
      <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Отправлено" value={number(stats.sent)} hint={`${number(stats.contacted)} ${plural(stats.contacted, 'пациенту', 'пациентам', 'пациентам')}`} />
        <Stat label="Записались" value={number(stats.booked)} hint="по итогу контакта" />
        <Stat label="Вернулись" value={number(stats.returned)} hint="пациентов с визитом после сообщения" />
        <Stat label="Конверсия" value={stats.contacted ? percent(stats.conversion, 1) : '—'} hint={stats.contacted ? 'вернулись от связавшихся' : 'нет базы: контактов не было'} />
        <Stat label="Ошибки отправки" value={number(stats.failed)} />
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-left text-[12px] text-stone-600">
              {['Когда', 'Пациент', 'Повод', 'Шаблон', 'Канал', 'Менеджер', 'Итог', 'Статус'].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.items.map((c) => (
              <tr key={c.id} className="border-b border-stone-100 last:border-0">
                <td className="px-5 py-3 whitespace-nowrap text-stone-500">{dateTime(c.created_at)}</td>
                <td className="px-5 py-3"><Link to={cardUrl(c.patient_id, from)} className="font-medium text-stone-900 hover:text-brand-700">{c.patient_name}</Link></td>
                <td className="px-5 py-3 text-stone-600">{c.segment_title ?? '—'}</td>
                <td className="px-5 py-3 text-stone-600">{c.template_title ?? 'Своё сообщение'}</td>
                <td className="px-5 py-3 text-stone-600">{CHANNEL_TITLES[c.channel] ?? c.channel}</td>
                <td className="px-5 py-3 text-stone-600">{c.user_name ?? '—'}</td>
                <td className="px-5 py-3">{c.outcome ? <OutcomeStamp outcome={c.outcome} /> : <span className="text-[12.5px] text-stone-500">итог не записан</span>}</td>
                <td className="px-5 py-3"><StatusBadge c={c} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.items.length === 0 && (
          <div className="px-6 py-12 text-center text-sm text-stone-500">Пока пусто — отправьте первое сообщение из очереди возврата.</div>
        )}
        <Pager page={page} pages={Math.ceil(data.total / PAGE)} onChange={setPage} />
      </Card>
    </>
  )
}
