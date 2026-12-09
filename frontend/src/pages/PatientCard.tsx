import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ArrowLeft, Stethoscope } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CommunicationHistory } from '../components/patient/CommunicationHistory'
import { ContactCard } from '../components/patient/ContactCard'
import { ContactSummary } from '../components/patient/ContactSummary'
import { NextPatient } from '../components/patient/NextPatient'
import { OutreachPanel } from '../components/patient/OutreachPanel'
import { TaskCard } from '../components/patient/TaskCard'
import { Badge, Card, CardHeader, ContactBadge, ErrorBox, ReasonSquare, RecencyBadge, Skeleton } from '../components/ui'
import { api, type Visit } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'
import { REASON_TYPES, reasonType } from '../lib/reasons'
import { backLink } from '../lib/rowLink'

export default function PatientCard() {
  const { id = '' } = useParams()
  const [search] = useSearchParams()
  const back = backLink(search.get('from'))
  const { data: p, error, isLoading, refetch } = useQuery({ queryKey: ['patient', id], queryFn: () => api.patient(id) })
  // тот же запрос, что у панели «Повод и сообщение» (общий кэш): какие визиты стали основанием повода
  const recs = useQuery({ queryKey: ['recommendations', Number(id)], queryFn: () => api.recommendations(Number(id)), enabled: /^\d+$/.test(id) })
  const basis = new Map<string, { code: string; title: string }[]>()
  for (const s of recs.data?.segments ?? []) {
    for (const e of s.evidence ?? []) {
      if (!e.visit_number) continue
      const list = basis.get(e.visit_number) ?? []
      if (!list.some((x) => x.code === s.code)) list.push({ code: s.code, title: s.title })
      basis.set(e.visit_number, list)
    }
  }
  useEffect(() => {  // очередь подсветит эту строку, когда менеджер вернётся к списку
    try { sessionStorage.setItem('last-patient', id) } catch { /* приватный режим — без подсветки */ }
  }, [id])

  if (error) return <ErrorBox error={error} onRetry={() => refetch()} />
  if (isLoading || !p) return <Skeleton className="h-96" />

  return (
    <>
      <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-3">
        <Link to={back.to} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-medium text-stone-600 hover:text-stone-900">
          <ArrowLeft className="size-4" /> {back.label}
        </Link>
        <NextPatient patientId={p.id} />
      </div>

      <Card>
        <div className="px-5 pt-4 pb-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-stone-900 sm:text-2xl">{fullName(p)}</h1>
            <div className="flex flex-wrap items-center gap-1.5">
              <ContactBadge p={p} />
              {p.days_since_last !== null && <RecencyBadge days={p.days_since_last} />}
              {p.sex && <Badge>{p.sex === 'F' ? 'жен.' : 'муж.'}</Badge>}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-stone-600">
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Stethoscope className="size-3.5 shrink-0 text-stone-500" aria-hidden="true" /> {p.doctors.join(', ') || 'нет данных о врачах'}
            </span>
          </div>
        </div>
        <dl className="grid grid-cols-2 border-t border-stone-200 md:grid-cols-4">
          <Metric label="Сумма визитов" value={money(p.ltv)} />
          <Metric label="Визитов" value={number(p.visits_count)} />
          <Metric label="Первый визит" value={date(p.first_visit)} />
          <Metric label="Последний визит" value={date(p.last_visit)} hint={ago(p.days_since_last)} />
        </dl>
      </Card>

      <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
        <Card>
          <CardHeader
            title="История лечения"
            hint={`${p.visits_count} ${plural(p.visits_count, 'визит', 'визита', 'визитов')}, новые сверху${basis.size ? ' · цветом отмечены визиты — основания повода' : ''}`}
          />
          <ol className="relative px-5 pb-5 sm:px-6">
            {p.visits.map((v) => <VisitEntry key={v.id} v={v} basis={basis.get(String(v.number))} />)}
          </ol>
        </Card>

        {/* контекстная панель: связь, повод, действие и задачи рядом; на большом экране остаётся на виду,
            пока менеджер листает историю. На телефоне — сразу под шапкой, история лечения ниже */}
        <aside data-context aria-label="Работа с пациентом"
          className="order-first border border-context-line bg-context lg:sticky lg:top-4 lg:order-none lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <ContactSummary key={`summary-${p.id}`} patient={p} />
          <OutreachPanel key={`outreach-${p.id}`} patient={p} />
          <TaskCard patientId={p.id} />
          <ContactCard key={`${p.id}-${p.phone}-${p.marketing_consent}`} patient={p} />
          <CommunicationHistory patientId={p.id} />
        </aside>
      </div>
    </>
  )
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border-stone-200 px-5 py-2.5 not-first:border-l max-md:nth-3:border-l-0 max-md:nth-[n+3]:border-t sm:px-6 sm:py-3">
      <dt className="text-[12px] font-medium tracking-[0.01em] text-stone-500">{label}</dt>
      <dd className="tabular mt-0.5 text-[15px] font-semibold text-stone-900">
        {value}{hint && <span className="block text-[12px] font-normal text-stone-500 sm:ml-1.5 sm:inline">{hint}</span>}
      </dd>
    </div>
  )
}

function VisitEntry({ v, basis }: { v: Visit; basis?: { code: string; title: string }[] }) {
  const main = basis?.[0]
  return (
    <li id={`visit-${v.id}`} tabIndex={-1} className="relative scroll-mt-20 border-l border-stone-200 pb-5 pl-5 last:pb-0 focus-visible:outline-2 focus-visible:outline-brand-500">
      <span aria-hidden="true" className={`absolute top-1.5 -left-[4px] size-[7px] ring-4 ring-white ${main ? REASON_TYPES[reasonType(main.code)].bg : v.items.length ? 'bg-stone-700' : 'bg-stone-300'}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-stone-900">
          <span className="tabular">{date(v.date)}</span> <span className="font-normal text-stone-500">· визит № {v.number}</span>
        </div>
        {v.total > 0 && <div className="tabular text-sm font-semibold text-stone-900">{money(v.total)}</div>}
      </div>
      {basis && (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {basis.map((b) => (
            <li key={b.code} className={`inline-flex items-center gap-1.5 text-[12px] font-semibold ${REASON_TYPES[reasonType(b.code)].text}`}>
              <ReasonSquare segment={b.code} /> основание повода «{b.title}»
            </li>
          ))}
        </ul>
      )}
      {v.comment && (
        <p className="mt-1.5 bg-[#f6f4ea] px-3 py-2 text-[13px] whitespace-pre-line text-stone-900 ring-1 ring-[#e3dfc9] ring-inset"><span className="sr-only">Комментарий врача: </span>{v.comment}</p>
      )}
      {v.items.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {v.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-4 text-[13px]">
              <span className="text-stone-700">
                {i.service}
                {i.qty > 1 && <span className="text-stone-500"> × {i.qty}</span>}
                {i.doctor && <span className="block text-[12px] text-stone-500">{i.doctor}</span>}
              </span>
              <span className="tabular shrink-0 text-stone-500">
                {i.amount < i.price * i.qty && <s className="mr-1.5 text-stone-500">{money(i.price * i.qty)}</s>}
                {money(i.amount)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[13px] text-stone-500">Без оплачиваемых услуг</p>
      )}
    </li>
  )
}
