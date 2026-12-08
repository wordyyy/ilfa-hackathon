import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRow } from '../components/TaskRow'
import { Badge, Card, CardHeader, ErrorBox, PageHeader, Skeleton } from '../components/ui'
import { buttonClass } from '../lib/ui'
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

  if (today.error) return <ErrorBox error={today.error} onRetry={() => today.refetch()} />
  if (!today.data) return <Skeleton className="h-96" />
  const t = today.data
  const due = (tasks.data ?? []).filter((x) => x.due_date <= t.date)

  const cells = [
    { label: 'Просрочено задач', value: t.tasks_overdue, hint: t.tasks_overdue ? 'закройте их первыми' : 'всё вовремя', alert: t.tasks_overdue > 0 },
    { label: 'Задач на сегодня', value: t.tasks_today, hint: 'звонки и напоминания команды' },
    { label: 'Можно взять в работу', value: t.ready, hint: `${plural(t.ready, 'пациент', 'пациента', 'пациентов')} с телефоном и согласием` },
    { label: 'Ваши отметки сегодня', value: t.sent_today, hint: `записались: ${number(t.booked_today)}` },
  ]

  return (
    <>
      <PageHeader title={`${greeting()}, ${user.name.split(' ')[0]}`} subtitle={`Сегодня ${date(t.date)} — вот с чего начать`}
        action={<Link to={READY_QUEUE} className={buttonClass()}>Открыть очередь <ArrowRight className="size-4" /></Link>} />

      <Card className="grid grid-cols-2 lg:grid-cols-4">
        {cells.map((c, i) => (
          <div key={c.label} className={clsx('min-w-0 px-4 py-3.5 sm:px-5', i % 2 === 1 && 'border-l border-stone-200',
            i >= 2 && 'border-t border-stone-200 lg:border-t-0', i === 2 && 'lg:border-l')}>
            <div className={clsx('text-[12px] font-medium tracking-[0.01em]', c.alert ? 'text-rose-700' : 'text-stone-500')}>{c.label}</div>
            <div className={clsx('tabular mt-1 text-[22px] leading-tight font-semibold tracking-[-0.02em]', c.alert ? 'text-rose-700' : 'text-stone-900')}>{number(c.value)}</div>
            <div className="mt-0.5 text-[12px] text-stone-500">{c.hint}</div>
          </div>
        ))}
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Начать с самых важных" hint="Первые в очереди среди тех, кому можно написать"
            action={<Link to={READY_QUEUE} className="shrink-0 text-[13px] font-medium text-brand-700 underline-offset-4 hover:underline">Вся очередь</Link>} />
          {t.top.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-stone-600">
              Некому написать: заполните телефон и согласие в карточках пациентов или откройте всю <Link to="/queue" className="font-medium text-brand-700 underline underline-offset-4">очередь</Link>.
            </p>
          ) : (
            <ol className="border-t border-stone-200">
              {t.top.map((p, i) => (
                <li key={p.patient_id} className="border-b border-stone-100 last:border-0">
                  <Link to={cardUrl(p.patient_id, READY_QUEUE)} className="group flex items-center gap-4 px-5 py-3 transition-colors duration-100 hover:bg-stone-50">
                    <span className="tabular w-4 shrink-0 text-right text-[13px] font-medium text-stone-500">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-stone-900">{fullName(p)}</span>
                        <Badge tone="brand">{p.segment_title}</Badge>
                      </div>
                      <div className="mt-0.5 truncate text-[13px] text-stone-600">{p.reason}</div>
                    </div>
                    <span className="tabular hidden text-[13px] font-medium text-stone-700 sm:block">{money(p.ltv)}</span>
                    <ArrowRight className="size-4 shrink-0 text-stone-500 transition-transform duration-150 group-hover:text-brand-700 motion-safe:group-hover:translate-x-0.5" />
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <CardHeader title="Задачи на сегодня" hint="Просроченные и на сегодня — общие для команды" />
          <div className="space-y-3.5 px-5 pb-5">
            {tasks.isLoading && <Skeleton className="h-24" />}
            {tasks.data && due.length === 0 && <p className="text-sm text-stone-600">На сегодня задач нет. Можно сразу брать пациентов из очереди.</p>}
            {due.map((x) => <TaskRow key={x.id} task={x} showPatient onToggle={() => toggle.mutate(x)} />)}
          </div>
        </Card>
      </div>
    </>
  )
}
