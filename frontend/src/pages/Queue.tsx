import { keepPreviousData, useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Baby, Download, PhoneOff } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Badge, Card, ErrorBox, PageHeader, Pager, Skeleton } from '../components/ui'
import { api } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'

const PAGE = 25

export default function Queue() {
  const navigate = useNavigate()
  const [segment, setSegment] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const segments = useQuery({ queryKey: ['segments'], queryFn: api.segments })
  const queue = useQuery({
    queryKey: ['queue', segment, page],
    queryFn: () => api.queue({ segment, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  })

  const pick = (code: string | null) => { setSegment(code); setPage(0) }
  const current = segments.data?.segments.find((s) => s.code === segment)
  const error = segments.error ?? queue.error

  return (
    <>
      <PageHeader
        title="Возврат пациентов"
        subtitle={segments.data
          ? `${number(segments.data.total)} ${plural(segments.data.total, 'пациент ждёт', 'пациента ждут', 'пациентов ждут')} контакта · самые важные сверху · данные на ${date(segments.data.as_of)}`
          : ' '}
        action={
          <a href={api.queueExportUrl(segment)} download
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
            <Download className="size-4" /> Скачать Excel
          </a>
        }
      />
      {error ? <ErrorBox error={error} /> : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <Chip active={segment === null} onClick={() => pick(null)} label="Все" count={segments.data?.total} />
            {segments.data?.segments.filter((s) => s.count > 0).map((s) => (
              <Chip key={s.code} active={segment === s.code} onClick={() => pick(s.code)} label={s.title} count={s.count} />
            ))}
          </div>
          {current && (
            <p className="mb-4 text-sm text-stone-500">
              {current.description}. Средний LTV в сегменте — {money(current.avg_ltv)}.
            </p>
          )}
          {!queue.data ? <Skeleton className="h-96" /> : (
            <Card className={clsx('overflow-x-auto transition-opacity', queue.isFetching && 'opacity-70')}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
                    <th className="px-5 py-3 font-medium">Пациент</th>
                    <th className="px-5 py-3 font-medium">Повод</th>
                    <th className="px-5 py-3 text-right font-medium">LTV</th>
                    <th className="px-5 py-3 font-medium">Был</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.data.items.map((q) => (
                    <tr key={q.patient_id} onClick={() => navigate(`/patients/${q.patient_id}`)}
                      className="cursor-pointer border-b border-stone-100 align-top last:border-0 hover:bg-brand-50/40">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar p={{ id: q.patient_id, last_name: q.last_name, first_name: q.first_name }} />
                          <div>
                            <div className="flex items-center gap-1.5 font-medium text-stone-900">
                              {fullName(q)}
                              {q.is_child && <Baby className="size-3.5 text-sky-500" aria-label="ребёнок" />}
                            </div>
                            <div className="text-xs text-stone-500">
                              {q.phone ?? <span className="inline-flex items-center gap-1 text-amber-700"><PhoneOff className="size-3" /> нет телефона</span>}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="max-w-md px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="brand">{q.segment_title}</Badge>
                          {q.other_segments.length > 0 && (
                            <span className="text-xs text-stone-400">
                              +{q.other_segments.length} {plural(q.other_segments.length, 'повод', 'повода', 'поводов')}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[13px] text-stone-500">{q.reason}</div>
                      </td>
                      <td className="tabular px-5 py-3.5 text-right font-medium text-stone-900">{money(q.ltv)}</td>
                      <td className="px-5 py-3.5 whitespace-nowrap text-stone-500">{ago(q.days_since_last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {queue.data.items.length === 0 && (
                <div className="px-6 py-12 text-center text-sm text-stone-500">Очередь пуста — всем, кому нужно, уже написали.</div>
              )}
              <Pager page={page} pages={Math.ceil(queue.data.total / PAGE)} onChange={setPage} />
            </Card>
          )}
        </>
      )}
    </>
  )
}

function Chip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button onClick={onClick}
      className={clsx('inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors',
        active ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300')}>
      {label}
      {count !== undefined && (
        <span className={clsx('tabular rounded-full px-1.5 text-xs', active ? 'bg-white/20' : 'bg-stone-100 text-stone-500')}>{count}</span>
      )}
    </button>
  )
}
