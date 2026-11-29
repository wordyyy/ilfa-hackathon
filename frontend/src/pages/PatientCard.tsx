import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, MessageCircle, Phone, Sparkles, Stethoscope } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Avatar, Badge, Card, CardHeader, ErrorBox, RecencyBadge, Skeleton } from '../components/ui'
import { api, type Visit } from '../lib/api'
import { ago, date, fullName, money, number, plural } from '../lib/format'

export default function PatientCard() {
  const { id = '' } = useParams()
  const { data: p, error, isLoading } = useQuery({ queryKey: ['patient', id], queryFn: () => api.patient(id) })

  if (error) return <ErrorBox error={error} />
  if (isLoading || !p) return <Skeleton className="h-96" />

  return (
    <>
      <Link to="/patients" className="mb-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="size-4" /> Все пациенты
      </Link>

      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar p={p} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{fullName(p)}</h1>
              {p.days_since_last !== null && <RecencyBadge days={p.days_since_last} />}
              {p.sex && <Badge>{p.sex === 'F' ? 'Жен' : 'Муж'}</Badge>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="size-3.5" /> {p.phone ?? 'телефон не указан'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Stethoscope className="size-3.5" /> {p.doctors.join(', ') || 'нет данных о врачах'}
              </span>
            </div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-4 divide-x divide-slate-100 rounded-xl bg-slate-50/70 py-4">
          <Metric label="LTV" value={money(p.ltv)} />
          <Metric label="Визитов" value={number(p.visits_count)} />
          <Metric label="Первый визит" value={date(p.first_visit)} />
          <Metric label="Последний визит" value={date(p.last_visit)} hint={ago(p.days_since_last)} />
        </dl>
      </Card>

      <div className="mt-4 grid grid-cols-3 gap-4">
        <Card className="col-span-2">
          <CardHeader
            title="История лечения"
            hint={`${p.visits_count} ${plural(p.visits_count, 'визит', 'визита', 'визитов')}, новые сверху`}
          />
          <ol className="relative px-6 pb-6">
            {p.visits.map((v) => <VisitEntry key={v.id} v={v} />)}
          </ol>
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="bg-gradient-to-br from-brand-600 to-brand-700 px-5 py-4 text-white">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Sparkles className="size-4" /> Рекомендация
              </div>
              <p className="mt-1 text-[13px] text-brand-100">Повод для связи и шаблон сообщения</p>
            </div>
            <div className="p-5 text-sm text-slate-500">
              Здесь появится подобранный локальной моделью шаблон: повод, текст с подстановками и причина выбора.
              Менеджер сможет отредактировать текст и отметить отправку.
              <button
                disabled
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-2.5 text-sm font-medium text-slate-400"
              >
                <MessageCircle className="size-4" /> Подобрать сообщение
              </button>
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="px-5">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="tabular mt-1 text-lg font-semibold text-slate-900">{value}</dd>
      {hint && <dd className="text-xs text-slate-500">{hint}</dd>}
    </div>
  )
}

function VisitEntry({ v }: { v: Visit }) {
  return (
    <li className="relative border-l border-slate-200 pb-6 pl-6 last:pb-0">
      <span className={`absolute top-1 -left-[5px] size-[9px] rounded-full ring-4 ring-white ${v.items.length ? 'bg-brand-500' : 'bg-slate-300'}`} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-medium text-slate-900">
          {date(v.date)} <span className="font-normal text-slate-400">· визит № {v.number}</span>
        </div>
        {v.total > 0 && <div className="tabular text-sm font-semibold text-slate-900">{money(v.total)}</div>}
      </div>
      {v.comment && (
        <p className="mt-1.5 rounded-lg bg-amber-50/70 px-3 py-2 text-[13px] whitespace-pre-line text-amber-900">{v.comment}</p>
      )}
      {v.items.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {v.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-4 text-[13px]">
              <span className="text-slate-700">
                {i.service}
                {i.qty > 1 && <span className="text-slate-400"> × {i.qty}</span>}
                {i.doctor && <span className="block text-xs text-slate-400">{i.doctor}</span>}
              </span>
              <span className="tabular shrink-0 text-slate-500">
                {i.amount < i.price * i.qty && <s className="mr-1.5 text-slate-300">{money(i.price * i.qty)}</s>}
                {money(i.amount)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[13px] text-slate-400">Без оплачиваемых услуг</p>
      )}
    </li>
  )
}
