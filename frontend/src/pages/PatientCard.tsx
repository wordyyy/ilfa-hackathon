import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown, Stethoscope } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { CommunicationHistory } from '../components/patient/CommunicationHistory'
import { NextPatient } from '../components/patient/NextPatient'
import { OutreachPanel } from '../components/patient/OutreachPanel'
import { TaskCard } from '../components/patient/TaskCard'
import { Badge, ErrorBox, ReasonSquare, RecencyBadge, Skeleton } from '../components/ui'
import { api, type PatientCard as PatientData, type Visit } from '../lib/api'
import { ago, date, fullName, money, number } from '../lib/format'
import { REASON_TYPES, reasonType } from '../lib/reasons'
import { backLink } from '../lib/rowLink'
import '../workflows.css'

export default function PatientCard() {
  const { id = '' } = useParams()
  const [search] = useSearchParams()
  const { hash } = useLocation()
  const back = backLink(search.get('from'))
  const patient = useQuery({ queryKey: ['patient', id], queryFn: () => api.patient(id) })
  const data = patient.data
  const patientId = data?.id
  const heading = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (patientId === undefined) return
    const target = hash ? document.getElementById(hash.slice(1)) : null
    if (target) {
      if (target instanceof HTMLDetailsElement) target.open = true
      const section = target.closest('details')
      if (section) section.open = true
      target.scrollIntoView({ block: 'start' })
      if (target.hasAttribute('tabindex')) target.focus({ preventScroll: true })
    } else if (!hash) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      heading.current?.focus({ preventScroll: true })
    }
  }, [patientId, hash])

  if (patient.error && !data) return <ErrorBox error={patient.error} retry={() => void patient.refetch()} />
  if (!data) return <Skeleton className="h-96" />

  return (
    <div className="recall-page recall-patient" key={data.id}>
      <nav className="recall-navigation" aria-label="Навигация по пациентам">
        <Link to={back.to} className="recall-nav-link">
          <ArrowLeft size={17} aria-hidden="true" /> {back.label}
        </Link>
        <NextPatient patientId={data.id} />
      </nav>

      <header className="recall-patient-heading">
        <div>
          <div className="recall-patient-name">
            <h1 className="ui-page-title" ref={heading} tabIndex={-1}>{fullName(data)}</h1>
            {data.days_since_last !== null && <RecencyBadge days={data.days_since_last} />}
            {data.sex && <Badge>{data.sex === 'F' ? 'жен.' : 'муж.'}</Badge>}
          </div>
          <p className="recall-patient-doctors">
            <Stethoscope size={16} aria-hidden="true" /> {data.doctors.join(', ') || 'Нет данных о врачах'}
          </p>
        </div>
        <dl className="recall-patient-facts">
          <div>
            <dt>Последний визит</dt>
            <dd>{data.last_visit ? <time dateTime={data.last_visit}>{date(data.last_visit)}</time> : '—'}
              {data.days_since_last !== null && <small className="recall-subtle"> · {ago(data.days_since_last)}</small>}
            </dd>
          </div>
          <div>
            <dt>Визитов</dt>
            <dd>{number(data.visits_count)}</dd>
          </div>
        </dl>
      </header>

      <OutreachPanel key={data.id} patient={data} />

      <div className="recall-patient-records">
        <VisitHistory patient={data} />
        <CommunicationHistory patientId={data.id} />
        <TaskCard patientId={data.id} />
      </div>
    </div>
  )
}

function VisitHistory({ patient }: { patient: PatientData }) {
  const { data: recommendations } = useQuery({
    queryKey: ['recommendations', patient.id], queryFn: () => api.recommendations(patient.id),
  })
  const basis = new Map<string, { code: string; title: string }[]>()
  for (const reason of recommendations?.segments ?? []) {
    for (const entry of reason.evidence ?? []) {
      if (!entry.visit_number) continue
      const current = basis.get(entry.visit_number) ?? []
      if (!current.some(({ code }) => code === reason.code)) current.push({ code: reason.code, title: reason.title })
      basis.set(entry.visit_number, current)
    }
  }
  return (
    <section className="recall-record" aria-labelledby="recall-visits-heading">
      <details className="recall-record-disclosure" id="patient-visits">
        <summary>
          <h2 id="recall-visits-heading">История лечения</h2>
          <span className="recall-record-count tabular">{number(patient.visits_count)}</span>
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <dl className="recall-record-facts">
          <div><dt>Первый визит</dt><dd>{date(patient.first_visit)}</dd></div>
          <div><dt>Сумма визитов</dt><dd>{money(patient.ltv)}</dd></div>
        </dl>
        {patient.visits.length > 0 ? (
          <ol className="recall-visit-list">
            {patient.visits.map((visit) => <VisitEntry key={visit.id} visit={visit} basis={basis.get(String(visit.number))} />)}
          </ol>
        ) : <p className="recall-subtle recall-record-message">Визитов в карточке пока нет.</p>}
      </details>
    </section>
  )
}

function VisitEntry({ visit, basis }: { visit: Visit; basis?: { code: string; title: string }[] }) {
  return (
    <li id={`visit-${visit.id}`} tabIndex={-1} className="recall-visit">
      <div className="recall-visit-title">
        <div>
          <time dateTime={visit.date}>{date(visit.date)}</time>{' '}
          <span className="recall-subtle">· визит № {visit.number}</span>
        </div>
        {visit.total > 0 && <strong>{money(visit.total)}</strong>}
      </div>
      {basis && (
        <ul className="recall-visit-basis">
          {basis.map(({ code, title }) => (
            <li key={code} className={REASON_TYPES[reasonType(code)].text}>
              <ReasonSquare segment={code} /> основание повода «{title}»
            </li>
          ))}
        </ul>
      )}
      {visit.comment && <p className="recall-visit-comment"><span className="sr-only">Комментарий врача: </span>{visit.comment}</p>}
      {visit.items.length > 0 ? (
        <ul className="recall-visit-items">
          {visit.items.map((item, index) => (
            <li key={index}>
              <div>
                {item.service}
                {item.qty > 1 && <span className="recall-subtle"> × {item.qty}</span>}
                {item.doctor && <small>{item.doctor}</small>}
              </div>
              <div className="tabular">
                {item.amount < item.price * item.qty && <s>{money(item.price * item.qty)}</s>}
                {money(item.amount)}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="recall-subtle">Без оплачиваемых услуг</p>}
    </li>
  )
}
