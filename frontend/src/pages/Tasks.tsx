import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CalendarDays, Check, ClockAlert } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { TaskRow } from '../components/TaskRow'
import { ErrorBox, PageHeader, Skeleton } from '../components/ui'
import { api, TASK_KEYS, type Task } from '../lib/api'
import { inDays, number } from '../lib/format'
import '../shift.css'

const GROUPS = [
  { id: 'overdue', title: 'Просрочено', icon: ClockAlert },
  { id: 'today', title: 'На сегодня', icon: CalendarClock },
  { id: 'later', title: 'Позже', icon: CalendarDays },
] as const

function taskGroup(task: Task) {
  if (task.overdue) return 'overdue'
  return (task.due_today ?? (task.due_date === inDays(0))) ? 'today' : 'later'
}

export default function Tasks() {
  const qc = useQueryClient()
  const [params] = useSearchParams()
  const status = params.get('status') === 'done' ? 'done' : 'open'
  const due = GROUPS.find((group) => group.id === params.get('due'))?.id
  const list = useQuery({ queryKey: ['tasks', status], queryFn: () => api.tasks(status) })
  const toggle = useMutation({
    mutationFn: (task: Task) => api.updateTask(task.id, !task.done),
    onSuccess: () => Promise.all(TASK_KEYS.map((key) => qc.invalidateQueries({ queryKey: [key] }))),
  })
  const items = list.data ?? []
  const openGroups = GROUPS.map((group) => ({ ...group, items: items.filter((task) => taskGroup(task) === group.id) }))
  const groups = status === 'done'
    ? [{ id: 'done', title: 'Выполненные', icon: Check, items }]
    : openGroups.filter((group) => !due || group.id === due)
  const visible = groups.filter((group) => group.items.length > 0)

  return (
    <>
      <PageHeader title="Задачи" subtitle="Обратные звонки и напоминания команды по пациентам"
        action={
          <nav aria-label="Состояние задач" className="task-view-switch">
            <Link to="/tasks" className="task-view" aria-current={status === 'open' ? 'page' : undefined}>В работе</Link>
            <Link to="/tasks?status=done" className="task-view" aria-current={status === 'done' ? 'page' : undefined}>Выполненные</Link>
          </nav>
        } />
      {status === 'open' && (
        <nav className="task-page-filters" aria-label="Фильтр по сроку">
          <Link to="/tasks" className="task-filter" aria-current={!due ? 'page' : undefined}>Все сроки</Link>
          {openGroups.map((group) => (
            <Link key={group.id} to={`/tasks?due=${group.id}`} className="task-filter" aria-current={due === group.id ? 'page' : undefined}>
              {group.title}
              {list.data && <span className="task-filter-count tabular">{number(group.items.length)}</span>}
            </Link>
          ))}
        </nav>
      )}
      {list.error && <ErrorBox error={list.error} retry={() => void list.refetch()} />}
      {list.isPending && <div role="status" aria-label="Загружаем задачи"><Skeleton className="h-64" /></div>}
      {list.data && (visible.length === 0 ? (
        <p className="task-empty" role="status">
          {status === 'done' ? 'Выполненных задач пока нет.' : due ? 'Задач с таким сроком нет.' : 'Открытых задач нет. Напоминание можно добавить в карточке пациента.'}
        </p>
      ) : (
        <div className="task-board">
          {visible.map(({ id, title, icon: Icon, items: entries }) => (
            <section key={id} className={`task-group task-group--${id}`} aria-labelledby={`task-group-${id}`}>
              <h2 id={`task-group-${id}`}><Icon aria-hidden="true" /> {title} <span className="tabular">{number(entries.length)}</span></h2>
              <ul>
                {entries.map((task) => (
                  <li key={task.id}>
                    <TaskRow task={task} showPatient showContact onToggle={() => toggle.mutateAsync(task)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ))}
    </>
  )
}
