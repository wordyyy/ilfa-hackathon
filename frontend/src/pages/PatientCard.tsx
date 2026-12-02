import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Phone, Stethoscope } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { CommunicationHistory } from '../components/patient/CommunicationHistory'
import { ContactCard } from '../components/patient/ContactCard'
import { NextPatient } from '../components/patient/NextPatient'
import { OutreachPanel } from '../components/patient/OutreachPanel'
import { TaskCard } from '../components/patient/TaskCard'
import { Avatar, Badge, Card, CardHeader, ErrorBox, RecencyBadge, Skeleton } from '../components/ui'
import { api, type Visit } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'
import { backLink } from '../lib/rowLink'

export default function PatientCard() {
  const { id = '' } = useParams()
  const [search] = useSearchParams()
  const back = backLink(search.get('from'))
  const { data: p, error, isLoading } = useQuery({ queryKey: ['patient', id], queryFn: () => api.patient(id) })

  if (error) return <ErrorBox error={error} />
  if (isLoading || !p) return <Skeleton className="h-96" />

  return (
    <>
      <div className="mb-5 flex items-center justify-between gap-4">
        <Link to={back.to} className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-900">
          <ArrowLeft className="size-4" /> {back.label}
        </Link>
        <NextPatient patientId={p.id} />
      </div>

      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar p={p} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{fullName(p)}</h1>
              {p.days_since_last !== null && <RecencyBadge days={p.days_since_last} />}
              {p.sex && <Badge>{p.sex === 'F' ? 'Жен' : 'Муж'}</Badge>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-500">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="size-3.5" /> {p.phone ?? 'телефон не указан'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Stethoscope className="size-3.5" /> {p.doctors.join(', ') || 'нет данных о врачах'}
              </span>
            </div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-y-3 divide-x divide-stone-100 rounded-xl md:grid-cols-4 bg-stone-50/70 py-4">
          <Metric label="LTV" value={money(p.ltv)} />
          <Metric label="Визитов" value={number(p.visits_count)} />
          <Metric label="Первый визит" value={date(p.first_visit)} />
          <Metric label="Последний визит" value={date(p.last_visit)} hint={ago(p.days_since_last)} />
        </dl>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="История лечения"
            hint={`${p.visits_count} ${plural(p.visits_count, 'визит', 'визита', 'визитов')}, новые сверху`}
          />
          <ol className="relative px-6 pb-6">
            {p.visits.map((v) => <VisitEntry key={v.id} v={v} />)}
          </ol>
        </Card>

        {/* на телефоне рекомендация и отметка — сразу под шапкой, история лечения — ниже */}
        <div className="order-first space-y-4 lg:order-none">
          <OutreachPanel key={p.id} patient={p} />
          <ContactCard key={`${p.id}-${p.phone}-${p.marketing_consent}`} patient={p} />
          <TaskCard patientId={p.id} />
          <CommunicationHistory patientId={p.id} />
        </div>
      </div>
    </>
  )
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="px-5">
      <dt className="text-xs font-medium text-stone-500">{label}</dt>
      <dd className="tabular mt-1 text-lg font-semibold text-stone-900">{value}</dd>
      {hint && <dd className="text-xs text-stone-500">{hint}</dd>}
    </div>
  )
}

function VisitEntry({ v }: { v: Visit }) {
  return (
    <li id={`visit-${v.id}`} tabIndex={-1} className="relative scroll-mt-20 border-l border-stone-200 pb-6 pl-6 last:pb-0 focus-visible:outline-2 focus-visible:outline-brand-500">
      <span className={`absolute top-1 -left-[5px] size-[9px] rounded-full ring-4 ring-white ${v.items.length ? 'bg-brand-500' : 'bg-stone-300'}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-stone-900">
          {date(v.date)} <span className="font-normal text-stone-400">· визит № {v.number}</span>
        </div>
        {v.total > 0 && <div className="tabular text-sm font-semibold text-stone-900">{money(v.total)}</div>}
      </div>
      {v.comment && (
        <p className="mt-1.5 rounded-lg bg-amber-50/70 px-3 py-2 text-[13px] whitespace-pre-line text-amber-900">{v.comment}</p>
      )}
      {v.items.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {v.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-4 text-[13px]">
              <span className="text-stone-700">
                {i.service}
                {i.qty > 1 && <span className="text-stone-400"> × {i.qty}</span>}
                {i.doctor && <span className="block text-xs text-stone-400">{i.doctor}</span>}
              </span>
              <span className="tabular shrink-0 text-stone-500">
                {i.amount < i.price * i.qty && <s className="mr-1.5 text-stone-300">{money(i.price * i.qty)}</s>}
                {money(i.amount)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[13px] text-stone-400">Без оплачиваемых услуг</p>
      )}
    </li>
  )
}
