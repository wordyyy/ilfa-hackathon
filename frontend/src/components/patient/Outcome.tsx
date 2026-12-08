import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, CONTACT_KEYS, OUTCOMES, type Communication, type Outcome as OutcomeCode } from '../../lib/api'
import { date, inDays } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { OutcomeStamp } from '../ui'

const HINTS: Record<OutcomeCode, string> = {
  no_answer: 'Поставим задачу перезвонить завтра',
  callback: 'Поставим задачу на выбранный день',
  booked: 'Пациент уйдёт из очереди на 60 дней',
  declined: 'Не будем беспокоить полгода',
}
const CALLBACK_PRESETS: [string, number][] = [['Завтра', 1], ['Через 3 дня', 3], ['Через неделю', 7]]

/** Итог контакта: одна кнопка — и следующий шаг (задача, пауза в очереди) ставится сам. */
export function Outcome({ comm }: { comm: Communication }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [askDate, setAskDate] = useState(false)
  const [day, setDay] = useState(inDays(1))
  const [picked, setPicked] = useState(comm.outcome)
  const [preview, setPreview] = useState<OutcomeCode | null>(null)  // наведение или фокус: что произойдёт при нажатии
  const inFlight = useRef(false)  // повторное нажатие до ответа сервера не отправляет итог второй раз
  const [saved, setSaved] = useState<{ outcome: OutcomeCode; when?: string } | null>(null)  // куда ушёл результат
  const save = useMutation({
    mutationFn: ({ outcome, when }: { outcome: OutcomeCode; when?: string }) => api.setOutcome(comm.id, outcome, when),
    onSettled: () => { inFlight.current = false },
    onSuccess: (c, { outcome, when }) => {
      setAskDate(false)
      setPreview(null)
      setSaved({ outcome, when })  // после сохранения подсказка показывает записанный итог, даже если фокус остался на кнопке
      setPicked(c.outcome)
      CONTACT_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
      toast(outcome === 'callback' && when ? `Итог записан, перезвонить ${date(when)}` : `Итог записан: ${OUTCOMES[c.outcome!].toLowerCase()}`)
    },
  })

  const commit = (outcome: OutcomeCode, when?: string) => {
    if (inFlight.current) return
    inFlight.current = true
    save.mutate({ outcome, when })
  }
  const shown = preview ?? picked
  const hintId = `outcome-hint-${comm.id}`

  return (
    <div className="space-y-2">
      <div className="text-[12px] font-medium tracking-[0.01em] text-stone-600">Итог контакта</div>
      <div className="grid grid-cols-2 gap-1.5" onMouseLeave={() => setPreview(null)}>
        {(Object.keys(OUTCOMES) as OutcomeCode[]).map((o) => (
          <button key={o} type="button" disabled={save.isPending} aria-pressed={picked === o} aria-describedby={hintId}
            onMouseEnter={() => setPreview(o)} onFocus={() => setPreview(o)} onBlur={() => setPreview(null)}
            onClick={() => (o === 'callback' ? setAskDate(!askDate) : commit(o))}
            className={clsx('press min-h-9 cursor-pointer border px-2 text-[13px] font-medium disabled:cursor-wait disabled:opacity-60',
              picked === o ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50')}>
            {OUTCOMES[o]}
          </button>
        ))}
      </div>
      <p id={hintId} className="min-h-[1.25rem] text-[12.5px] text-stone-600">
        {save.isPending ? 'Сохраняем итог…' : shown ? `${picked === shown ? 'Записано. ' : ''}${HINTS[shown]}` : 'Отметьте, чем закончился контакт, — следующий шаг поставится сам'}
      </p>
      {askDate && (
        <div className="flex flex-wrap items-center gap-1.5 border border-stone-200 bg-stone-50 p-2">
          {CALLBACK_PRESETS.map(([label, n]) => (
            <button key={label} type="button" onClick={() => setDay(inDays(n))} aria-pressed={day === inDays(n)}
              className={clsx('press min-h-8 cursor-pointer border px-2 text-[12.5px] font-medium',
                day === inDays(n) ? 'border-graphite bg-graphite text-white' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400')}>
              {label}
            </button>
          ))}
          <input type="date" value={day} min={inDays(0)} onChange={(e) => setDay(e.target.value)} aria-label="Дата звонка"
            className="h-8 border border-stone-300 bg-white px-2 text-[12.5px]" />
          <button type="button" disabled={!day || save.isPending} onClick={() => commit('callback', day)}
            className="press ml-auto h-8 cursor-pointer bg-brand-600 px-3 text-[12.5px] font-medium text-white hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60">
            {save.isPending ? 'Ставим…' : 'Поставить задачу'}
          </button>
        </div>
      )}
      {saved && !save.isPending && (
        <p role="status" className="border border-context-line bg-white px-3 py-2 text-[12.5px] leading-relaxed text-stone-800">
          <OutcomeStamp outcome={saved.outcome} fresh className="mr-2 align-middle" />
          Итог виден в <Link to="/journal" className="font-medium text-brand-700 underline underline-offset-4">журнале</Link>
          {saved.outcome === 'no_answer' && <>; задача «Перезвонить» на завтра — в <Link to="/tasks" className="font-medium text-brand-700 underline underline-offset-4">задачах</Link></>}
          {saved.outcome === 'callback' && <>; задача «Перезвонить» на {date(saved.when ?? inDays(1))} — в <Link to="/tasks" className="font-medium text-brand-700 underline underline-offset-4">задачах</Link></>}
          {saved.outcome === 'booked' && <>; пациент выйдет из очереди на 60 дней</>}
          {saved.outcome === 'declined' && <>; беспокоить не будем полгода</>}
          . Дальше — следующий пациент.
        </p>
      )}
      {save.error && (
        <p role="alert" className="border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
          Итог не сохранился: {save.error.message}. Выбор на месте — нажмите ещё раз.
        </p>
      )}
    </div>
  )
}
