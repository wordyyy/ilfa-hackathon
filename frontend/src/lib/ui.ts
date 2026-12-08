import clsx from 'clsx'

/* Общие стили и правила интерфейса — отдельно от компонентов, чтобы горячая перезагрузка работала */

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'
export type ButtonSize = 'md' | 'sm'
const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800',
  secondary: 'border border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50 active:bg-stone-100',
  quiet: 'text-stone-700 hover:bg-stone-100 active:bg-stone-200',
  danger: 'text-rose-700 hover:bg-rose-50 active:bg-rose-100',
}

/** Классы кнопки — и для <button>, и для ссылки, которая выглядит как кнопка. */
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return clsx(
    'press inline-flex cursor-pointer items-center justify-center gap-2 font-medium whitespace-nowrap select-none disabled:cursor-not-allowed disabled:opacity-50',
    size === 'md' ? 'h-9 px-3.5 text-[13.5px]' : 'h-8 px-2.5 text-[13px]',
    VARIANTS[variant],
    className,
  )
}

/** Можно ли написать пациенту прямо сейчас: телефон и согласие. */
export function contactState(p: { phone: string | null; marketing_consent: boolean }) {
  if (!p.phone) return { ok: false, label: 'нет телефона' }
  if (!p.marketing_consent) return { ok: false, label: 'нет согласия' }
  return { ok: true, label: 'можно писать' }
}

