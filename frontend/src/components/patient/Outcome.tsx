import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { useState } from 'react'
import { api, CONTACT_KEYS, OUTCOMES, type Communication, type Outcome as OutcomeCode } from '../../lib/api'
import { date, inDays } from '../../lib/format'
import { useToast } from '../../lib/toast'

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
  const save = useMutation({
    mutationFn: ({ outcome, when }: { outcome: OutcomeCode; when?: string }) => api.setOutcome(comm.id, outcome, when),
    onSuccess: (c, { outcome, when }) => {
      setAskDate(false)
      setPicked(c.outcome)
      CONTACT_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
      toast(outcome === 'callback' && when ? `Итог записан, перезвонить ${date(when)}` : `Итог записан: ${OUTCOMES[c.outcome!].toLowerCase()}`)
    },
  })

  return (
    <div className="space-y-2">
      <div className="text-xs font-medium text-stone-500">Итог контакта</div>
      <div className="grid grid-cols-2 gap-1.5">
        {(Object.keys(OUTCOMES) as OutcomeCode[]).map((o) => (
          <button key={o} type="button" title={HINTS[o]} disabled={save.isPending}
            onClick={() => (o === 'callback' ? setAskDate(!askDate) : save.mutate({ outcome: o }))}
            className={clsx('rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors disabled:opacity-50',
              picked === o ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50')}>
            {OUTCOMES[o]}
          </button>
        ))}
      </div>
      {askDate && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-stone-50 p-2">
          {CALLBACK_PRESETS.map(([label, n]) => (
            <button key={label} type="button" onClick={() => setDay(inDays(n))}
              className={clsx('rounded-lg px-2 py-1 text-xs font-medium', day === inDays(n) ? 'bg-brand-600 text-white' : 'bg-white text-stone-600 hover:bg-stone-100')}>
              {label}
            </button>
          ))}
          <input type="date" value={day} min={inDays(0)} onChange={(e) => setDay(e.target.value)} aria-label="Дата звонка"
            className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs" />
          <button type="button" disabled={!day || save.isPending} onClick={() => save.mutate({ outcome: 'callback', when: day })}
            className="ml-auto rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50">
            Поставить задачу
          </button>
        </div>
      )}
      {save.error && <p className="text-xs text-rose-600">{save.error.message}</p>}
    </div>
  )
}
