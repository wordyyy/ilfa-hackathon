import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { TaskRow } from '../components/TaskRow'
import { Card, CardHeader, ErrorBox, PageHeader, Skeleton } from '../components/ui'
import { api, TASK_KEYS, type Task } from '../lib/api'
import { inDays } from '../lib/format'

export default function Tasks() {
  const qc = useQueryClient()
  const [status, setStatus] = useState<'open' | 'done'>('open')
  // дата «сегодня» берётся вместе со списком: вкладка, открытая с вечера, утром после обновления группирует верно
  const { data: page, error } = useQuery({
    queryKey: ['tasks', status, 'page'],  // префикс 'tasks' — список обновляется вместе с остальными задачами
    queryFn: async () => ({ items: await api.tasks(status), today: inDays(0) }),
  })
  const data = page?.items
  const toggle = useMutation({
    mutationFn: (t: Task) => api.updateTask(t.id, !t.done),
    onSuccess: () => TASK_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
  })
  const today = page?.today ?? ''
  const items = data ?? []
  const groups = status === 'done'
    ? [{ title: 'Выполненные', items }]
    : [
        { title: 'Просрочено', items: items.filter((t) => t.due_date < today) },
        { title: 'Сегодня', items: items.filter((t) => t.due_date === today) },
        { title: 'Позже', items: items.filter((t) => t.due_date > today) },
      ]

  return (
    <>
      <PageHeader title="Задачи" subtitle="Напоминания менеджеров по пациентам"
        action={
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-sm font-medium">
            {(['open', 'done'] as const).map((s) => (
              <button key={s} onClick={() => setStatus(s)}
                className={clsx('rounded-lg px-4 py-1.5', status === s ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500')}>
                {s === 'open' ? 'В работе' : 'Выполненные'}
              </button>
            ))}
          </div>
        } />
      {error ? <ErrorBox error={error} /> : !data ? <Skeleton className="h-64" /> : items.length === 0 ? (
        <Card className="p-10 text-center text-sm text-stone-500">
          {status === 'open' ? 'Задач нет. Их можно добавить в карточке пациента.' : 'Выполненных задач пока нет.'}
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.filter((g) => g.items.length).map((g) => (
            <Card key={g.title}>
              <CardHeader title={`${g.title} · ${g.items.length}`} />
              <div className="space-y-4 px-6 pb-5">
                {g.items.map((t) => <TaskRow key={t.id} task={t} showPatient onToggle={() => toggle.mutate(t)} />)}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
