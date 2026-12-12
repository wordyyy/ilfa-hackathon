import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, CalendarClock, CircleX, PhoneMissed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, CONTACT_KEYS, OUTCOMES, type Communication, type Outcome as OutcomeCode } from '../../lib/api'
import { date, inDays } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { useNextPatient } from '../../lib/useNextPatient'
import { Button, OutcomeStamp } from '../ui'

const ACTIONS = [
  { code: 'no_answer', hint: 'Задача на завтра', icon: PhoneMissed },
  { code: 'callback', hint: 'Задача на выбранную дату', icon: CalendarClock },
  { code: 'booked', hint: 'Пауза в очереди на 60 дней', icon: CalendarCheck },
  { code: 'declined', hint: 'Пауза в очереди на 180 дней', icon: CircleX },
] as const
const CALLBACK_PRESETS: [string, number][] = [['Завтра', 1], ['Через 3 дня', 3], ['Через неделю', 7]]
type Selection = { outcome: OutcomeCode; when?: string; advance: boolean }
let continueAfterOutcome = false

export function Outcome({ comm }: { comm: Communication }) {
  const qc = useQueryClient()
  const toast = useToast()
  const navigate = useNavigate()
  const { active, next, linkTo } = useNextPatient(comm.patient_id)
  const callbackTrigger = useRef<HTMLButtonElement>(null)
  const callbackForm = useRef<HTMLFormElement>(null)
  const callbackHeading = useRef<HTMLHeadingElement>(null)
  const inFlight = useRef(false)
  const mounted = useRef(false)
  const [askDate, setAskDate] = useState(false)
  const [day, setDay] = useState(() => inDays(1))
  const [saved, setSaved] = useState<Selection | null>(null)
  const [advance, setAdvance] = useState(continueAfterOutcome)
  const save = useMutation({
    mutationFn: ({ outcome, when }: Selection) => api.setOutcome(comm.id, outcome, when),
    onSuccess: async (result, selection) => {
      const key = ['communications', comm.patient_id]
      await qc.cancelQueries({ queryKey: key })
      qc.setQueryData<Communication[]>(key, (previous) => previous?.map((item) => item.id === result.id ? result : item))
      if (callbackForm.current?.contains(document.activeElement)) callbackTrigger.current?.focus()
      setAskDate(false)
      setSaved(selection)
      for (const key of CONTACT_KEYS) {
        if (key !== 'next' || !selection.advance) void qc.invalidateQueries({ queryKey: [key] })
      }
      toast(selection.when ? `Итог записан, перезвонить ${date(selection.when)}` : `Итог записан: ${OUTCOMES[result.outcome ?? selection.outcome].toLowerCase()}`)
      if (selection.advance && mounted.current) {
        const refreshed = await next.refetch()
        const to = refreshed.isSuccess && refreshed.data ? linkTo(refreshed.data) : null
        if (to && mounted.current) navigate(to)
      }
    },
    onSettled: () => { inFlight.current = false },
  })
  const today = inDays(0)
  const callbackUnchanged = comm.outcome === 'callback' && saved?.when === day
  const canSchedule = !save.isPending && day >= today && !callbackUnchanged
  const canAdvance = active && !!next.data?.patient_id

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (askDate) callbackHeading.current?.focus()
  }, [askDate])

  const setCallbackOpen = (open: boolean) => {
    if (inFlight.current) return
    if (save.isError) save.reset()
    setAskDate(open)
    if (!open) callbackTrigger.current?.focus()
  }
  const updateDay = (nextDay: string) => {
    setDay(nextDay)
    if (save.isError) save.reset()
  }
  const submit = (outcome: OutcomeCode, when?: string) => {
    if (inFlight.current || (comm.outcome === outcome && (outcome !== 'callback' || callbackUnchanged))) return
    inFlight.current = true
    save.mutate({ outcome, when, advance: advance && canAdvance })
  }

  return (
    <div className="recall-outcome-controls">
      {canAdvance && (
        <label className="recall-advance-field">
          <input type="checkbox" checked={advance} disabled={save.isPending} onChange={(event) => {
            continueAfterOutcome = event.target.checked
            setAdvance(event.target.checked)
          }} />
          После записи открыть следующего пациента
        </label>
      )}
      <div className="recall-outcome-actions" role="group" aria-labelledby="recall-outcome-heading">
        {ACTIONS.map(({ code, hint, icon: Icon }) => {
          const isCallback = code === 'callback'
          const picked = comm.outcome === code
          return (
            <button type="button" className={picked ? 'recall-outcome-choice is-picked' : 'recall-outcome-choice'}
              key={code} ref={isCallback ? callbackTrigger : undefined}
              aria-pressed={isCallback ? undefined : picked} aria-expanded={isCallback ? askDate : undefined}
              aria-controls={isCallback && askDate ? 'recall-callback-form' : undefined}
              aria-disabled={save.isPending || (!isCallback && picked)}
              onClick={() => isCallback ? setCallbackOpen(!askDate) : submit(code)}>
              <span><Icon size={16} aria-hidden="true" /> <strong>{OUTCOMES[code]}</strong></span>
              <small>{picked ? 'Записано' : hint}</small>
            </button>
          )
        })}
      </div>
      {askDate && (
        <form ref={callbackForm} id="recall-callback-form" aria-labelledby="recall-callback-heading" className="recall-callback-form"
          onSubmit={(event) => { event.preventDefault(); if (canSchedule) submit('callback', day) }}
          onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setCallbackOpen(false) } }}>
          <h3 id="recall-callback-heading" ref={callbackHeading} tabIndex={-1}>Когда перезвонить</h3>
          <div className="recall-presets">
            {CALLBACK_PRESETS.map(([label, days]) => {
              const preset = inDays(days)
              return <Button key={label} type="button" disabled={save.isPending} aria-pressed={day === preset}
                variant={day === preset ? 'primary' : 'secondary'} onClick={() => updateDay(preset)}>{label}</Button>
            })}
          </div>
          <label className="recall-field">
            <span>Дата звонка</span>
            <input type="date" required value={day} min={today} disabled={save.isPending} className="ui-input"
              onChange={(event) => updateDay(event.target.value)} />
          </label>
          {callbackUnchanged && <p className="recall-subtle">Эта дата уже записана.</p>}
          <div className="recall-presets">
            <Button type="submit" disabled={!canSchedule}>{advance && canAdvance ? 'Поставить задачу и перейти дальше' : 'Поставить задачу'}</Button>
            <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => setCallbackOpen(false)}>Отмена</Button>
          </div>
        </form>
      )}
      {saved && !save.isPending && (
        <div className="recall-outcome-saved" role="status">
          <OutcomeStamp outcome={saved.outcome} fresh />
          <p>
            Итог виден в <Link to="/journal" className="recall-inline-link">журнале</Link>.
            {saved.outcome === 'no_answer' && <> Задача перезвонить завтра появилась в <Link to="/tasks" className="recall-inline-link">задачах</Link>.</>}
            {saved.outcome === 'callback' && saved.when && <> Задача перезвонить {date(saved.when)} появилась в <Link to="/tasks" className="recall-inline-link">задачах</Link>.</>}
            {saved.outcome === 'booked' && ' Пациент выйдет из очереди на 60 дней.'}
            {saved.outcome === 'declined' && ' Пациент выйдет из очереди на 180 дней.'}
          </p>
        </div>
      )}
      <p role="status" className={save.isPending ? 'recall-subtle' : 'sr-only'}>{save.isPending ? 'Записываем итог…' : ''}</p>
      {save.isError && <p role="alert" className="recall-error">
        {save.error.message === 'Failed to fetch' ? 'Не удалось записать итог. Повторите попытку.' : save.error.message}
      </p>}
    </div>
  )
}
