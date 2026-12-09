import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ChevronDown, CircleCheck, Copy, ExternalLink, Sparkles, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, CONTACT_KEYS, type Channel, type PatientCard, type VisitEvidence } from '../../lib/api'
import { copyNow, copyText, MAX_WEB, phoneLink } from '../../lib/messengers'
import { useUser } from '../../lib/auth'
import { date, dateTime } from '../../lib/format'

import { useToast } from '../../lib/toast'
import { Button, ReasonMark, Segmented, Skeleton } from '../ui'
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

// Все каналы — сообщение пишет менеджер со своего аккаунта: CRM открывает чат, копирует текст и отмечает отправку
const TABS: { code: Channel; title: string }[] = [
  { code: 'manual', title: 'Вручную' }, { code: 'whatsapp', title: 'WhatsApp' },
  { code: 'telegram_link', title: 'Telegram' }, { code: 'max_link', title: 'MAX' },
]

export function OutreachPanel({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const user = useUser()
  const toast = useToast()
  const recs = useQuery({ queryKey: ['recommendations', patient.id], queryFn: () => api.recommendations(patient.id) })
  const comms = useQuery({ queryKey: ['communications', patient.id], queryFn: () => api.patientCommunications(patient.id) })
  const [active, setActive] = useState(0)
  const [text, setText] = useState('')
  const [channel, setChannel] = useState<Channel>('manual')
  const [showOthers, setShowOthers] = useState(false)
  const needsReview = recs.data?.status === 'needs_review'
  // Повод есть, а шаблона нет — менеджер пишет сам; контакт всё равно учитывается по поводу
  const ownMessage = recs.data?.status === 'no_template'
  // Шаблонов после обновления могло стать меньше — тогда возвращаемся к рекомендуемому
  const shown = active < (recs.data?.recommendations.length ?? 0) ? active : 0
  const current = needsReview ? undefined : recs.data?.recommendations[shown]
  const refresh = () => CONTACT_KEYS.forEach((k) => qc.invalidateQueries({ queryKey: [k] }))

  // Текст подставляется заново только при смене шаблона: правки менеджера не затираются при обновлении данных,
  // и своё сообщение не заменяется шаблоном, который появился, пока менеджер писал
  const [textFor, setTextFor] = useState<number | undefined>(undefined)
  if (current?.template_id !== textFor) {
    setTextFor(current?.template_id)
    if (textFor !== undefined || !text.trim()) setText(current?.text ?? '')
  }

  // «Сверено»: визиты проверены в программе клиники — пациент возвращается в работу по остальной истории
  const resolve = useMutation({
    mutationFn: async (key: string) => {
      await api.resolveReview(patient.id, key)
      return api.recommendations(patient.id)
    },
    onSuccess: (next) => {
      qc.setQueryData(['recommendations', patient.id], next)
      refresh()
      toast(next.status === 'needs_review'
        ? 'Сверка снята. В истории есть ещё одна запись, которую нужно сверить'
        : next.status === 'no_outreach'
          ? 'Сверка снята. Других поводов для связи в истории нет — пациент вышел из очереди'
          : 'Сверка снята — пациент вернулся в очередь')
    },
    onError: (e) => {
      toast(e.message)
      refresh()  // сверка могла сняться, а не загрузиться только обновлённая карточка
      qc.invalidateQueries({ queryKey: ['recommendations', patient.id] })
    },
  })
  const confirmResolve = () => {
    const key = recs.data?.review_key
    if (!key || resolve.isPending) return
    if (window.confirm('Визиты проверены в программе клиники и относятся к этому пациенту? Сверка снимется, '
      + 'и пациент вернётся в работу по остальной истории.')) resolve.mutate(key)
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
        template_id: current?.template_id ?? null,
        segment: current?.segment ?? (ownMessage ? recs.data?.primary_segment ?? null : null), channel, text,
      })
      return { ...result, copied }
    },
    onSettled: () => { inFlight.current = false },
    onSuccess: (c) => {
      refresh()
      if (c.duplicate) { toast('Эта отправка уже отмечена'); return }
      if (c.status !== 'sent') return
      const label = channel !== 'whatsapp' && c.copied ? 'Текст скопирован, отправка отмечена' : 'Отправка отмечена'
      toast(label, { action: { label: 'Отменить', run: () => undo.mutate(c.id) } })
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
    } else if ((channel === 'telegram_link' || channel === 'max_link') && patient.phone) {
      const copied = copyNow(text)  // до открытия окна: потом страница теряет фокус и буфер недоступен
      window.open(channel === 'max_link' ? MAX_WEB : phoneLink('telegram', patient.phone), '_blank', 'noopener')
      send.mutate(copied)
    } else send.mutate(undefined)
  }
  const choose = (i: number) => { setActive(i); changed() }
  const blocker = !patient.marketing_consent
    ? 'Нет согласия пациента на сообщения — отметьте его в контактах ниже.'
    : !patient.phone ? 'Телефон не указан — добавьте его в контактах ниже.'
    : null
  const hint = channel === 'telegram_link'
    ? 'Текст скопируется, и откроется чат с пациентом в вашем Telegram — вставьте текст и отправьте.'
    : channel === 'max_link'
      ? `MAX не открывает чат по номеру: текст скопируется, откроется MAX — найдите пациента по номеру ${patient.phone ?? ''} и вставьте текст.`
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
    <section className="border-t border-[#d9cebf] first:border-t-0">
      <div className="flex items-start gap-2.5 px-5 pt-4">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-700" aria-hidden="true" />
        <div>
          <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-stone-900">Повод и сообщение</h2>
          <p className="mt-0.5 text-[12.5px] text-stone-600">
            {needsReview ? 'Писать пока нельзя — историю визитов нужно сверить'
              : ownMessage ? 'Почему связаться, ваше сообщение и итог контакта'
              : 'Почему связаться, готовый текст и итог контакта'}
          </p>
        </div>
      </div>
      <div className="space-y-4 p-5">
        {recs.isLoading && <Skeleton className="h-40" />}
        {recs.error && <p role="alert" className="text-[13px] text-rose-700">Не удалось загрузить рекомендацию: {recs.error.message}</p>}
        {needsReview && (
          <div className="flex gap-2 border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-950">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 wrap-anywhere">
              <div role="alert">
                <p className="font-medium">Требуется сверка</p>
                <p className="mt-0.5">{recs.data?.review_reason || 'Проверьте историю визитов перед обращением к пациенту.'}</p>
              </div>
              <EvidenceVisits evidence={reviewEvidence} visitIds={visitIds} />
              <p className="mt-2 text-amber-900">
                Мессенджеры и отметка отправки закрыты: писать пациенту по истории, которая может быть чужой или неполной, нельзя.
                Проверьте эти визиты в программе клиники. Если всё сходится — отметьте «Сверено», и пациент вернётся в работу.
              </p>
              {recs.data?.review_key && (
                <Button variant="secondary" size="sm" className="mt-2.5" onClick={confirmResolve} disabled={resolve.isPending}>
                  <CircleCheck className="size-4" aria-hidden="true" />
                  {resolve.isPending ? 'Снимаем сверку…' : 'Сверено'}
                </Button>
              )}
            </div>
          </div>
        )}
        {!needsReview && recs.data?.last_resolution && (
          <p className="flex gap-1.5 text-[12.5px] text-stone-600">
            <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-stone-500" aria-hidden="true" />
            <span className="min-w-0 wrap-anywhere">
              Сверка снята <span className="tabular">{dateTime(recs.data.last_resolution.created_at)}</span>
              {recs.data.last_resolution.user_name && <> · {recs.data.last_resolution.user_name}</>}
              : «{recs.data.last_resolution.reason}»
            </span>
          </p>
        )}
        {!needsReview && recs.data?.segments.length === 0 && (
          <p className="text-sm text-stone-600">По доступной истории нет повода для контакта.</p>
        )}
        {recs.data && recs.data.segments.length > 0 && (
          <ul className="space-y-1.5">
            {recs.data.segments.map((s, i) => (
              <li key={s.code} className={clsx('text-[13px] leading-relaxed', i === 0 ? 'text-stone-800' : 'text-stone-500')}>
                <div className="mb-1"><ReasonMark segment={s.code} /></div>
                <span className={clsx('font-semibold', i === 0 ? 'text-stone-900' : 'text-stone-600')}>{s.title}</span> — {s.reason}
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
              <p className="border-t border-stone-200 pt-3.5 text-[12.5px] leading-relaxed text-stone-600">
                Готового шаблона для этого повода нет — напишите сообщение сами и выберите, куда отправить.
                {user.role === 'admin' && <> Чтобы в следующий раз текст был готов, <Link to="/templates" target="_blank" rel="noopener" className="font-medium text-stone-800 underline underline-offset-2">добавьте шаблон</Link>.</>}
              </p>
            ) : (
              <>
                <div className="border-t border-stone-200 pt-3.5">
                  <div className="text-[12px] font-medium tracking-[0.01em] text-stone-500">{shown === 0 ? 'Рекомендуемый шаблон' : 'Выбранный шаблон'}</div>
                  <div className="mt-0.5 text-[13.5px] font-semibold text-stone-900">{current?.title}</div>
                  {current?.reason && <div className="mt-0.5 text-[12px] text-stone-500">{current.reason}</div>}
                </div>
                {others.length > 0 && (
                  <div>
                    <button type="button" onClick={() => setShowOthers(!showOthers)} aria-expanded={showOthers}
                      className="inline-flex min-h-8 cursor-pointer items-center gap-1 text-[12.5px] font-medium text-stone-600 hover:text-stone-900">
                      Другие шаблоны · {others.length}
                      <ChevronDown className={clsx('size-3.5 transition-transform duration-150', showOthers && 'rotate-180')} />
                    </button>
                    {showOthers && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[{ r: recommendations[0], i: 0 }, ...others].map(({ r, i }) => (
                          <button key={r.template_id} onClick={() => choose(i)}
                            aria-pressed={i === shown}
                            className={clsx('press min-h-8 cursor-pointer border px-2.5 text-[12.5px] font-medium',
                              i === shown ? 'border-graphite bg-graphite text-white' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400')}>
                            {r.title}{i === 0 && ' (рекомендуем)'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            {(current || ownMessage) && (
              <>
                <label className="block">
                  <span className="mb-1 block text-[12px] font-medium tracking-[0.01em] text-stone-600">
                    {current ? 'Текст сообщения — можно поправить' : 'Ваше сообщение'}
                  </span>
                  <textarea value={text} onChange={(e) => { setText(e.target.value); changed() }} rows={8}
                    placeholder={current ? undefined : `Здравствуйте, ${patient.first_name}! …`}
                    className="block w-full resize-y border border-stone-300 bg-white p-3 text-[13.5px] leading-relaxed text-stone-800 outline-none transition-[border-color,box-shadow] duration-100 hover:border-stone-400 focus:border-brand-600 focus:ring-3 focus:ring-brand-500/15" />
                </label>
                <Segmented label="Канал отправки" value={channel} onChange={(c) => { setChannel(c); changed() }}
                  className="w-full" equal options={TABS.map(({ code, title }) => ({ value: code, label: title }))} />
                {blocker && (
                  <p className="flex gap-2 text-[13px] text-amber-900"><TriangleAlert className="mt-px size-4 shrink-0" aria-hidden="true" /> {blocker}</p>
                )}
                {!blocker && hint && <p className="text-[12.5px] leading-relaxed text-stone-600">{hint}</p>}
                <Button className="w-full" disabled={!text.trim() || !!blocker || send.isPending || !!sent} onClick={submit}>
                  {sent ? <><Check className="size-4" /> Отмечено</>
                    : channel === 'manual' ? <><Copy className="size-4" /> Скопировать и отметить отправку</>
                    : <><ExternalLink className="size-4" /> Открыть {TABS.find((t) => t.code === channel)?.title} и отметить</>}
                </Button>
                {sent && channel !== 'whatsapp' && !sent.copied && (
                  <p className="text-[13px] text-amber-900">Скопировать автоматически не удалось — выделите текст выше и скопируйте вручную.</p>
                )}
                {(send.data?.status === 'failed' || send.error) && (
                  <p role="alert" className="border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
                    Отметка не сохранилась: {send.data?.error ?? send.error?.message}. Текст на месте — нажмите кнопку ещё раз.
                  </p>
                )}
                {(sent || awaitingOutcome) && (
                  <div className="space-y-3 border-t border-stone-200 pt-4">
                    {awaitingOutcome && <Outcome key={awaitingOutcome.id} comm={awaitingOutcome} />}
                    {sent && <NextPatient patientId={patient.id} variant="button" />}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
