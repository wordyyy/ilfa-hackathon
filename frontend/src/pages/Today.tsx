import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowRight, Baby, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRow } from '../components/TaskRow'
import { Card, CardHeader, ErrorBox, PageHeader, ReasonMark, ReasonSquare, Skeleton } from '../components/ui'
import { api, TASK_KEYS, type Task, type Today as TodayData } from '../lib/api'
import { useUser } from '../lib/auth'
import { ago, date, fullName, money, number, plural } from '../lib/format'
import { cardUrl } from '../lib/rowLink'
import { REASON_TYPES, reasonType } from '../lib/reasons'

const READY_QUEUE = '/queue?ready=1'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'
}

/** Рабочий день менеджера: что делать сейчас, почему это первое и откуда начать. */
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
  const [next, ...rest] = t.top

  return (
    <>
      <PageHeader title={`${greeting()}, ${user.name.split(' ')[0]}`}
        subtitle={`Сегодня ${date(t.date)}. Готовы к контакту — ${number(t.ready)} ${plural(t.ready, 'пациент', 'пациента', 'пациентов')}, задач на сегодня — ${number(t.tasks_today)}${t.tasks_overdue ? `, просроченных — ${number(t.tasks_overdue)}` : ''}`} />

      {t.tasks_overdue > 0 && (
        <Link to="/tasks" className="mb-3 flex items-center gap-2.5 border border-overdue/40 bg-white px-4 py-2.5 text-sm text-overdue hover:bg-rose-50">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          <span><b className="font-semibold">Сначала просроченные задачи — {number(t.tasks_overdue)}.</b> Пациенты ждут обещанного звонка.</span>
          <ArrowRight className="ml-auto size-4 shrink-0" aria-hidden="true" />
        </Link>
      )}

      {next ? <NextPatient p={next} ready={t.ready} /> : (
        <Card className="px-5 py-6 text-sm text-stone-700">
          <p className="font-semibold text-stone-900">Сейчас некому написать</p>
          <p className="mt-1">У пациентов из очереди нет телефона или согласия. Заполните их в карточке или откройте всю <Link to="/queue" className="font-medium text-brand-700 underline underline-offset-4">очередь возврата</Link>.</p>
        </Card>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Задачи на сегодня" hint={due.length ? 'Просроченные — первыми. Задачи общие для команды' : 'Задачи общие для команды'} />
          <div className="space-y-3.5 border-t border-stone-200 px-5 py-4">
            {tasks.isLoading && <Skeleton className="h-20" />}
            {tasks.error && <ErrorBox error={tasks.error} onRetry={() => tasks.refetch()} />}
            {tasks.data && due.length === 0 && <p className="text-sm text-stone-600">На сегодня задач нет — можно сразу брать пациентов из очереди.</p>}
            {due.map((x) => <TaskRow key={x.id} task={x} today={t.date} showPatient onToggle={() => toggle.mutate(x)} />)}
          </div>
        </Card>
        <Card>
          <CardHeader title="Дальше по очереди" hint="Готовые к контакту, по важности повода"
            action={<Link to={READY_QUEUE} className="shrink-0 text-[13px] font-medium text-brand-700 underline-offset-4 hover:underline">Все готовые</Link>} />
          {rest.length === 0 ? <p className="border-t border-stone-200 px-5 py-4 text-sm text-stone-600">После этого пациента готовых к контакту больше нет.</p> : (
            <ol className="border-t border-stone-200">
              {rest.map((p) => (
                <li key={p.patient_id} className="border-b border-stone-100 last:border-0">
                  <Link to={cardUrl(p.patient_id, READY_QUEUE)} className="group grid grid-cols-[1fr_auto] items-center gap-x-4 px-5 py-2.5 hover:bg-stone-50">
                    <div className={clsx('flex min-w-0 items-baseline gap-2.5', REASON_TYPES[reasonType(p.segment)].text)}>
                      <ReasonSquare segment={p.segment} />
                      <div className="min-w-0 text-sm">
                        <div className="truncate font-semibold text-stone-900">{fullName(p)}</div>
                        <div className="truncate text-[12.5px] text-stone-600"><span className="sr-only">{REASON_TYPES[reasonType(p.segment)].label}: </span>{p.segment_title}</div>
                      </div>
                    </div>
                    <ArrowRight className="size-4 text-stone-400 group-hover:text-brand-700" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <Metrics t={t} />
    </>
  )
}

/** Главный блок — единственная тёмная плашка на экране: кто следующий, почему он первый и одно действие. */
function NextPatient({ p, ready }: { p: TodayData['top'][number]; ready: number }) {
  return (
    <section aria-labelledby="next-patient" className="grid gap-x-8 gap-y-5 bg-shell px-5 py-5 text-white sm:px-6 lg:grid-cols-[1fr_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 id="next-patient" className="text-xl leading-tight font-semibold tracking-[-0.02em] sm:text-[22px]">
            <span className="sr-only">Следующий пациент: </span>{fullName(p)}
          </h2>
          {p.is_child && <span className="inline-flex items-center gap-1 text-[12px] text-white/80"><Baby className="size-3.5" aria-hidden="true" /> ребёнок</span>}
        </div>
        <p className="mt-1 text-[13px] text-shell-text">
          {ready > 1
            ? <>Первый из {number(ready)} готовых к контакту: выше всех по важности повода и сумме визитов, телефон и согласие есть</>
            : 'Единственный готовый к контакту: телефон и согласие есть'}
        </p>
        <dl className="mt-4 grid gap-x-8 gap-y-3 border-t border-white/15 pt-3.5 text-[13px] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <dt><ReasonMark segment={p.segment} onDark /></dt>
            <dd className="mt-1 font-semibold">{p.segment_title}</dd>
            <dd className="text-shell-text">{p.reason}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[12px] text-shell-muted">Основание</dt>
            <dd className="mt-0.5">{p.service ?? 'услуга не указана'}</dd>
            {p.event_date && <dd className="tabular text-shell-text">визит {date(p.event_date)}</dd>}
          </div>
          <div>
            <dt className="text-[12px] text-shell-muted">Последний визит</dt>
            <dd className="mt-0.5">{ago(p.days_since_last)}</dd>
            <dd className="tabular text-shell-text">сумма визитов {money(p.ltv)}</dd>
          </div>
        </dl>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 lg:flex-col lg:items-stretch">
        <Link to={cardUrl(p.patient_id, READY_QUEUE)}
          className="press inline-flex h-11 items-center justify-center gap-2 bg-white px-5 text-[14px] font-semibold text-brand-700 hover:bg-brand-50">
          Открыть карточку <ArrowRight className="size-4" />
        </Link>
        <Link to={READY_QUEUE} className="text-center text-[13px] font-medium text-white underline-offset-4 hover:underline">
          Вся очередь готовых · {number(ready)}
        </Link>
      </div>
    </section>
  )
}

function Metrics({ t }: { t: TodayData }) {
  // у каждого показателя — период и единица: «сейчас» для очереди, «сегодня» для работы
  const cells = [
    { label: 'Готовы к контакту', value: t.ready, unit: plural(t.ready, 'пациент', 'пациента', 'пациентов'), hint: 'сейчас: телефон, согласие и шаблон' },
    { label: 'Задачи на сегодня', value: t.tasks_today, unit: plural(t.tasks_today, 'задача', 'задачи', 'задач'), hint: 'звонки команды, без просроченных' },
    { label: 'Ваши отметки', value: t.sent_today, unit: plural(t.sent_today, 'отправка', 'отправки', 'отправок'), hint: `сегодня, ${date(t.date)}` },
    { label: 'Записались', value: t.booked_today, unit: plural(t.booked_today, 'пациент', 'пациента', 'пациентов'), hint: 'сегодня, по вашим итогам' },
  ]
  return (
    <section aria-label="Показатели дня" className="mt-4 grid grid-cols-2 border border-stone-200 bg-white lg:grid-cols-4">
      {cells.map((c, i) => (
        <div key={c.label} className={clsx('min-w-0 px-4 py-3 sm:px-5', i % 2 === 1 && 'border-l border-stone-200',
          i >= 2 && 'border-t border-stone-200 lg:border-t-0', i === 2 && 'lg:border-l')}>
          <div className="text-[12px] font-medium text-stone-500">{c.label}</div>
          <div className="mt-0.5 flex items-baseline gap-1.5"><span className="tabular text-lg font-semibold text-stone-900">{number(c.value)}</span><span className="text-[12px] text-stone-600">{c.unit}</span></div>
          <div className="text-[12px] text-stone-500">{c.hint}</div>
        </div>
      ))}
    </section>
  )
}
