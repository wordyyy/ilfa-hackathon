import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronRight, Download, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ReportBar, ReportHeader, ReportLoading } from '../components/report/Report'
import { behaviorColor, reportMoney, reportPercent } from '../components/report/reportFormat'
import { Button, ErrorBox, inputClass, PageHeader, Pager, ReasonSquare, Skeleton } from '../components/ui'
import { api, type SegmentKind, type SegmentSummary } from '../lib/api'
import { ago, date, fullName, number } from '../lib/format'
import { reasonType } from '../lib/reasons'
import { cardUrl, useRowLink } from '../lib/rowLink'
import { useListParams } from '../lib/useListParams'
import '../overview.css'

const PAGE = 25
const DEFAULTS = { kind: 'behavior', code: '', q: '', page: 1 }
const KINDS: { value: SegmentKind; label: string }[] = [
  { value: 'behavior', label: 'Поведение' },
  { value: 'reason', label: 'Повод для связи' },
  { value: 'link', label: 'Связки услуг' },
]

export default function Segments() {
  const [params, setParams] = useListParams(DEFAULTS)
  const kind: SegmentKind = params.kind === 'reason' || params.kind === 'link' ? params.kind : 'behavior'
  const catalog = useQuery({ queryKey: ['segment-catalog'], queryFn: api.segmentCatalog })
  const data = catalog.data
  const list = kind === 'behavior' ? data?.behavior : kind === 'reason' ? data?.reasons : data?.links
  const selected = list?.find((segment) => segment.code === params.code)
  const rail = useRef<HTMLElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const scrollNext = useRef(false)

  function scrollToMembers() {
    // When the catalog and register are stacked, bring the register into view on selection.
    if (rail.current && panel.current && panel.current.offsetTop > rail.current.offsetTop) {
      panel.current.scrollIntoView({ block: 'start' })
      panel.current.focus({ preventScroll: true })
    }
  }

  function choose(code: string) {
    if (code === params.code) {
      scrollToMembers()
      return
    }
    scrollNext.current = true
    setParams({ code, q: '' })
  }

  useEffect(() => {
    if (!scrollNext.current) return
    scrollNext.current = false
    scrollToMembers()
  }, [params.code])

  return (
    <div className="clinic-report">
      <PageHeader title="Сегменты пациентов" subtitle={data?.patients
        ? `По истории визитов на ${date(data.as_of)} · пациентов в расчёте ${number(data.patients)}`
        : 'Группы по истории визитов, поводам для связи и связкам услуг'} />

      {catalog.error ? <ErrorBox error={catalog.error} retry={() => void catalog.refetch()} />
        : !data || !list ? <ReportLoading label="Загрузка сегментов пациентов" />
          : data.patients === 0 ? (
            <section className="report-panel" aria-labelledby="segment-empty-title">
              <ReportHeader id="segment-empty-title" title="Пока нет пациентов в расчёте">Сегменты появятся после загрузки истории визитов.</ReportHeader>
            </section>
          ) : (
            <div className="segment-layout">
              <section className="report-panel segment-catalog" ref={rail} aria-labelledby="segment-catalog-title">
                <ReportHeader id="segment-catalog-title" title="Каталог сегментов" />
                <div className="segment-tabs" role="group" aria-label="Группировка сегментов">
                  {KINDS.map(({ value, label }) => (
                    <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
                      if (kind !== value) setParams({ kind: value, code: '', q: '' })
                    }}>{label}</button>
                  ))}
                </div>
                <p className="segment-catalog-hint">
                  {kind === 'behavior'
                    ? 'Сегменты по давности последнего визита и числу визитов. Каждый пациент входит в один сегмент.'
                    : kind === 'reason'
                      ? `У пациента может быть несколько поводов.${data.reason_as_of ? ` Расчёт на ${date(data.reason_as_of)}.` : ''}`
                      : 'В списках для напоминания — пациенты, которые не пришли на вторую услугу за 90 дней.'}
                </p>
                {selected && <a className="report-link segment-jump" href="#segment-members">К списку пациентов</a>}
                {list.length === 0 ? <p className="report-empty">В этой группе пока нет сегментов.</p> : <ul className="segment-index">
                  {list.map((segment) => {
                    const rate = kind === 'link' ? segment.rate ?? null : segment.share
                    const color = kind === 'behavior' ? behaviorColor(segment.code)
                      : kind === 'reason' ? `var(--color-reason-${reasonType(segment.code)}, var(--series-primary))` : 'var(--series-blue)'
                    return (
                    <li key={segment.code}>
                      <button type="button" aria-pressed={selected?.code === segment.code}
                        aria-controls="segment-members" onClick={() => choose(segment.code)}>
                        <span className="segment-index-label">
                          {kind === 'reason' && <ReasonSquare segment={segment.code} />}
                          {segment.title}
                        </span>
                        <span className="segment-index-count">{number(segment.patients)} <small>{kind === 'link' ? 'напомнить' : 'пац.'}</small></span>
                        <ChevronRight className="segment-index-arrow" size={16} aria-hidden="true" />
                        <span className="segment-index-share">{kind === 'link'
                          ? `${number(segment.happened ?? 0)} из ${number(segment.base ?? 0)} пришли · ${reportPercent(rate)}`
                          : `${reportPercent(rate)} базы`}
                        </span>
                        {rate !== null && <ReportBar value={rate} color={color} />}
                      </button>
                    </li>
                    )
                  })}
                </ul>}
              </section>

              <div id="segment-members" ref={panel} className="segment-register" tabIndex={-1}>
                {selected
                  ? <Members key={`${kind}:${selected.code}`} kind={kind} segment={selected} query={params.q} pageNumber={params.page} setParams={setParams} />
                  : (
                    <section className="report-panel segment-landing" aria-labelledby="segment-landing-title">
                      <ReportHeader id="segment-landing-title" title={params.code ? 'Сегмент не найден' : 'Пациенты сегмента'}>
                        {params.code ? 'Выберите группу из каталога.' : 'Выберите сегмент, чтобы увидеть его пациентов и доступность контакта.'}
                      </ReportHeader>
                    </section>
                  )}
              </div>
            </div>
          )}
    </div>
  )
}

function Members({ kind, segment, query, pageNumber, setParams }: {
  kind: SegmentKind; segment: SegmentSummary; query: string; pageNumber: number; setParams: (patch: Partial<typeof DEFAULTS>) => void
}) {
  const page = Math.max(0, Math.trunc(pageNumber) - 1)
  const [search, setSearch] = useState(query)
  const { row, from } = useRowLink()

  useEffect(() => {
    const term = search.trim()
    if (term === query) return
    const timeout = setTimeout(() => setParams({ q: term }), 250)
    return () => clearTimeout(timeout)
  }, [search, query, setParams])

  const list = useQuery({
    queryKey: ['segment-patients', kind, segment.code, query, page],
    queryFn: () => api.segmentPatients(kind, segment.code, { q: query, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })
  const data = list.data
  const pages = data ? Math.ceil(data.total / PAGE) : 0

  useEffect(() => {
    if (!list.isPlaceholderData && pages > 0 && page >= pages) setParams({ page: pages })
  }, [list.isPlaceholderData, pages, page, setParams])

  return (
    <section className="report-panel" aria-labelledby="segment-members-title">
      <ReportHeader id="segment-members-title" title={segment.title}>{segment.description}</ReportHeader>
      <dl className="report-metrics segment-metrics">
        <div><dt>{kind === 'link' ? 'Пациенты для напоминания' : 'Пациенты'}</dt><dd>{number(segment.patients)}</dd></div>
        <div><dt>Можно написать</dt><dd>{number(segment.reachable)}</dd><dd className="report-metric-note">Есть телефон и согласие</dd></div>
        {kind === 'behavior' && <div><dt>Доля выручки</dt><dd>{reportPercent(segment.revenue_share)}</dd></div>}
        {kind === 'link' && (
          <div>
            <dt>Пришли на вторую услугу</dt><dd>{reportPercent(segment.rate ?? null)}</dd>
            <dd className="report-metric-note">{number(segment.happened ?? 0)} из {number(segment.base ?? 0)} за 90 дней</dd>
          </div>
        )}
      </dl>

      {(segment.action || segment.offer) && (
        <dl className="segment-guidance">
          {segment.action && <div><dt>Что делать</dt><dd>{segment.action}</dd></div>}
          {segment.offer && <div><dt>Что предлагать</dt><dd>{segment.offer}</dd></div>}
        </dl>
      )}

      <div className="segment-toolbar">
        <label className="segment-search">
          <span className="sr-only">Поиск пациентов в сегменте</span>
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Имя, фамилия или телефон" className={inputClass} />
        </label>
        <div className="segment-actions">
          {kind === 'reason' && (
            <Link to={`/queue?seg=${segment.code}`} className="ui-button ui-button--secondary">
              В очередь возврата
            </Link>
          )}
          <a href={api.segmentExportUrl(kind, segment.code, { q: search.trim() })} download className="ui-button ui-button--secondary">
            <Download size={16} aria-hidden="true" /> Excel
          </a>
        </div>
      </div>

      {list.error ? (
        <div className="report-panel-footer"><ErrorBox error={list.error} retry={() => void list.refetch()} /></div>
      ) : !data ? (
        <div className="report-panel-footer" role="status" aria-label="Загрузка пациентов сегмента"><Skeleton className="h-36" /></div>
      ) : (
        <div className="segment-results" aria-busy={list.isFetching}>
          {data.items.length > 0 ? (
            <div className="report-table-scroll" role="region" aria-label="Пациенты выбранного сегмента" tabIndex={0}>
              <table className="report-table segment-people-table">
                <thead>
                  <tr>
                    <th scope="col">Пациент</th>
                    <th scope="col">Телефон</th>
                    <th scope="col" className="report-numeric">Визиты</th>
                    <th scope="col" className="report-numeric">LTV</th>
                    <th scope="col">Последний визит</th>
                    <th scope="col">{kind === 'reason' ? 'Сегмент' : 'Повод для связи'}</th>
                  </tr>
                </thead>
                <tbody>{data.items.map((patient) => (
                  <tr key={patient.id} {...row(patient.id)} className="segment-patient-row">
                    <th scope="row"><Link to={cardUrl(patient.id, from)} className="report-text-link">{fullName(patient)}</Link></th>
                    <td>{!patient.consent ? <span className="segment-contact-restricted">Нет согласия</span> : patient.phone ?? <span className="segment-contact-restricted">Нет телефона</span>}</td>
                    <td className="report-numeric">{number(patient.visits)}</td>
                    <td className="report-numeric">{reportMoney(patient.ltv)}</td>
                    <td>{date(patient.last_visit)}<span className="report-table-note">{ago(patient.days_since_last)}</span></td>
                    <td>{(kind === 'reason' ? patient.behavior : patient.reason) ?? 'Нет повода'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : data.total === 0 && (
            <div className="report-empty segment-empty">
              {query.trim() ? (
                <>
                  <p>По запросу «{query.trim()}» в этом сегменте никого не нашли.</p>
                  <Button variant="secondary" onClick={() => { setSearch(''); setParams({ q: '' }) }}>Сбросить поиск</Button>
                </>
              ) : <p>В этом сегменте сейчас нет пациентов.</p>}
            </div>
          )}
          <Pager page={page} pages={pages} onChange={(next) => setParams({ page: next + 1 })} />
        </div>
      )}
    </section>
  )
}
