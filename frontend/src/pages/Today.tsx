import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, CalendarCheck, HeartHandshake, ListTodo, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRow } from '../components/TaskRow'
import { Avatar, Badge, Card, CardHeader, ErrorBox, PageHeader, Skeleton, Stat } from '../components/ui'
import { api, TASK_KEYS, type Task } from '../lib/api'
import { useUser } from '../lib/auth'
import { date, fullName, money, number, plural } from '../lib/format'
import { cardUrl } from '../lib/rowLink'

const READY_QUEUE = '/queue?ready=1'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'
}

/** Рабочий день менеджера: что горит, что на сегодня, с кого начать. */
export default function Today() {
  const user = useUser()
  const qc = useQueryClient()
  const today = useQuery({ queryKey: ['today'], queryFn: api.today })
  const tasks = useQuery({ queryKey: ['tasks', 'open'], queryFn: () => api.tasks('open') })
  const toggle = useMutation({
    mutationFn: (t: Task) => api.updateTask(t.id, !t.done),
    onSuccess: () => [...TASK_KEYS, 'today'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
  })

  if (today.error) return <ErrorBox error={today.error} />
  if (!today.data) return <Skeleton className="h-96" />
  const t = today.data
  const due = (tasks.data ?? []).filter((x) => x.due_date <= t.date)

  return (
    <>
      <PageHeader title={`${greeting()}, ${user.name.split(' ')[0]}`} subtitle={`Сегодня ${date(t.date)} — вот с чего начать`}
        action={
          <Link to={READY_QUEUE} className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-brand-700">
            Открыть очередь <ArrowRight className="size-4" />
          </Link>
        } />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Просрочено задач команды" value={number(t.tasks_overdue)} icon={<TriangleAlert className="size-4" />}
          hint={t.tasks_overdue ? 'сначала закройте их' : 'всё вовремя'} />
        <Stat label="Задач команды на сегодня" value={number(t.tasks_today)} icon={<ListTodo className="size-4" />} hint="звонки и напоминания" />
        <Stat label="Можно взять в работу" value={number(t.ready)} icon={<HeartHandshake className="size-4" />}
          hint={`${plural(t.ready, 'пациент', 'пациента', 'пациентов')} с телефоном и согласием`} />
        <Stat label="Ваши отметки сегодня" value={number(t.sent_today)} icon={<CalendarCheck className="size-4" />}
          hint={`из них записались: ${number(t.booked_today)}`} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Задачи на сегодня" hint="Просроченные и на сегодня — общие для всей команды" />
          <div className="space-y-4 px-6 pb-5">
            {tasks.isLoading && <Skeleton className="h-24" />}
            {tasks.data && due.length === 0 && <p className="text-sm text-stone-500">На сегодня задач нет. Можно сразу брать пациентов из очереди.</p>}
            {due.map((x) => <TaskRow key={x.id} task={x} showPatient onToggle={() => toggle.mutate(x)} />)}
          </div>
        </Card>
        <Card>
          <CardHeader title="Начать с самых важных" hint="Первые в очереди среди тех, кому можно написать" />
          {t.top.length === 0 ? (
            <p className="px-6 pb-5 text-sm text-stone-500">
              Некому написать: заполните телефон и согласие в карточках пациентов или откройте всю <Link to="/queue" className="font-medium text-brand-700 underline">очередь</Link>.
            </p>
          ) : (
            <ul className="divide-y divide-stone-100 border-t border-stone-100">
              {t.top.map((p) => (
                <li key={p.patient_id}>
                  <Link to={cardUrl(p.patient_id, READY_QUEUE)} className="flex items-center gap-3 px-6 py-3 hover:bg-brand-50/40">
                    <Avatar p={{ id: p.patient_id, last_name: p.last_name, first_name: p.first_name }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-stone-900">
                        {fullName(p)} <Badge tone="brand">{p.segment_title}</Badge>
                      </div>
                      <div className="truncate text-[13px] text-stone-500">{p.reason}</div>
                    </div>
                    <span className="tabular hidden text-sm font-medium text-stone-700 sm:block">{money(p.ltv)}</span>
                    <ArrowRight className="size-4 shrink-0 text-stone-400" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  )
}
