import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ChevronDown, Copy, Send, Sparkles, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, CONTACT_KEYS, type Channel, type PatientCard } from '../../lib/api'

import { useToast } from '../../lib/toast'
import { Button, Card, Skeleton } from '../ui'
import { NextPatient } from './NextPatient'
import { Outcome } from './Outcome'

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Clipboard API недоступен (http не на localhost, запрет браузера) — пробуем старый способ через выделение
  }
  const focused = document.activeElement as HTMLElement | null
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  try {
    area.select()
    return document.execCommand('copy')
  } catch {
    return false  // не вышло и так — интерфейс попросит скопировать вручную
  } finally {
    area.remove()
    focused?.focus()  // возвращаем фокус туда, где работал менеджер
  }
}

export function OutreachPanel({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const toast = useToast()
  const recs = useQuery({ queryKey: ['recommendations', patient.id], queryFn: () => api.recommendations(patient.id) })
  const comms = useQuery({ queryKey: ['communications', patient.id], queryFn: () => api.patientCommunications(patient.id) })
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const [active, setActive] = useState(0)
  const [text, setText] = useState('')
  const [channel, setChannel] = useState<Channel>('manual')
  const [showOthers, setShowOthers] = useState(false)
  const current = recs.data?.recommendations[active]
  const refresh = () => CONTACT_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

  // Текст подставляется заново только при смене шаблона: правки менеджера не затираются при обновлении данных
  const [textFor, setTextFor] = useState<number | undefined>(undefined)
  if (current?.template_id !== textFor) {
    setTextFor(current?.template_id)
    setText(current?.text ?? '')
  }

  const undo = useMutation({
    mutationFn: (id: number) => api.undoCommunication(id),
    onSuccess: () => { send.reset(); refresh(); toast('Отметка отменена') },
    onError: (e) => toast(e.message),
  })
  const inFlight = useRef(false)  // второй клик до перерисовки (кнопка ещё не заблокирована) не должен дать вторую отметку
  const send = useMutation({
    mutationFn: async () => {
      const copied = channel === 'manual' ? await copyText(text) : true
      const result = await api.sendCommunication(patient.id, {
        template_id: current?.template_id ?? null, segment: current?.segment ?? null, channel, text,
      })
      return { ...result, copied }
    },
    onSettled: () => { inFlight.current = false },
    onSuccess: (c) => {
      refresh()
      if (c.duplicate) { toast('Эта отправка уже отмечена'); return }
      if (c.status !== 'sent') return
      if (channel === 'manual') {
        toast(c.copied ? 'Текст скопирован, отправка отмечена' : 'Отправка отмечена', { action: { label: 'Отменить', run: () => undo.mutate(c.id) } })
      } else toast('Сообщение отправлено')  // ушедшее в Telegram не отменить
    },
  })
  const changed = () => { if (send.data) send.reset() }  // новая правка — новая отправка
  const choose = (i: number) => { setActive(i); changed() }
  const blocker = !patient.marketing_consent
    ? 'Нет согласия пациента на сообщения — отметьте его в контактах ниже.'
    : channel === 'manual' && !patient.phone ? 'Телефон не указан — добавьте его в контактах ниже.' : null
  const sent = send.data?.status === 'sent' ? send.data : null
  // Итог ставится к последней отправке — и сразу после отметки, и вернувшись к пациенту позже (после звонка)
  const latest = comms.data?.[0]
  const awaitingOutcome = latest && latest.status === 'sent' && (!latest.outcome || latest.id === sent?.id) ? latest : null
  const recommendations = recs.data?.recommendations ?? []
  const others = recommendations.map((r, i) => ({ r, i })).filter(({ i }) => i !== 0)

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-brand-600 to-brand-700 px-5 py-4 text-white">
        <div className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4" /> Рекомендация</div>
        <p className="mt-1 text-[13px] text-brand-100">Повод для связи и подобранный шаблон</p>
      </div>
      <div className="space-y-4 p-5">
        {recs.isLoading && <Skeleton className="h-40" />}
        {recs.data && recs.data.segments.length === 0 && (
          <p className="text-sm text-stone-500">Поводов для связи нет: пациент был недавно или лечение идёт по плану.</p>
        )}
        {recs.data && recs.data.segments.length > 0 && (
          <>
            <ul className="space-y-1.5">
              {recs.data.segments.map((s, i) => (
                <li key={s.code} className={clsx('text-[13px]', i === 0 ? 'text-stone-800' : 'text-stone-500')}>
                  <span className="font-medium">{s.title}</span> — {s.reason}
                </li>
              ))}
            </ul>
            {recommendations.length === 0 ? (
              <p className="rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
                Нет подходящего шаблона. <Link to="/templates" className="font-medium underline">Добавьте его</Link> для этого повода.
              </p>
            ) : (
              <>
                <div className="rounded-xl bg-brand-50/60 px-3 py-2.5">
                  <div className="text-[13px] font-medium text-stone-900">
                    {active === 0 ? 'Рекомендуем' : 'Выбран'}: {current?.title}
                  </div>
                  {current?.reason && <div className="mt-0.5 text-xs text-stone-500">{current.reason}</div>}
                </div>
                {others.length > 0 && (
                  <div>
                    <button type="button" onClick={() => setShowOthers(!showOthers)} aria-expanded={showOthers}
                      className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800">
                      Другие шаблоны · {others.length}
                      <ChevronDown className={clsx('size-3.5 transition-transform', showOthers && 'rotate-180')} />
                    </button>
                    {showOthers && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[{ r: recommendations[0], i: 0 }, ...others].map(({ r, i }) => (
                          <button key={r.template_id} onClick={() => choose(i)} title={`Совпадение с пациентом: ${Math.round(r.score * 100)} %`}
                            className={clsx('rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                              i === active ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-600/20' : 'text-stone-500 hover:bg-stone-50')}>
                            {r.title}{i === 0 && ' (рекомендуем)'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <textarea value={text} onChange={(e) => { setText(e.target.value); changed() }} rows={8} aria-label="Текст сообщения"
                  className="w-full resize-y rounded-xl border border-stone-200 p-3 text-[13px] leading-relaxed text-stone-800 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-medium">
                  {(['manual', 'telegram'] as const).map((c) => (
                    <button key={c} onClick={() => { setChannel(c); changed() }}
                      disabled={c === 'telegram' && !meta.data?.telegram}
                      title={c === 'telegram' && !meta.data?.telegram ? 'Задайте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID на бэкенде' : undefined}
                      className={clsx('rounded-lg py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                        channel === c ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500')}>
                      {c === 'manual' ? 'Вручную' : 'Telegram (демо)'}
                    </button>
                  ))}
                </div>
                {blocker && (
                  <p className="flex gap-2 text-xs text-amber-700"><TriangleAlert className="size-4 shrink-0" /> {blocker}</p>
                )}
                <Button className="w-full" disabled={!text.trim() || !!blocker || send.isPending || !!sent} onClick={() => { if (inFlight.current) return; inFlight.current = true; send.mutate() }}>
                  {sent ? <><Check className="size-4" /> Отмечено</>
                    : channel === 'manual' ? <><Copy className="size-4" /> Скопировать и отметить отправку</> : <><Send className="size-4" /> Отправить</>}
                </Button>
                {sent && channel === 'manual' && !sent.copied && (
                  <p className="text-[13px] text-amber-700">Скопировать автоматически не удалось — выделите текст выше и скопируйте вручную.</p>
                )}
                {(send.data?.status === 'failed' || send.error) && (
                  <p className="text-[13px] text-rose-700">{send.data?.error ?? send.error?.message}</p>
                )}
                {(sent || awaitingOutcome) && (
                  <div className="space-y-3 border-t border-stone-100 pt-4">
                    {awaitingOutcome && <Outcome key={awaitingOutcome.id} comm={awaitingOutcome} />}
                    {sent && <NextPatient patientId={patient.id} variant="button" />}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
