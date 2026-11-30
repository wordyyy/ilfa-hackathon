import clsx from 'clsx'
import { Check } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Task } from '../lib/api'
import { date } from '../lib/format'
import { useFromState } from '../lib/rowLink'

export function TaskRow({ task, onToggle, showPatient = false }: { task: Task; onToggle: () => void; showPatient?: boolean }) {
  const from = useFromState()
  return (
    <div className="flex items-start gap-3">
      <button onClick={onToggle} aria-label={task.done ? 'Вернуть в работу' : 'Отметить выполненной'}
        className={clsx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border transition-colors',
          task.done ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white hover:border-brand-500')}>
        {task.done && <Check className="size-3.5" />}
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <div className={clsx(task.done ? 'text-stone-400 line-through' : 'text-stone-800')}>{task.title}</div>
        <div className="text-xs text-stone-500">
          {showPatient && (
            <><Link to={`/patients/${task.patient_id}`} state={from} className="font-medium text-stone-700 hover:text-brand-700">{task.patient_name}</Link> · </>
          )}
          <span className={clsx(task.overdue && 'font-medium text-rose-600')}>{date(task.due_date)}</span>
          {task.author && <> · {task.author}</>}
        </div>
      </div>
    </div>
  )
}
