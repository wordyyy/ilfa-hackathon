import clsx from 'clsx'
import { Check } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Task } from '../lib/api'
import { date } from '../lib/format'
import { cardUrl, useFrom } from '../lib/rowLink'

export function TaskRow({ task, onToggle, showPatient = false }: { task: Task; onToggle: () => void; showPatient?: boolean }) {
  const from = useFrom()
  return (
    <div className="flex items-start gap-3">
      <button onClick={onToggle} aria-label={task.done ? `Вернуть в работу: ${task.title}` : `Отметить выполненной: ${task.title}`} aria-pressed={task.done}
        className="-m-2 grid shrink-0 cursor-pointer place-items-center p-2 group">
        <span className={clsx('grid size-[18px] place-items-center border-[1.5px] transition-colors duration-100',
          task.done ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-400 bg-white group-hover:border-brand-600')}>
          {task.done && <Check className="size-3" strokeWidth={3} />}
        </span>
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <div className={clsx(task.done ? 'text-stone-500 line-through' : 'text-stone-800')}>{task.title}</div>
        <div className="text-[12px] text-stone-500">
          {showPatient && (
            <><Link to={cardUrl(task.patient_id, from)} className="font-medium text-stone-700 hover:text-brand-700">{task.patient_name}</Link> · </>
          )}
          <span className={clsx(task.overdue && 'font-medium text-rose-600')}>{date(task.due_date)}</span>
          {task.author && <> · {task.author}</>}
        </div>
      </div>
    </div>
  )
}
