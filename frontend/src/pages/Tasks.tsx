import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { TaskRow } from '../components/TaskRow'
import { Link } from 'react-router-dom'
import { Card, CardHeader, ErrorBox, PageHeader, Segmented, Skeleton } from '../components/ui'
import { api, TASK_KEYS, type Task } from '../lib/api'
import { inDays } from '../lib/format'

export default function Tasks() {
  const qc = useQueryClient()
  const [status, setStatus] = useState<'open' | 'done'>('open')
  // дата «сегодня» берётся вместе со списком: вкладка, открытая с вечера, утром после обновления группирует верно
  const { data: page, error, refetch } = useQuery({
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
          <Segmented label="Какие задачи показать" value={status} onChange={setStatus}
            options={[{ value: 'open', label: 'В работе' }, { value: 'done', label: 'Выполненные' }]} />
        } />
      {error ? <ErrorBox error={error} onRetry={() => refetch()} /> : !data ? <Skeleton className="h-64" /> : items.length === 0 ? (
        <Card className="px-6 py-10 text-center text-sm text-stone-600">
          {status === 'open' ? (
            <>
              <p className="font-medium text-stone-900">Задач в работе нет</p>
              <p className="mt-1">Задача появляется, когда в карточке пациента отмечают «Не дозвонился» или «Перезвонить», или добавляют её вручную.</p>
              <Link to="/queue" className="mt-3 inline-block font-medium text-brand-700 underline underline-offset-4">Открыть очередь возврата</Link>
            </>
          ) : 'Выполненных задач пока нет.'}
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.filter((g) => g.items.length).map((g) => (
            <Card key={g.title}>
              <CardHeader title={`${g.title} · ${g.items.length}`} />
              <div className="space-y-3.5 px-5 pb-5">
                {g.items.map((t) => <TaskRow key={t.id} task={t} showPatient onToggle={() => toggle.mutate(t)} />)}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
