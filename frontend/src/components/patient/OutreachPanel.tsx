import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { CircleCheck, Copy, Send, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type Channel, type PatientCard } from '../../lib/api'
import { Button, Card, Skeleton } from '../ui'

export function OutreachPanel({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const recs = useQuery({ queryKey: ['recommendations', patient.id], queryFn: () => api.recommendations(patient.id) })
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const [active, setActive] = useState(0)
  const [text, setText] = useState('')
  const [channel, setChannel] = useState<Channel>('manual')
  const current = recs.data?.recommendations[active]

  useEffect(() => { setText(current?.text ?? '') }, [current?.template_id, current?.text])

  const send = useMutation({
    mutationFn: async () => {
      if (channel === 'manual') await navigator.clipboard?.writeText(text).catch(() => undefined)
      return api.sendCommunication(patient.id, {
        template_id: current?.template_id ?? null, segment: current?.segment ?? null, channel, text,
      })
    },
    onSuccess: () => {
      for (const key of [['communications', patient.id], ['queue'], ['segments'], ['journal']]) {
        qc.invalidateQueries({ queryKey: key })
      }
    },
  })

  const choose = (i: number) => { setActive(i); send.reset() }

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-brand-600 to-brand-700 px-5 py-4 text-white">
        <div className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4" /> Рекомендация</div>
        <p className="mt-1 text-[13px] text-brand-100">Повод для связи и подобранный шаблон</p>
      </div>
      <div className="space-y-4 p-5">
        {recs.isLoading && <Skeleton className="h-40" />}
        {recs.data && recs.data.segments.length === 0 && (
          <p className="text-sm text-slate-500">Поводов для связи нет: пациент был недавно или лечение идёт по плану.</p>
        )}
        {recs.data && recs.data.segments.length > 0 && (
          <>
            <ul className="space-y-1.5">
              {recs.data.segments.map((s, i) => (
                <li key={s.code} className={clsx('text-[13px]', i === 0 ? 'text-slate-800' : 'text-slate-500')}>
                  <span className="font-medium">{s.title}</span> — {s.reason}
                </li>
              ))}
            </ul>
            {recs.data.recommendations.length === 0 ? (
              <p className="rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
                Нет подходящего шаблона. <Link to="/templates" className="font-medium underline">Добавьте его</Link> для этого повода.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {recs.data.recommendations.map((r, i) => (
                    <button key={r.template_id} onClick={() => choose(i)}
                      className={clsx('rounded-lg px-2.5 py-1 text-xs font-medium transition-colors',
                        i === active ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-600/20' : 'text-slate-500 hover:bg-slate-50')}>
                      {r.title} · {Math.round(r.score * 100)}%
                    </button>
                  ))}
                </div>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8}
                  className="w-full resize-y rounded-xl border border-slate-200 p-3 text-[13px] leading-relaxed text-slate-800 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10" />
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-medium">
                  {(['manual', 'telegram'] as const).map((c) => (
                    <button key={c} onClick={() => { setChannel(c); send.reset() }}
                      disabled={c === 'telegram' && !meta.data?.telegram}
                      title={c === 'telegram' && !meta.data?.telegram ? 'Задайте TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID на бэкенде' : undefined}
                      className={clsx('rounded-lg py-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                        channel === c ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>
                      {c === 'manual' ? 'Вручную' : 'Telegram (демо)'}
                    </button>
                  ))}
                </div>
                {!patient.phone && channel === 'manual' && (
                  <p className="flex gap-2 text-xs text-amber-700"><TriangleAlert className="size-4 shrink-0" /> Телефон не указан — добавьте его в контактах ниже.</p>
                )}
                <Button className="w-full" disabled={!text.trim() || send.isPending} onClick={() => send.mutate()}>
                  {channel === 'manual' ? <><Copy className="size-4" /> Скопировать и отметить отправку</> : <><Send className="size-4" /> Отправить</>}
                </Button>
                {send.data?.status === 'sent' && (
                  <p className="flex items-center gap-2 text-[13px] text-emerald-700"><CircleCheck className="size-4" /> Записано в журнал</p>
                )}
                {(send.data?.status === 'failed' || send.error) && (
                  <p className="text-[13px] text-rose-700">{send.data?.error ?? send.error?.message}</p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
