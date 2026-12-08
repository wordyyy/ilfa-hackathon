import clsx from 'clsx'
import { ChevronLeft, ChevronRight, RotateCw } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { initials } from '../lib/format'
import { REASON_TYPES, reasonType } from '../lib/reasons'
import { buttonClass, contactState, type ButtonSize, type ButtonVariant } from '../lib/ui'

/* Единый словарь CRM: прямые углы (радиусы обнулены в токенах), тонкая граница вместо тени у поверхностей,
   тень — только у слоёв поверх страницы. Высота контролов — 36 px, компактных — 32 px. */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx('border border-stone-200 bg-white', className)}>{children}</div>
}

export function CardHeader({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-[15px] leading-snug font-semibold tracking-[-0.01em] text-stone-900">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-stone-500">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

/** Раздел контекстной панели карточки: без своей подложки, отделён линией — панель читается как одно целое. */
export function PanelSection({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('border-t border-[#d9cebf] px-5 py-4 first:border-t-0', className)}>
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
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em] text-balance text-stone-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-stone-600">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}

/** Показатель: подпись, значение, пояснение. Иконка — маленькая, у подписи, без плашки. */
export function Stat({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: ReactNode }) {
  return (
    <Card className="min-w-0 px-4 py-3.5 sm:px-5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium tracking-[0.01em] text-stone-500">
        {icon && <span className="shrink-0 text-brand-600 [&>svg]:size-3.5">{icon}</span>}
        <span className="min-w-0">{label}</span>
      </div>
      <div className="tabular mt-1.5 text-xl leading-tight font-semibold tracking-[-0.02em] whitespace-nowrap text-stone-900 sm:text-[22px]">{value}</div>
      {hint && <div className="mt-1 text-[12px] text-stone-500">{hint}</div>}
    </Card>
  )
}

export function Avatar({ p, size = 'md' }: { p: { id: number; last_name: string; first_name: string }; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'inline-grid shrink-0 place-items-center bg-brand-50 font-semibold text-brand-800 ring-1 ring-brand-200 ring-inset',
        size === 'lg' ? 'size-12 text-base' : 'size-8 text-[12px]',
      )}
    >
      {initials(p)}
    </span>
  )
}

type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'brand'
const BADGE: Record<Tone, string> = {
  neutral: 'bg-stone-50 text-stone-600 ring-stone-300/70',
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-700/20',
  amber: 'bg-amber-50 text-amber-900 ring-amber-700/25',
  red: 'bg-rose-50 text-rose-800 ring-rose-700/20',
  brand: 'bg-brand-50 text-brand-800 ring-brand-600/25',
}

/** Статус — всегда текстом; цвет только помогает быстрее считать. Одна строка, квадратные углы. */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex h-5 shrink-0 items-center gap-1 px-1.5 text-[11.5px] leading-none font-medium whitespace-nowrap ring-1 ring-inset', BADGE[tone])}>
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
  return <Badge tone={s.ok ? 'green' : 'neutral'}>{s.label}</Badge>
}

/** Тип повода: квадратный маркер и название типа текстом — цвет одинаков во всех экранах. */
export function ReasonMark({ segment, className }: { segment: string | null | undefined; className?: string }) {
  const t = REASON_TYPES[reasonType(segment)]
  return (
    <span className={clsx('inline-flex items-center gap-1.5 text-[11.5px] leading-none font-semibold tracking-[0.02em]', t.text, className)}>
      <span aria-hidden="true" className={clsx('size-2 shrink-0', t.bg)} />{t.label}
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse bg-stone-200/60', className)} />
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900">
      <div>
        Не удалось загрузить данные: {error instanceof Error ? error.message : String(error)}.
        <span className="block text-rose-800/80">Проверьте связь и повторите. Если не помогает — сообщите администратору.</span>
      </div>
      <Button variant="secondary" size="sm" onClick={onRetry ?? (() => window.location.reload())}>
        <RotateCw className="size-3.5" /> Повторить
      </Button>
    </div>
  )
}

export function Button({ variant = 'primary', size = 'md', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type="button" {...props} className={buttonClass(variant, size, className)} />
}

export const inputClass =
  'block w-full border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none transition-[border-color,box-shadow] duration-100 placeholder:text-stone-500 hover:border-stone-400 focus:border-brand-600 focus:ring-3 focus:ring-brand-500/15'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium tracking-[0.01em] text-stone-600">{label}</span>
      {children}
    </label>
  )
}

/** Переключатель из нескольких вариантов (вкладки «В работе / Выполненные», канал отправки). */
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
  const btn = 'press grid size-8 cursor-pointer place-items-center border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <div className="flex items-center justify-between border-t border-stone-200 px-5 py-2.5 text-[13px] text-stone-500">
      <span className="tabular">Страница {page + 1} из {pages}</span>
      <div className="flex gap-1">
        <button className={btn} disabled={page === 0} onClick={() => onChange(page - 1)} aria-label="Предыдущая страница"><ChevronLeft className="size-4" /></button>
        <button className={btn} disabled={page + 1 >= pages} onClick={() => onChange(page + 1)} aria-label="Следующая страница"><ChevronRight className="size-4" /></button>
      </div>
    </div>
  )
}
