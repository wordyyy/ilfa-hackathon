import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, CircleCheck, Copy, ExternalLink, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, CHANNEL_TITLES, CONTACT_KEYS, type Channel, type Communication, type PatientCard, type Recommendations, type VisitEvidence } from '../../lib/api'
import { useUser } from '../../lib/auth'
import { date, dateTime } from '../../lib/format'
import { copyNow, copyText, MAX_WEB, phoneLink } from '../../lib/messengers'
import { useToast } from '../../lib/toast'
import { Button, ReasonMark, Skeleton } from '../ui'
import { ContactCard } from './ContactCard'
import { ContactSummary } from './ContactSummary'
import { NextPatient } from './NextPatient'
import { Outcome } from './Outcome'

const visitKey = (visit: VisitEvidence) => `${visit.visit_date ?? ''}/${visit.visit_number ?? ''}`
const evidenceKey = (visit: VisitEvidence) => JSON.stringify([visitKey(visit), visit.service, visit.doctor, visit.due_date])
const CHANNELS: Channel[] = ['manual', 'whatsapp', 'telegram_link', 'max_link']

function EvidenceVisits({ evidence, visitIds }: { evidence?: VisitEvidence[]; visitIds: ReadonlyMap<string, number> }) {
  if (!evidence?.length) return null
  const visits = new Map(evidence
    .filter((visit) => visit.visit_number || visit.visit_date || visit.service || visit.doctor || visit.due_date)
    .map((visit) => [evidenceKey(visit), visit]))
  if (!visits.size) return null
  return (
    <details className="recall-evidence">
      <summary>Связанные визиты <ChevronDown size={15} aria-hidden="true" /></summary>
      <ul>
        {Array.from(visits, ([key, visit]) => {
          const label = visit.visit_number ? `Визит № ${visit.visit_number}` : 'Визит'
          const sourceId = visit.visit_number ? visitIds.get(visit.visit_number) : undefined
          return (
            <li key={key}>
              {sourceId === undefined ? label : (
                <a href={`#visit-${sourceId}`} onClick={() => {
                  const history = document.getElementById('patient-visits')
                  if (history instanceof HTMLDetailsElement) history.open = true
                }}>{label}</a>
              )}
              {visit.visit_date && <> · <time dateTime={visit.visit_date}>{date(visit.visit_date)}</time></>}
              {visit.service && <span>{visit.service}</span>}
              {visit.doctor && <span>Исполнитель: {visit.doctor}</span>}
              {visit.due_date && <span>Срок: <time dateTime={visit.due_date}>{date(visit.due_date)}</time></span>}
            </li>
          )
        })}
      </ul>
    </details>
  )
}

type Reason = Recommendations['segments'][number]
function ReasonNote({ reason, visitIds }: { reason: Reason; visitIds: ReadonlyMap<string, number> }) {
  return (
    <div className="recall-reason-note">
      <ReasonMark segment={reason.code} />
      <h3>{reason.title}</h3>
      <p>{reason.reason}</p>
      {reason.sources?.includes('kev-4b') && (
        <p className="recall-subtle">{reason.sources.includes('rules') ? 'Правила и Kev‑4B' : 'Kev‑4B'}</p>
      )}
      <EvidenceVisits evidence={reason.evidence} visitIds={visitIds} />
    </div>
  )
}

type SendDraft = {
  template_id: number | null
  segment: string | null
  channel: Channel
  text: string
  copy: 'manual' | 'copied' | 'failed' | 'none'
}

export function OutreachPanel({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const toast = useToast()
  const user = useUser()
  const communicationKey = ['communications', patient.id]
  const recommendationsKey = ['recommendations', patient.id]
  const recs = useQuery({ queryKey: recommendationsKey, queryFn: () => api.recommendations(patient.id) })
  const comms = useQuery({ queryKey: communicationKey, queryFn: () => api.patientCommunications(patient.id) })
  const [templateId, setTemplateId] = useState<number | 'own' | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [channel, setChannel] = useState<Channel>('manual')
  const sending = useRef(false)
  const undoing = useRef(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const needsReview = recs.data?.status === 'needs_review'
  const noTemplate = recs.data?.status === 'no_template'
  const ownMessage = noTemplate || (recs.data?.status === 'ready' && templateId === 'own')
  const recommendations = needsReview ? [] : recs.data?.recommendations ?? []
  const current = ownMessage ? undefined : recommendations.find((item) => item.template_id === templateId) ?? recommendations[0]
  const draftKey = current?.template_id ?? 'own'
  const text = drafts[draftKey] ?? current?.text ?? ''
  const segmentCode = current?.segment ?? (ownMessage ? recs.data?.primary_segment ?? null : null)
  const refresh = () => CONTACT_KEYS.forEach((key) => { void qc.invalidateQueries({ queryKey: [key] }) })
  const latest = comms.data?.find((item) => item.status === 'sent')

  const resolve = useMutation({
    mutationFn: async (key: string) => {
      await api.resolveReview(patient.id, key)
      return api.recommendations(patient.id)
    },
    onSuccess: async (next) => {
      await qc.cancelQueries({ queryKey: recommendationsKey })
      qc.setQueryData(recommendationsKey, next)
      refresh()
      toast(next.status === 'needs_review'
        ? 'Сверка снята. В истории есть ещё одна запись, которую нужно сверить'
        : next.status === 'no_outreach'
          ? 'Сверка снята. Других поводов для связи в истории нет — пациент вышел из очереди'
          : 'Сверка снята — пациент вернулся в очередь')
    },
    onError: (error) => {
      toast(error.message, { tone: 'error' })
      refresh()
      void qc.invalidateQueries({ queryKey: recommendationsKey })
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
    onSettled: () => { undoing.current = false },
    onSuccess: async (_result, id) => {
      await qc.cancelQueries({ queryKey: communicationKey })
      qc.setQueryData<Communication[]>(communicationKey, (previous) => previous?.filter((item) => item.id !== id))
      if (send.data?.kind === 'communication' && send.data.communication.id === id) send.reset()
      refresh()
      toast('Отметка отменена')
    },
    onError: (error) => toast(error.message, { tone: 'error' }),
  })
  const send = useMutation({
    mutationFn: async ({ copy, ...draft }: SendDraft) => {
      if (copy === 'manual' && !await copyText(draft.text)) return { kind: 'clipboard' } as const
      const communication = await api.sendCommunication(patient.id, draft)
      return { kind: 'communication', communication, copied: copy === 'manual' || copy === 'copied' } as const
    },
    onSettled: () => { sending.current = false },
    onSuccess: async (result) => {
      if (result.kind === 'clipboard') {
        editor.current?.select()
        return
      }
      const { communication } = result
      if (communication.duplicate) {
        refresh()
        toast('Эта отправка уже отмечена')
        return
      }
      await qc.cancelQueries({ queryKey: communicationKey })
      qc.setQueryData<Communication[]>(communicationKey, (previous = []) => {
        const existing = previous.some((item) => item.id === communication.id)
        if (existing) return previous.map((item) => item.id === communication.id ? communication : item)
        return [communication, ...previous]
      })
      refresh()
      if (communication.status !== 'sent') return
      toast(result.copied ? 'Текст скопирован, отправка отмечена' : 'Отправка отмечена', {
        action: { label: 'Отменить', run: () => {
          if (undoing.current) return
          undoing.current = true
          undo.mutate(communication.id)
        } },
      })
    },
  })
  const blocker = !patient.marketing_consent
    ? 'Для отправки нужно согласие пациента.'
    : !patient.phone ? 'Для отправки нужен телефон пациента.' : null
  const sameDraft = send.variables?.template_id === (current?.template_id ?? null) && send.variables?.text === text.trim()
    && send.variables?.segment === segmentCode && send.variables?.channel === channel
  const result = sameDraft && send.data?.kind === 'communication' ? send.data.communication : undefined
  const sent = result?.status === 'sent'
  const copyFailed = sameDraft && send.data?.kind === 'clipboard'
  const messengerCopyFailed = sameDraft && send.variables?.copy === 'failed' && !send.isPending
  const sendAvailable = !!segmentCode && text.trim().length > 0 && text.trim().length <= 4000 && !blocker && !sent
  const error = result?.status === 'failed' ? result.error ?? 'Не удалось отправить сообщение.' : sameDraft ? send.error?.message : null
  const submit = (markOnly = false) => {
    if (!(current || ownMessage) || sending.current || !sendAvailable || !patient.phone) return
    sending.current = true
    const message = text.trim()
    let copy: SendDraft['copy'] = 'none'
    // Ссылки открываются внутри клика, а копирование для Telegram и MAX — до потери фокуса.
    if (channel === 'whatsapp') {
      window.open(phoneLink('whatsapp', patient.phone, message), '_blank', 'noopener')
    } else if (channel === 'telegram_link' || channel === 'max_link') {
      copy = copyNow(message) ? 'copied' : 'failed'
      window.open(channel === 'max_link' ? MAX_WEB : phoneLink('telegram', patient.phone), '_blank', 'noopener')
    } else if (!markOnly) {
      copy = 'manual'
    }
    send.mutate({ template_id: current?.template_id ?? null, segment: segmentCode, channel, text: message, copy })
  }
  const hint = channel === 'telegram_link'
    ? 'Откроется чат с пациентом в вашем Telegram. Вставьте скопированный текст и отправьте сообщение.'
    : channel === 'max_link'
      ? 'Откроется MAX. Найдите пациента по номеру, вставьте скопированный текст и отправьте сообщение.'
      : null

  const visitIds = new Map(patient.visits.map(({ number, id }) => [String(number), id]))
  const segments = recs.data?.segments ?? []
  const reason = segments.find((segment) => segment.code === segmentCode) ?? segments[0]
  const otherReasons = segments.filter((segment) => segment.code !== reason?.code)
  const segmentEvidence = segments.flatMap((segment) => segment.evidence ?? [])
  const reviewEvidence = recs.data?.review_evidence?.filter((visit) => !segmentEvidence.some((entry) =>
    visitKey(entry) === visitKey(visit)
    && (!visit.service || entry.service === visit.service)
    && (!visit.doctor || entry.doctor === visit.doctor)
    && (!visit.due_date || entry.due_date === visit.due_date)))

  return (
    <section className="recall-workbench" aria-label="Работа с пациентом">
      <aside className="recall-context" aria-label="Контекст контакта">
        <section className="recall-context-reason" aria-labelledby="recall-reason-heading">
          <h2 id="recall-reason-heading">Повод для связи</h2>
          {recs.isLoading && <Skeleton className="h-16" />}
          {recs.isError && !recs.data && <p role="alert" className="recall-error">
            Не удалось загрузить рекомендации. <button className="recall-text-button" onClick={() => void recs.refetch()}>Повторить</button>
          </p>}
          {needsReview && (
            <div className="recall-review">
              <div role="status">
                <strong><TriangleAlert size={16} aria-hidden="true" /> Требуется сверка</strong>
                <p>{recs.data?.review_reason || 'Проверьте историю визитов перед обращением к пациенту.'}</p>
              </div>
              <EvidenceVisits evidence={reviewEvidence} visitIds={visitIds} />
              <p className="mt-2">Проверьте эти визиты в программе клиники. Если они относятся к этому пациенту, отметьте «Сверено».</p>
              {recs.data?.review_key && (
                <Button type="button" className="mt-2" variant="secondary" size="sm" onClick={confirmResolve} disabled={resolve.isPending}>
                  <CircleCheck size={16} aria-hidden="true" /> {resolve.isPending ? 'Снимаем сверку…' : 'Сверено'}
                </Button>
              )}
            </div>
          )}
          {!needsReview && recs.data?.last_resolution && (
            <p className="recall-subtle mb-2">
              Сверка снята <time dateTime={recs.data.last_resolution.created_at}>{dateTime(recs.data.last_resolution.created_at)}</time>
              {recs.data.last_resolution.user_name && ` · ${recs.data.last_resolution.user_name}`}
              {' · «'}{recs.data.last_resolution.reason}»
            </p>
          )}
          {recs.data && !needsReview && !reason && <p className="recall-subtle">Сейчас нет повода для связи.</p>}
          {reason && <ReasonNote reason={reason} visitIds={visitIds} />}
          {otherReasons.length > 0 && (
            <details className="recall-evidence recall-other-notes">
              <summary>Другие поводы · {otherReasons.length} <ChevronDown size={15} aria-hidden="true" /></summary>
              <div>{otherReasons.map((other) => <ReasonNote key={other.code} reason={other} visitIds={visitIds} />)}</div>
            </details>
          )}
        </section>
        <ContactSummary patientId={patient.id} />
        <ContactCard patient={patient} />
      </aside>

      <div className="recall-workbench-main">
        <section className="recall-composer" aria-labelledby="recall-composer-heading" aria-busy={send.isPending}>
          <div className="recall-composer-heading">
            <h2 id="recall-composer-heading">Сообщение</h2>
          </div>
          {recs.isLoading && <Skeleton className="h-44" />}
          {recs.isError && !recs.data && <p className="recall-subtle">Сообщение доступно после загрузки рекомендации.</p>}
          {needsReview && <p className="recall-subtle">Подготовка сообщения и отметка отправки доступны после сверки визитов.</p>}
          {recs.data && !needsReview && !current && !ownMessage && <p className="recall-subtle">По доступной истории нет повода для контакта.</p>}
          {noTemplate && (
            <p className="recall-subtle">
              Для этого повода напишите своё сообщение.
              {user.role === 'admin' && <> <Link className="recall-inline-link" to="/templates" target="_blank" rel="noopener">Добавить шаблон</Link>.</>}
            </p>
          )}
          {(current || ownMessage) && (
            <>
              <div className="recall-editor-options" data-channel-choice={(!noTemplate && recommendations.length > 0) || undefined}>
                {!noTemplate && recommendations.length > 0 && (
                  <label className="recall-field">
                    <span>{current && current === recommendations[0] ? 'Рекомендуемый шаблон' : 'Шаблон'}</span>
                    <select className="ui-input" value={current?.template_id ?? 'own'} disabled={send.isPending}
                      onChange={(event) => setTemplateId(event.target.value === 'own' ? 'own' : Number(event.target.value))}>
                      {recommendations.map((item) => <option key={item.template_id} value={item.template_id}>{item.title}</option>)}
                      {drafts.own !== undefined && <option value="own">Ваше сообщение</option>}
                    </select>
                  </label>
                )}
                <label className="recall-field">
                  <span>Канал отправки</span>
                  <select className="ui-input" value={channel} disabled={send.isPending} onChange={(event) => {
                    const selected = CHANNELS.find((item) => item === event.target.value)
                    if (selected) setChannel(selected)
                  }}>
                    {CHANNELS.map((item) => <option key={item} value={item}>{CHANNEL_TITLES[item]}</option>)}
                  </select>
                </label>
              </div>
              {current?.reason && <p className="recall-subtle">{current.reason}</p>}
              <label className="recall-field">
                <span>{current ? 'Текст сообщения' : 'Ваше сообщение'}</span>
                <textarea className="ui-input recall-message" ref={editor} value={text} rows={5} disabled={send.isPending}
                  placeholder={current ? undefined : `Здравствуйте, ${patient.first_name}! …`}
                  onChange={(event) => {
                    const value = event.target.value
                    if (!current) setTemplateId('own')
                    setDrafts((previous) => ({ ...previous, [draftKey]: value }))
                  }} />
              </label>
              {text.trim().length > 4000 && <p className="recall-error">Допустимо до 4000 символов.</p>}
              {blocker && <p className="recall-send-blocker" id="recall-send-blocker">
                <TriangleAlert size={16} aria-hidden="true" /><span>{blocker} <a href="#patient-contacts" className="recall-inline-link">К контактам</a></span>
              </p>}
              {!blocker && hint && <p className="recall-subtle">{hint}</p>}
              {copyFailed && <p role="alert" className="recall-error">Текст не скопировался. Скопируйте его из поля, затем отметьте отправку.</p>}
              {messengerCopyFailed && <p role="alert" className="recall-error">Скопируйте текст из поля и вставьте его в мессенджер.</p>}
              {error && <p role="alert" className="recall-error">Отметка не сохранилась. {error}</p>}
              <div className="recall-composer-actions">
                <Button type="button" disabled={!sendAvailable || send.isPending} onClick={() => submit()}
                  aria-describedby={blocker ? 'recall-send-blocker' : undefined}>
                  {send.isPending ? 'Записываем…' : sent ? <><Check size={17} aria-hidden="true" /> Отправка отмечена</>
                    : channel === 'manual' ? <><Copy size={17} aria-hidden="true" /> Скопировать и отметить отправку</>
                      : <><ExternalLink size={17} aria-hidden="true" /> Открыть {CHANNEL_TITLES[channel]} и отметить</>}
                </Button>
                {copyFailed && <Button type="button" variant="secondary" disabled={send.isPending || !sendAvailable} onClick={() => submit(true)}>
                  Отметить ручную отправку
                </Button>}
              </div>
            </>
          )}
        </section>
        <section className="recall-outcome" aria-labelledby="recall-outcome-heading">
          <div className="recall-outcome-heading">
            <h2 id="recall-outcome-heading">Итог контакта</h2>
            {sent && <NextPatient patientId={patient.id} variant="button" />}
          </div>
          {latest ? <Outcome key={latest.id} comm={latest} /> : !comms.isPending && !comms.isError && (
            <p className="recall-subtle">Итог можно записать после отметки об отправке.</p>
          )}
        </section>
      </div>
    </section>
  )
}
