import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownRight, ArrowRight, PhoneCall } from 'lucide-react'
import { Link } from 'react-router-dom'
import { TaskRow } from '../components/TaskRow'
import { Avatar, ErrorBox, Skeleton } from '../components/ui'
import { api, TASK_KEYS, type Task } from '../lib/api'
import { date, fullName, number, plural } from '../lib/format'
import { cardUrl } from '../lib/rowLink'
import '../shift.css'

const READY_QUEUE = '/queue?ready=1'
const longDate = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', month: 'long', day: 'numeric' })

export default function Today() {
  const qc = useQueryClient()
  const today = useQuery({ queryKey: ['today'], queryFn: api.today })
  const tasks = useQuery({ queryKey: ['tasks', 'open'], queryFn: () => api.tasks('open') })
  const toggle = useMutation({
    mutationFn: (task: Task) => api.updateTask(task.id, !task.done),
    onSuccess: () => Promise.all(TASK_KEYS.map((key) => qc.invalidateQueries({ queryKey: [key] }))),
  })
  const day = today.data
  const [patient, ...later] = day?.top ?? []
  const due = tasks.data?.filter((task) => day && task.due_date <= day.date)

  return (
    <div className="shift-page">
      <header className="ui-page-header">
        <h1 className="ui-page-title">Сегодня</h1>
        {day && <time className="shift-date tabular" dateTime={day.date}>{longDate.format(new Date(`${day.date}T12:00:00`))}</time>}
      </header>
      {today.error && <ErrorBox error={today.error} retry={() => void today.refetch()} />}
      {!day && !today.error && <div className="shift-grid" role="status" aria-label="Загружаем план смены"><Skeleton className="h-80" /><Skeleton className="h-80" /></div>}
      {day && (
        <div className="shift-grid">
          <section className="shift-lead" aria-labelledby="shift-lead-title">
            <div className="shift-lead-meta">
              <h2 id="shift-lead-title"><PhoneCall aria-hidden="true" /> Следующий контакт</h2>
              <p className="tabular">{number(day.ready)} {plural(day.ready, 'пациент в очереди', 'пациента в очереди', 'пациентов в очереди')}</p>
            </div>
            {patient ? (
              <>
                <p className="shift-lead-name">{fullName(patient)}</p>
                <div className="shift-lead-reason"><strong>{patient.segment_title}</strong><p>{patient.reason}</p>{patient.service && <p>{patient.service}{patient.event_date && ` · ${date(patient.event_date)}`}</p>}</div>
                <div className="shift-lead-actions">
                  <Link to={cardUrl(patient.patient_id, READY_QUEUE)} className="ui-button shift-action">Открыть карточку <ArrowRight aria-hidden="true" /></Link>
                  <Link to={READY_QUEUE} className="shift-lead-link">Готовы к контакту <ArrowDownRight aria-hidden="true" /></Link>
                </div>
              </>
            ) : (
              <>
                <p className="shift-lead-name">Нет готовых контактов</p>
                <p className="shift-lead-reason">Для контакта нужны телефон и согласие пациента на сообщения.</p>
                <div className="shift-lead-actions">
                  <Link to="/queue" className="ui-button shift-action">Открыть всю очередь <ArrowRight aria-hidden="true" /></Link>
                </div>
              </>
            )}
          </section>

          <section className="shift-tasks" aria-labelledby="shift-tasks-title">
            <div className="shift-section-head">
              <h2 id="shift-tasks-title" className="ui-section-title">Задачи команды</h2>
              <Link to="/tasks" className="shift-link">Все задачи <ArrowDownRight aria-hidden="true" /></Link>
            </div>
            <div className="shift-totals">
              <Link to="/tasks?due=overdue" className={day.tasks_overdue > 0 ? 'shift-total--overdue' : undefined}>
                <span>Просрочено</span><strong className="tabular">{number(day.tasks_overdue)}</strong>
              </Link>
              <Link to="/tasks?due=today">
                <span>На сегодня</span><strong className="tabular">{number(day.tasks_today)}</strong>
              </Link>
            </div>
            {tasks.isPending && <Skeleton className="mt-4 h-32" />}
            {tasks.error && <ErrorBox error={tasks.error} retry={() => void tasks.refetch()} />}
            {due?.length === 0 && <p className="ui-section-hint">У команды нет задач со сроком сегодня или раньше.</p>}
            {!!due?.length && (
              <ul className="shift-task-preview">
                {due.slice(0, 3).map((task) => (
                  <li key={task.id}>
                    <TaskRow task={task} showPatient onToggle={() => toggle.mutateAsync(task)} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {!!later.length && (
            <section className="shift-waiting" aria-labelledby="shift-waiting-title">
              <div className="shift-section-head">
                <h2 id="shift-waiting-title" className="ui-section-title">Далее в очереди</h2>
              </div>
              <ol className="shift-patients">
                {later.map((entry) => (
                  <li key={entry.patient_id}>
                    <Link to={cardUrl(entry.patient_id, READY_QUEUE)}>
                      <Avatar p={{ ...entry, id: entry.patient_id }} />
                      <div>
                        <strong>{fullName(entry)}</strong>
                        <span className="shift-patient-reason"><b>{entry.segment_title}</b> · {entry.reason}</span>
                      </div>
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <section className="shift-personal" aria-labelledby="shift-personal-title">
            <div className="shift-section-head">
              <h2 className="ui-section-title" id="shift-personal-title">Ваши контакты сегодня</h2>
              <Link to="/journal" className="shift-link">Журнал <ArrowDownRight aria-hidden="true" /></Link>
            </div>
            <dl>
              <div><dt>Отметок об отправке</dt><dd className="tabular">{number(day.sent_today)}</dd></div>
              <div><dt>Записались в журнале</dt><dd className="tabular">{number(day.booked_today)}</dd></div>
            </dl>
          </section>
        </div>
      )}
    </div>
  )
}
