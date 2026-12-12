import clsx from 'clsx'
import { Check, History, MoreHorizontal } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CHANNEL_TITLES, OUTCOMES, type Task } from '../lib/api'
import { date, dateTime } from '../lib/format'
import { cardUrl, useFrom } from '../lib/rowLink'
import { useToast } from '../lib/toast'

export function TaskRow({ task, onToggle, showPatient = false, showContact = false }: {
  task: Task
  onToggle: () => Promise<unknown>
  showPatient?: boolean
  showContact?: boolean
}) {
  const titleId = useId()
  const from = useFrom()
  const toast = useToast()
  const locked = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const patientPath = `/patients/${task.patient_id}`
  const patient = from.split('?')[0] === patientPath ? from : cardUrl(task.patient_id, from)
  const contact = task.contact ?? task.source
  const contactDate = task.contact?.created_at ?? task.source?.date
  const contactText = contact && contactDate
    ? `Контакт ${dateTime(contactDate)} · ${CHANNEL_TITLES[contact.channel] ?? contact.channel}${contact.outcome ? ` · ${OUTCOMES[contact.outcome]}` : ''}`
    : null
  const toggle = async () => {
    if (locked.current) return
    locked.current = true
    setPending(true)
    setError(false)
    try {
      await onToggle()
      toast(task.done ? 'Задача снова в работе' : 'Задача отмечена выполненной')
    } catch {
      setError(true)
    } finally {
      locked.current = false
      setPending(false)
    }
  }

  return (
    <div className="task-row">
      <button type="button" onClick={() => void toggle()} aria-label={task.done ? 'Вернуть в работу' : 'Отметить выполненной'}
        aria-describedby={titleId} aria-disabled={pending} className="task-toggle">
        <span className={clsx('task-checkbox', task.done && 'task-checkbox--checked')}>
          {pending ? <MoreHorizontal aria-hidden="true" /> : task.done && <Check aria-hidden="true" />}
        </span>
      </button>
      <div className="task-row-content">
        <div className="task-row-heading" id={titleId}>{task.done ? <del>{task.title}</del> : task.title}</div>
        <div className="task-row-meta">
          {showPatient && <Link to={patient}>{task.patient_name}</Link>}
          <time className="tabular" dateTime={task.due_date} data-overdue={task.overdue || undefined}>
            {task.overdue ? 'Просрочено · ' : task.due_today ? 'Сегодня · ' : ''}{date(task.due_date)}
          </time>
          {task.author && <span>{task.author}</span>}
        </div>
        {showContact && contactText && (task.contact ? (
          <Link className="task-row-contact" to={patient + `#contact-${task.contact.id}`}>
            <History aria-hidden="true" /> {contactText}
          </Link>
        ) : <p className="task-row-meta">{contactText}</p>)}
        {pending && <span className="sr-only" role="status">Сохраняем задачу…</span>}
        {error && <p className="mt-1 text-xs text-rose-700" role="alert">Не удалось сохранить задачу. Повторите попытку.</p>}
      </div>
    </div>
  )
}
