import clsx from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { initials } from '../lib/format'

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={clsx('rounded-2xl border border-stone-200/80 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.04)]', className)}>
      {children}
    </div>
  )
}

export function CardHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
      <div>
        <h2 className="text-[15px] font-semibold text-stone-900">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-stone-500">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

export function Stat({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: ReactNode }) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium text-stone-500">{label}</span>
        {icon && <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600">{icon}</span>}
      </div>
      <div className="tabular mt-3 text-xl leading-none font-semibold tracking-tight whitespace-nowrap text-stone-900 sm:text-[26px]">{value}</div>
      {hint && <div className="mt-2 text-[13px] text-stone-500">{hint}</div>}
    </Card>
  )
}

const AVATAR_TONES = [
  'bg-brand-100 text-brand-800',
  'bg-sky-100 text-sky-800',
  'bg-violet-100 text-violet-800',
  'bg-lime-100 text-lime-800',
  'bg-rose-100 text-rose-800',
  'bg-emerald-100 text-emerald-800',
]

export function Avatar({ p, size = 'md' }: { p: { id: number; last_name: string; first_name: string }; size?: 'md' | 'lg' }) {
  return (
    <span
      className={clsx(
        'inline-grid shrink-0 place-items-center rounded-full font-semibold',
        AVATAR_TONES[p.id % AVATAR_TONES.length],
        size === 'lg' ? 'size-14 text-lg' : 'size-9 text-[13px]',
      )}
    >
      {initials(p)}
    </span>
  )
}

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'brand'
const BADGE: Record<Tone, string> = {
  neutral: 'bg-stone-100 text-stone-700',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/15',
  brand: 'bg-brand-50 text-brand-700 ring-brand-600/15',
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-transparent ring-inset', BADGE[tone])}>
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

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-lg bg-stone-100', className)} />
}

export function ErrorBox({ error }: { error: unknown }) {
  return (
    <Card className="border-rose-200 bg-rose-50/60 p-5 text-sm text-rose-800">
      Не удалось загрузить данные: {error instanceof Error ? error.message : String(error)}.
      <span className="block text-rose-700/80">Обновите страницу или обратитесь к администратору.</span>
    </Card>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'danger'
export function Button({ variant = 'primary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand-600 text-white shadow-sm hover:bg-brand-700',
        variant === 'secondary' && 'border border-stone-200 bg-white text-stone-700 hover:bg-stone-50',
        variant === 'danger' && 'text-rose-600 hover:bg-rose-50',
        className,
      )}
    />
  )
}

export const inputClass =
  'w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-stone-500">{label}</span>
      {children}
    </label>
  )
}

export function Pager({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  if (pages <= 1) return null
  const btn = 'grid size-8 place-items-center rounded-lg border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 disabled:opacity-40'
  return (
    <div className="flex items-center justify-between border-t border-stone-100 px-5 py-3 text-sm text-stone-500">
      <span>Страница {page + 1} из {pages}</span>
      <div className="flex gap-1">
        <button className={btn} disabled={page === 0} onClick={() => onChange(page - 1)} aria-label="Предыдущая страница"><ChevronLeft className="size-4" /></button>
        <button className={btn} disabled={page + 1 >= pages} onClick={() => onChange(page + 1)} aria-label="Следующая страница"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  )
}
