import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ChevronDown, Copy, ExternalLink, Send, Sparkles, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, CONTACT_KEYS, type Channel, type PatientCard, type VisitEvidence } from '../../lib/api'
import { copyNow, copyText, phoneLink } from '../../lib/messengers'
import { useUser } from '../../lib/auth'
import { date } from '../../lib/format'

import { useToast } from '../../lib/toast'
import { Button, Card, Skeleton } from '../ui'
import { NextPatient } from './NextPatient'
import { Outcome } from './Outcome'

const visitKey = (visit: VisitEvidence) => `${visit.visit_date ?? ''}/${visit.visit_number ?? ''}`
const evidenceKey = (visit: VisitEvidence) => JSON.stringify([visitKey(visit), visit.service, visit.doctor, visit.due_date])

function EvidenceDate({ iso }: { iso: string }) {
  return <time dateTime={iso}>{date(`${iso}T00:00:00`)}</time>
}

function EvidenceVisits({ evidence, visitIds }: { evidence?: VisitEvidence[]; visitIds: ReadonlyMap<string, number> }) {
  if (!evidence?.length) return null
  const visits = new Map(evidence
    .filter((visit) => visit.visit_number || visit.visit_date || visit.service || visit.doctor || visit.due_date)
    .map((visit) => [evidenceKey(visit), visit]))
  if (!visits.size) return null
  return (
    <ul aria-label="Связанные визиты" className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
      {Array.from(visits, ([key, visit]) => {
        const label = visit.visit_number ? `Визит № ${visit.visit_number}` : 'Визит'
        const sourceId = visit.visit_number ? visitIds.get(visit.visit_number) : undefined
        return (
          <li key={key} className="wrap-anywhere">
            {sourceId === undefined ? label : (
              <a href={`#visit-${sourceId}`} className="font-medium underline underline-offset-2">{label}</a>
            )}
            {visit.visit_date && <> · <EvidenceDate iso={visit.visit_date} /></>}
            {visit.service && <span className="block">{visit.service}</span>}
            {visit.doctor && <span className="block">Исполнитель: {visit.doctor}</span>}
            {visit.due_date && <span className="block">Срок: <EvidenceDate iso={visit.due_date} /></span>}
          </li>
        )
      })}
    </ul>
  )
}

type Tab = 'manual' | 'whatsapp' | 'telegram' | 'max'
const TABS: { code: Tab; title: string }[] = [
  { code: 'manual', title: 'Вручную' }, { code: 'whatsapp', title: 'WhatsApp' },
  { code: 'telegram', title: 'Telegram' }, { code: 'max', title: 'MAX' },
]

export function OutreachPanel({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const user = useUser()
  const toast = useToast()
  const recs = useQuery({ queryKey: ['recommendations', patient.id], queryFn: () => api.recommendations(patient.id) })
  const comms = useQuery({ queryKey: ['communications', patient.id], queryFn: () => api.patientCommunications(patient.id) })
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const [active, setActive] = useState(0)
  const [text, setText] = useState('')
  const [tab, setTab] = useState<Tab>('manual')
  const [showOthers, setShowOthers] = useState(false)
  const needsReview = recs.data?.status === 'needs_review'
  const current = needsReview ? undefined : recs.data?.recommendations[active]
  const refresh = () => CONTACT_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))
  const bots = meta.data?.channels
  // Вкладка Telegram: бот пишет сам, если пациент его подключил; иначе чат по номеру, а без телефона — демо-чат
  const telegramBot = !!bots?.telegram && (patient.messengers.telegram || (!!bots.telegram_demo && !patient.phone))
  const channel: Channel = tab === 'telegram' ? (telegramBot ? 'telegram' : 'telegram_link') : tab
  const manualChannel = channel === 'manual' || channel === 'whatsapp' || channel === 'telegram_link'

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
    mutationFn: async (preCopied?: boolean) => {
      const copied = preCopied ?? (channel === 'manual' ? await copyText(text) : true)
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
      if (manualChannel) {
        const label = channel === 'manual' && c.copied ? 'Текст скопирован, отправка отмечена' : 'Отправка отмечена'
        toast(label, { action: { label: 'Отменить', run: () => undo.mutate(c.id) } })
      } else toast('Сообщение отправлено')  // ушедшее через бота не отменить
    },
  })
  const changed = () => { if (send.data) send.reset() }  // новая правка — новая отправка
  const submit = () => {
    if (inFlight.current) return
    inFlight.current = true
    // Чат открываем прямо в обработчике клика: после ожидания браузер заблокирует новое окно
    if (channel === 'whatsapp' && patient.phone) {
      window.open(phoneLink('whatsapp', patient.phone, text), '_blank', 'noopener')
      send.mutate(true)
    } else if (channel === 'telegram_link' && patient.phone) {
      const copied = copyNow(text)  // до открытия окна: потом страница теряет фокус и буфер недоступен
      window.open(phoneLink('telegram', patient.phone), '_blank', 'noopener')
      send.mutate(copied)
    } else send.mutate(undefined)
  }
  const choose = (i: number) => { setActive(i); changed() }
  const blocker = !patient.marketing_consent
    ? 'Нет согласия пациента на сообщения — отметьте его в контактах ниже.'
    : manualChannel && !patient.phone ? 'Телефон не указан — добавьте его в контактах ниже.'
    : channel === 'max' && !patient.messengers.max ? 'Пациент не подключил MAX — отправьте ему приглашение в контактах ниже.'
    : null
  const hint = channel === 'telegram' && !patient.messengers.telegram
    ? 'Пациент не подключил бота — сообщение уйдёт в демо-чат.'
    : channel === 'telegram_link' && bots?.invites
      ? 'Пациент не подключил бота: текст скопируется и откроется чат по номеру. Пригласите его в контактах ниже — тогда бот будет писать сам.'
      : null
  const sent = send.data?.status === 'sent' ? send.data : null
  // Итог ставится к последней отправке — и сразу после отметки, и вернувшись к пациенту позже (после звонка)
  const latest = comms.data?.[0]
  const awaitingOutcome = latest && latest.status === 'sent' && (!latest.outcome || latest.id === sent?.id) ? latest : null
  const recommendations = recs.data?.recommendations ?? []
  const others = recommendations.map((r, i) => ({ r, i })).filter(({ i }) => i !== 0)
  const visitIds = new Map(patient.visits.map(({ number, id }) => [String(number), id]))
  const segmentEvidence = recs.data?.segments.flatMap((segment) => segment.evidence ?? []) ?? []
  const reviewEvidence = recs.data?.review_evidence?.filter((visit) => !segmentEvidence.some((entry) =>
    visitKey(entry) === visitKey(visit)
    && (!visit.service || entry.service === visit.service)
    && (!visit.doctor || entry.doctor === visit.doctor)
    && (!visit.due_date || entry.due_date === visit.due_date)))

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-brand-600 to-brand-700 px-5 py-4 text-white">
        <div className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4" /> Рекомендация</div>
        <p className="mt-1 text-[13px] text-brand-100">
          {needsReview ? 'Поводы для связи и связанные визиты' : 'Повод для связи и подобранный шаблон'}
        </p>
      </div>
      <div className="space-y-4 p-5">
        {recs.isLoading && <Skeleton className="h-40" />}
        {recs.error && <p role="alert" className="text-[13px] text-rose-700">Не удалось загрузить рекомендацию: {recs.error.message}</p>}
        {needsReview && (
          <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 wrap-anywhere">
              <div role="alert">
                <p className="font-medium">Требуется проверка</p>
                <p className="mt-0.5">{recs.data?.review_reason || 'Проверьте историю визитов перед обращением к пациенту.'}</p>
              </div>
              <EvidenceVisits evidence={reviewEvidence} visitIds={visitIds} />
            </div>
          </div>
        )}
        {!needsReview && recs.data?.segments.length === 0 && (
          <p className="text-sm text-stone-500">По доступной истории нет повода для контакта.</p>
        )}
        {recs.data && recs.data.segments.length > 0 && (
          <ul className="space-y-1.5">
            {recs.data.segments.map((s, i) => (
              <li key={s.code} className={clsx('text-[13px]', i === 0 ? 'text-stone-800' : 'text-stone-500')}>
                <span className={clsx('font-semibold', i === 0 && 'text-stone-900')}>{s.title}</span> — {s.reason}
                {s.sources?.includes('kev-4b') && (
                  <span className="ml-2 text-xs text-stone-500">{s.sources.includes('rules') ? 'Правила и Kev‑4B' : 'Kev‑4B'}</span>
                )}
                <EvidenceVisits evidence={s.evidence} visitIds={visitIds} />
              </li>
            ))}
          </ul>
        )}
        {!needsReview && recs.data && recs.data.segments.length > 0 && (
          <>
            {recommendations.length === 0 ? (
              <p className="rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
                {user.role === 'admin'
                  ? <>Нет подходящего шаблона. <Link to="/templates" className="font-medium underline">Добавьте его</Link> для этого повода.</>
                  : 'Нет подходящего шаблона — попросите администратора добавить его для этого повода.'}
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
                          <button key={r.template_id} onClick={() => choose(i)}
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
                <div className="@container">
                <div role="group" aria-label="Канал отправки" className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-medium @xs:grid-cols-4">
                  {TABS.map(({ code, title }) => {
                    const off = code === 'max' && !bots?.max
                    const linked = (code === 'telegram' || code === 'max') && patient.messengers[code]
                    return (
                      <button key={code} onClick={() => { setTab(code); changed() }} disabled={off} aria-pressed={tab === code}
                        title={off ? 'Бот MAX не настроен' : undefined}
                        className={clsx('inline-flex min-w-0 items-center justify-center gap-1 rounded-lg px-1 py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                          tab === code ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-500')}>
                        {title}
                        {linked && <><span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-emerald-500" /><span className="sr-only">, бот подключён</span></>}
                      </button>
                    )
                  })}
                </div>
                </div>
                {blocker && (
                  <p className="flex gap-2 text-xs text-amber-700"><TriangleAlert className="size-4 shrink-0" /> {blocker}</p>
                )}
                {!blocker && hint && <p className="text-xs text-stone-500">{hint}</p>}
                <Button className="w-full" disabled={!text.trim() || !!blocker || send.isPending || !!sent} onClick={submit}>
                  {sent ? <><Check className="size-4" /> Отмечено</>
                    : channel === 'manual' ? <><Copy className="size-4" /> Скопировать и отметить отправку</>
                    : channel === 'whatsapp' ? <><ExternalLink className="size-4" /> Открыть WhatsApp и отметить</>
                    : channel === 'telegram_link' ? <><ExternalLink className="size-4" /> Открыть Telegram и отметить</>
                    : channel === 'telegram' && !patient.messengers.telegram ? <><Send className="size-4" /> Отправить в демо-чат</>
                    : <><Send className="size-4" /> Отправить</>}
                </Button>
                {sent && (channel === 'manual' || channel === 'telegram_link') && !sent.copied && (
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
