import clsx from 'clsx'
import { Check, Clock, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CHANNEL_TITLES, OUTCOMES, type Task } from '../lib/api'
import { date, dateTime, inDays } from '../lib/format'
import { dueLabel } from '../lib/reasons'
import { cardUrl, useFrom } from '../lib/rowLink'

/** Задача: срок словами (просрочка — значком и текстом), пациент и контакт, после которого её поставили. */
export function TaskRow({ task, onToggle, showPatient = false, today }: { task: Task; onToggle: () => void; showPatient?: boolean; today?: string }) {
  const from = useFrom()
  const due = dueLabel(task.due_date, today ?? inDays(0))
  return (
    <div className="flex items-start gap-3">
      <button onClick={onToggle} aria-label={task.done ? `Вернуть в работу: ${task.title}` : `Отметить выполненной: ${task.title}`}
        className="-m-2 grid shrink-0 cursor-pointer place-items-center p-2 group">
        <span className={clsx('grid size-[18px] place-items-center border-[1.5px] transition-colors duration-100',
          task.done ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-400 bg-white group-hover:border-brand-600')}>
          {task.done && <Check className="size-3" strokeWidth={3} />}
        </span>
      </button>
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className={clsx('min-w-0', task.done ? 'text-stone-500 line-through' : 'font-medium text-stone-900')}>{task.title}</span>
          {!task.done && (
            <span className={clsx('inline-flex shrink-0 items-center gap-1 text-[12px] font-medium whitespace-nowrap',
              due.overdue ? 'text-overdue' : due.today ? 'text-stone-900' : 'text-stone-600')}>
              {due.overdue ? <TriangleAlert className="size-3.5" aria-hidden="true" /> : <Clock className="size-3.5" aria-hidden="true" />}
              {due.text}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-[12px] text-stone-600">
          {showPatient && (
            <><Link to={cardUrl(task.patient_id, from)} className="font-medium text-stone-800 underline-offset-4 hover:text-brand-700 hover:underline">{task.patient_name}</Link> · </>
          )}
          <span className="tabular">до {date(task.due_date)}</span>
          {task.author && <> · {task.author}</>}
        </div>
        {task.source && (
          <div className="mt-0.5 text-[12px] text-stone-500">
            после контакта {dateTime(task.source.date)} · {CHANNEL_TITLES[task.source.channel] ?? task.source.channel}
            {task.source.outcome && <> · {OUTCOMES[task.source.outcome].toLowerCase()}</>}
          </div>
        )}
      </div>
    </div>
  )
}
