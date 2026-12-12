import clsx from 'clsx'

/* Общие стили и правила интерфейса — отдельно от компонентов, чтобы горячая перезагрузка работала */

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'
export type ButtonSize = 'md' | 'sm'
export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className?: string) {
  return clsx('ui-button', `ui-button--${variant}`, size === 'sm' && 'ui-button--sm', className)
}

/** Можно ли написать пациенту прямо сейчас: телефон и согласие. */
export function contactState(p: { phone: string | null; marketing_consent: boolean }) {
  if (!p.phone) return { ok: false, label: 'нет телефона' }
  if (!p.marketing_consent) return { ok: false, label: 'нет согласия' }
  return { ok: true, label: 'можно писать' }
}

