import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, ExternalLink } from 'lucide-react'
import { api, type Bot, type PatientCard } from '../../lib/api'
import { date } from '../../lib/format'
import { copyText, phoneLink } from '../../lib/messengers'
import { useToast } from '../../lib/toast'
import { Button } from '../ui'

const BOTS: { code: Bot; title: string }[] = [{ code: 'telegram', title: 'Telegram' }, { code: 'max', title: 'MAX' }]

/** Подключение ботов клиники: ссылка-приглашение, статус и отключение */
export function MessengerLinks({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const toast = useToast()
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const bots = BOTS.filter(({ code }) => meta.data?.channels[code])
  const invite = useMutation({ mutationFn: () => api.messengerInvite(patient.id) })
  const unlink = useMutation({
    mutationFn: (bot: Bot) => api.unlinkMessenger(patient.id, bot),
    onSuccess: (data) => {
      qc.setQueryData(['patient', String(patient.id)], data)
      toast('Мессенджер отключён')
    },
    onError: (e) => toast(e.message),
  })
  if (!bots.length) return null

  const links = invite.data
  const message = links && [
    `Здравствуйте, ${patient.first_name}! Клиника «Ильфа» может присылать напоминания о визитах в мессенджер.`,
    'Чтобы подключиться, откройте ссылку и нажмите «Старт»:',
    ...bots.flatMap(({ code, title }) => (links[code] && !patient.messengers[code] ? [`${title}: ${links[code]}`] : [])),
  ].join('\n')
  const copy = async () => {
    if (message) toast(await copyText(message) ? 'Приглашение скопировано' : 'Скопируйте приглашение вручную')
  }

  return (
    <div className="space-y-2 border-t border-stone-100 pt-3">
      <div className="text-sm font-medium text-stone-700">Мессенджеры</div>
      <ul className="space-y-1.5 text-[13px]">
        {bots.map(({ code, title }) => (
          <li key={code} className="flex items-center justify-between gap-2">
            <span className="text-stone-700">
              {title} ·{' '}
              {patient.messengers[code]
                ? <span className="text-emerald-700">бот подключён</span>
                : <span className="text-stone-500">не подключён</span>}
            </span>
            {patient.messengers[code] && (
              <button type="button" onClick={() => unlink.mutate(code)} disabled={unlink.isPending}
                className="text-xs font-medium text-stone-500 hover:text-rose-600">
                Отключить
              </button>
            )}
          </li>
        ))}
      </ul>
      {meta.data?.channels.invites && bots.some(({ code }) => !patient.messengers[code]) && (
        links ? (
          <div className="space-y-2">
            <textarea readOnly value={message} rows={5} aria-label="Текст приглашения"
              className="w-full resize-none rounded-xl border border-stone-200 bg-stone-50 p-2.5 text-xs leading-relaxed text-stone-700" />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={copy}><Copy className="size-4" /> Скопировать</Button>
              {patient.phone && message && (
                <a href={phoneLink('whatsapp', patient.phone, message)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
                  <ExternalLink className="size-4" /> Отправить в WhatsApp
                </a>
              )}
            </div>
            <p className="text-xs text-stone-500">
              Ссылка одноразовая, действует до {date(links.expires_at)}. Бот начнёт писать, когда пациент нажмёт «Старт».
            </p>
            {links.errors.map((e) => <p key={e} role="alert" className="text-xs text-amber-700">{e}</p>)}
          </div>
        ) : (
          <Button variant="secondary" className="w-full" disabled={invite.isPending} onClick={() => invite.mutate()}>
            {invite.isPending ? 'Готовим ссылку…' : 'Пригласить в мессенджер'}
          </Button>
        )
      )}
      {invite.error && <p role="alert" className="text-xs text-rose-600">{invite.error.message}</p>}
    </div>
  )
}
