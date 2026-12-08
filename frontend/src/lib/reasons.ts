/* Типы поводов для возврата: стоматологическая суть очереди. Один код повода — один тип и один цвет
   во всех экранах (очередь, карточка, «Сегодня», «Результаты», «Сегменты»). Цвет всегда вместе с подписью */

export type ReasonType = 'treatment' | 'control' | 'prevention' | 'retention' | 'review' | 'none'

export const REASON_TYPES: Record<ReasonType, { label: string; text: string; bg: string; border: string }> = {
  treatment: { label: 'Лечение', text: 'text-reason-treatment', bg: 'bg-reason-treatment', border: 'border-reason-treatment' },
  control: { label: 'Контроль после лечения', text: 'text-reason-control', bg: 'bg-reason-control', border: 'border-reason-control' },
  prevention: { label: 'Профилактика', text: 'text-reason-prevention', bg: 'bg-reason-prevention', border: 'border-reason-prevention' },
  retention: { label: 'Удержание', text: 'text-reason-retention', bg: 'bg-reason-retention', border: 'border-reason-retention' },
  review: { label: 'Сверка истории', text: 'text-reason-review', bg: 'bg-reason-review', border: 'border-reason-review' },
  none: { label: 'Без повода', text: 'text-stone-600', bg: 'bg-stone-400', border: 'border-stone-400' },
}

const BY_SEGMENT: Record<string, ReasonType> = {
  unfinished: 'treatment',
  implant_control: 'control', ortho_missed: 'control',
  kids_checkup: 'prevention', hygiene_due: 'prevention', hygiene_only: 'prevention',
  vip_cooling: 'retention', one_time: 'retention', lapsed: 'retention',
  needs_review: 'review',
}

export const reasonType = (segment: string | null | undefined): ReasonType => BY_SEGMENT[segment ?? ''] ?? 'none'

/** Срок по задаче или контролю — словами, а не только цветом: «просрочено на 3 дн.», «сегодня», «через 5 дн.» */
export function dueLabel(iso: string, today: string): { text: string; overdue: boolean; today: boolean } {
  const days = Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000)
  if (days < 0) return { text: `просрочено на ${-days} дн.`, overdue: true, today: false }
  if (days === 0) return { text: 'сегодня', overdue: false, today: true }
  return { text: days === 1 ? 'завтра' : `через ${days} дн.`, overdue: false, today: false }
}
