import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { api, TASK_KEYS, type Task } from '../../lib/api'
import { TaskRow } from '../TaskRow'
import { Button, Card, CardHeader, inputClass } from '../ui'

const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toLocaleDateString('sv-SE') // YYYY-MM-DD в местном времени
}
const PRESETS: [string, number][] = [['Завтра', 1], ['Через неделю', 7], ['Через месяц', 30]]

export function TaskCard({ patientId }: { patientId: number }) {
  const qc = useQueryClient()
  const tasks = useQuery({ queryKey: ['patient-tasks', patientId], queryFn: () => api.patientTasks(patientId) })
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(inDays(1))
  const refresh = () => TASK_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const create = useMutation({
    mutationFn: () => api.createTask(patientId, { title, due_date: due }),
    onSuccess: () => { setTitle(''); refresh() },
  })
  const toggle = useMutation({ mutationFn: (t: Task) => api.updateTask(t.id, !t.done), onSuccess: refresh })

  return (
    <Card>
      <CardHeader title="Задачи" hint="Перезвонить, напомнить, отложить контакт" />
      <div className="space-y-3 px-6 pb-5">
        {tasks.data?.map((t) => <TaskRow key={t.id} task={t} onToggle={() => toggle.mutate(t)} />)}
        <form onSubmit={(e) => { e.preventDefault(); create.mutate() }} className="space-y-2 rounded-xl bg-slate-50 p-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: перезвонить после отпуска" className={inputClass} />
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map(([label, n]) => (
              <button key={label} type="button" onClick={() => setDue(inDays(n))}
                className={clsx('rounded-lg px-2 py-1 text-xs font-medium', due === inDays(n) ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100')}>
                {label}
              </button>
            ))}
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs" />
          </div>
          {create.error && <p className="text-xs text-rose-600">{create.error.message}</p>}
          <Button type="submit" variant="secondary" className="w-full" disabled={!title.trim() || !due || create.isPending}>Добавить задачу</Button>
          <p className="text-xs text-slate-400">Пока срок задачи не наступил, пациента нет в очереди возврата.</p>
        </form>
      </div>
    </Card>
  )
}
