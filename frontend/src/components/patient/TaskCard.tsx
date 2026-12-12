import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, TASK_KEYS, type Task } from '../../lib/api'
import { date, inDays, number } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { TaskRow } from '../TaskRow'
import { Button, Skeleton } from '../ui'

const DEFAULT_TITLE = 'Перезвонить пациенту'
const PRESETS: [string, number][] = [['Завтра', 1], ['Через неделю', 7], ['Через месяц', 30]]

export function TaskCard({ patientId }: { patientId: number }) {
  const qc = useQueryClient()
  const toast = useToast()
  const tasks = useQuery({ queryKey: ['patient-tasks', patientId], queryFn: () => api.patientTasks(patientId) })
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(() => inDays(1))
  const creating = useRef(false)
  const refresh = () => Promise.all(TASK_KEYS.map((key) => qc.invalidateQueries({ queryKey: [key] })))
  const create = useMutation({
    mutationFn: () => api.createTask(patientId, { title: title.trim() || DEFAULT_TITLE, due_date: due }),
    onSuccess: (task) => {
      setTitle('')
      void refresh()
      toast(task.duplicate ? 'Такая задача уже есть' : `Задача на ${date(task.due_date)} добавлена`)
    },
    onSettled: () => { creating.current = false },
  })
  const toggle = useMutation({ mutationFn: (task: Task) => api.updateTask(task.id, !task.done), onSuccess: refresh })

  return (
    <section className="recall-record" aria-labelledby="recall-tasks-heading">
      <details className="recall-record-disclosure">
        <summary>
          <h2 id="recall-tasks-heading">Задачи</h2>
          {tasks.data && <span className="recall-record-count tabular">{number(tasks.data.filter((task) => !task.done).length)} в работе</span>}
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        {tasks.isLoading && <div className="recall-record-message"><Skeleton className="h-16" /></div>}
        {tasks.isError && !tasks.data && <p role="alert" className="recall-record-message recall-error">
          Задачи не загрузились. <button className="recall-text-button" onClick={() => void tasks.refetch()}>Повторить</button>
        </p>}
        <p className="recall-record-message recall-subtle">Пока срок задачи не наступил, пациента нет в очереди возврата.</p>
        {tasks.data?.map((task) => <TaskRow key={task.id} task={task} showContact onToggle={() => toggle.mutateAsync(task)} />)}
        <form className="recall-task-form" onSubmit={(event) => {
          event.preventDefault()
          if (!due || creating.current) return
          creating.current = true
          create.mutate()
        }}>
          <label className="recall-field">
            <span>Что сделать</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={DEFAULT_TITLE}
              className="ui-input" disabled={create.isPending} />
          </label>
          <div className="recall-presets">
            {PRESETS.map(([label, days]) => {
              const preset = inDays(days)
              return <Button key={label} type="button" disabled={create.isPending} aria-pressed={due === preset}
                variant={due === preset ? 'primary' : 'secondary'} onClick={() => setDue(preset)}>{label}</Button>
            })}
          </div>
          <label className="recall-field">
            <span>Срок задачи</span>
            <input type="date" value={due} onChange={(event) => setDue(event.target.value)} className="ui-input" required disabled={create.isPending} />
          </label>
          {create.error && <p role="alert" className="recall-error">{create.error.message}</p>}
          <Button type="submit" variant="secondary" disabled={!due || create.isPending}>{create.isPending ? 'Добавляем…' : 'Добавить задачу'}</Button>
        </form>
      </details>
    </section>
  )
}
