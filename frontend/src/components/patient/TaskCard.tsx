import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useRef, useState } from 'react'
import { api, TASK_KEYS, type Task } from '../../lib/api'
import { date, inDays } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { TaskRow } from '../TaskRow'
import { Button, Card, CardHeader, inputClass } from '../ui'

const DEFAULT_TITLE = 'Перезвонить пациенту'
const PRESETS: [string, number][] = [['Завтра', 1], ['Через неделю', 7], ['Через месяц', 30]]

export function TaskCard({ patientId }: { patientId: number }) {
  const qc = useQueryClient()
  const toast = useToast()
  const tasks = useQuery({ queryKey: ['patient-tasks', patientId], queryFn: () => api.patientTasks(patientId) })
  const [title, setTitle] = useState('')
  const [due, setDue] = useState(inDays(1))
  const refresh = () => TASK_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const inFlight = useRef(false)  // двойной клик или Enter до ответа сервера не создаёт вторую задачу
  const create = useMutation({
    mutationFn: () => api.createTask(patientId, { title: title.trim() || DEFAULT_TITLE, due_date: due }),
    onSettled: () => { inFlight.current = false },
    onSuccess: (t) => {
      setTitle(''); refresh()
      toast(t.duplicate ? 'Такая задача уже есть' : `Задача на ${date(t.due_date)} добавлена`)
    },
  })
  const submit = () => {
    if (inFlight.current) return
    inFlight.current = true
    create.mutate()
  }
  const toggle = useMutation({ mutationFn: (t: Task) => api.updateTask(t.id, !t.done), onSuccess: refresh })

  return (
    <Card>
      <CardHeader title="Задачи" hint="Перезвонить, напомнить, отложить контакт" />
      <div className="space-y-3 px-5 pb-5">
        {tasks.data?.map((t) => <TaskRow key={t.id} task={t} onToggle={() => toggle.mutate(t)} />)}
        <form onSubmit={(e) => { e.preventDefault(); submit() }} className="space-y-2 border border-stone-200 bg-stone-50 p-3">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`${DEFAULT_TITLE} (или своё: «после отпуска»)`} aria-label="Что сделать" className={inputClass} />
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map(([label, n]) => (
              <button key={label} type="button" onClick={() => setDue(inDays(n))} aria-pressed={due === inDays(n)}
                className={clsx('press min-h-8 cursor-pointer border px-2 text-[12.5px] font-medium',
                  due === inDays(n) ? 'border-graphite bg-graphite text-white' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400')}>
                {label}
              </button>
            ))}
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Срок задачи" className="h-8 border border-stone-300 bg-white px-2 text-[12.5px]" />
          </div>
          {create.error && (
            <p role="alert" className="border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
              Задача не добавилась: {create.error.message}. Введённое на месте — нажмите ещё раз.
            </p>
          )}
          <Button type="submit" variant="secondary" className="w-full" disabled={!due || create.isPending}>
            {create.isPending ? 'Добавляем…' : 'Добавить задачу'}
          </Button>
          <p className="text-[12px] text-stone-500">Пока срок задачи не наступил, пациента нет в очереди возврата.</p>
        </form>
      </div>
    </Card>
  )
}
