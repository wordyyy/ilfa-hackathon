import clsx from 'clsx'
import { Check, ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { initials } from '../lib/format'
import { OUTCOMES, type Outcome } from '../lib/api'
import { REASON_TYPES, reasonType } from '../lib/reasons'
import { buttonClass, contactState, type ButtonSize, type ButtonVariant } from '../lib/ui'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('ui-panel', className)}>
      {children}
    </div>
  )
}

export function CardHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-5 pb-3 sm:px-6">
      <div>
        <h2 className="ui-section-title">{title}</h2>
        {hint && <p className="ui-section-hint">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function PanelSection({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('border-t border-context-line px-5 py-4 first:border-t-0', className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-stone-900">{title}</h2>
          {hint && <p className="mt-0.5 text-[12.5px] text-stone-600">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-page-header">
      <div className="min-w-0">
        <h1 className="ui-page-title">{title}</h1>
        {subtitle && <p className="ui-page-subtitle">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Stat({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="min-w-0 border-t border-stone-300 px-2 py-4 sm:px-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium text-stone-500">{label}</span>
        {icon && <span className="grid size-8 shrink-0 place-items-center text-brand-600">{icon}</span>}
      </div>
      <div className="tabular mt-3 text-xl leading-none font-semibold tracking-tight wrap-anywhere text-stone-900 sm:text-[26px]">{value}</div>
      {hint && <div className="mt-2 text-[13px] text-stone-500">{hint}</div>}
    </div>
  )
}

export function Avatar({ p, size = 'md' }: { p: { id: number; last_name: string; first_name: string }; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'ui-avatar inline-grid shrink-0 place-items-center font-semibold',
        size === 'lg' ? 'size-14 text-lg' : 'size-9 text-[13px]',
      )}
    >
      {initials(p)}
    </span>
  )
}

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'brand'
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={clsx("ui-badge inline-flex items-center gap-1 px-2 py-1 text-xs font-medium", `ui-badge--${tone}`)}>
      {children}
    </span>
  )
}

/** Давность последнего визита — цветом, чтобы менеджер сразу видел «остывающих». */
export function RecencyBadge({ days }: { days: number }) {
  if (days <= 60) return <Badge tone="green">активен</Badge>
  if (days <= 180) return <Badge tone="amber">остывает</Badge>
  return <Badge tone="red">потерян</Badge>
}

export function ContactBadge({ p }: { p: { phone: string | null; marketing_consent: boolean } }) {
  const s = contactState(p)
  return s.ok ? (
    <span className="inline-flex h-5 shrink-0 items-center gap-1 text-[12px] leading-none font-semibold whitespace-nowrap text-ok">
      <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" />{s.label}
    </span>
  ) : (
    <span className="hatch inline-flex h-5 shrink-0 items-center gap-1 px-1.5 text-[11.5px] leading-none font-medium whitespace-nowrap text-restricted ring-1 ring-stone-300 ring-inset">
      <Lock className="size-3" strokeWidth={2.25} aria-hidden="true" />{s.label}
    </span>
  )
}

/** Оттиск итога контакта — фирменный знак CRM: один и тот же в очереди, карточке и журнале.
    Сплошная рамка — итог записан, пунктир — отправка отмечена, итога ещё нет. */
export function Stamp({ children, pending = false, tone = 'brand', fresh = false, className }: {
  children: ReactNode; pending?: boolean; tone?: 'brand' | 'ok' | 'overdue' | 'ink'; fresh?: boolean; className?: string
}) {
  const color = { brand: 'text-brand-700', ok: 'text-ok', overdue: 'text-overdue', ink: 'text-stone-700' }[tone]
  return <span data-pending={pending || undefined} className={clsx('stamp', color, fresh && 'stamp-fresh', className)}>{children}</span>
}

/** Квадрат типа повода. Сверка истории — пустой квадрат с пунктиром: «не подтверждено», а не ещё один цвет. */
export function ReasonSquare({ segment, className }: { segment: string | null | undefined; className?: string }) {
  const type = reasonType(segment)
  const t = REASON_TYPES[type]
  return <span aria-hidden="true" className={clsx('inline-block size-2 shrink-0', type === 'review' ? 'border border-dashed border-current' : t.bg, className)} />
}

/** Тип повода: квадратный маркер и название типа текстом — цвет одинаков во всех экранах. На тёмной плашке — светлая подпись. */
export function ReasonMark({ segment, className, onDark = false }: { segment: string | null | undefined; className?: string; onDark?: boolean }) {
  const t = REASON_TYPES[reasonType(segment)]
  return (
    <span className={clsx('inline-flex items-center gap-1.5 text-[11.5px] leading-none font-semibold tracking-[0.02em]', onDark ? 'text-white/85' : t.text, className)}>
      <ReasonSquare segment={segment} className={clsx(onDark && 'ring-1 ring-white/70', onDark && reasonType(segment) === 'review' && 'text-white')} />{t.label}
    </span>
  )
}

const OUTCOME_TONE: Record<Outcome, 'brand' | 'ok' | 'overdue' | 'ink'> = { booked: 'ok', declined: 'ink', callback: 'brand', no_answer: 'brand' }

/** Оттиск по последнему контакту: итог — сплошной в цвете смысла (записался — зелёный), без итога — пунктир «отправлено». */
export function OutcomeStamp({ outcome, fresh, className }: { outcome: Outcome | null | undefined; fresh?: boolean; className?: string }) {
  return outcome
    ? <Stamp tone={OUTCOME_TONE[outcome]} fresh={fresh} className={className}>{OUTCOMES[outcome]}</Stamp>
    : <Stamp pending tone="ink" fresh={fresh} className={className}>Отправлено</Stamp>
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('ui-skeleton', className)} />
}

export function ErrorBox({ error, retry, onRetry }: { error: unknown; retry?: () => void; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : ''
  return (
    <Card className="ui-error p-5 text-sm">
      <div role="alert">
        <p className="font-semibold">Не удалось загрузить данные</p>
        <p className="mt-1">
          {message && message !== 'Failed to fetch' ? message : 'Проверьте подключение и повторите попытку.'}
        </p>
      </div>
      {(retry || onRetry) && <Button variant="secondary" className="mt-3" onClick={retry ?? onRetry}>Повторить</Button>}
    </Card>
  )
}

export function Button({ variant = 'primary', size = 'md', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      type="button"
      {...props}
      className={buttonClass(variant, size, className)}
    />
  )
}

export const inputClass = 'ui-input'

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  if (htmlFor) {
    return (
      <div>
        <label htmlFor={htmlFor} className="ui-label">{label}</label>
        {children}
      </div>
    )
  }
  return (
    <label className="block">
      <span className="ui-label">{label}</span>
      {children}
    </label>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label, className, equal = false }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string; className?: string
  equal?: boolean  // варианты одинаковой ширины (переключатель на всю ширину панели)
}) {
  return (
    <div role="group" aria-label={label}
      className={clsx('inline-grid grid-flow-col border border-stone-300 bg-white', equal ? 'auto-cols-fr' : 'auto-cols-max', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={clsx('press min-w-0 cursor-pointer truncate py-1.5 text-[13px] font-medium not-first:border-l not-first:border-stone-300', equal ? 'px-1' : 'px-3',
            value === o.value ? 'bg-graphite text-white' : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  if (pages <= 1) return null
  const btn = 'ui-button ui-button--secondary size-11 !p-0'
  return (
    <div className="flex items-center justify-between gap-2 border-t border-stone-200 px-4 py-2 text-sm text-stone-600">
      <span>Страница {page + 1} из {pages}</span>
      <div className="flex gap-1">
        <button className={btn} disabled={page === 0} onClick={() => onChange(page - 1)} aria-label="Предыдущая страница"><ChevronLeft className="size-4" /></button>
        <button className={btn} disabled={page + 1 >= pages} onClick={() => onChange(page + 1)} aria-label="Следующая страница"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  )
}
