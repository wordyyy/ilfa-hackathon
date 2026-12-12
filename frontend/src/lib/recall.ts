import type { QueueSort } from './api'
import { cardUrl } from './rowLink'

export const QUEUE_ORDERS: { value: QueueSort; label: string }[] = [
  { value: 'priority', label: 'По приоритету' },
  { value: 'deadline', label: 'По сроку задачи' },
  { value: 'last_contact', label: 'Сначала недавний контакт' },
]

export function queueOrder(value: string | null): QueueSort {
  return value === 'deadline' || value === 'last_contact' ? value : 'priority'
}

export function queueCardUrl(id: number, from: string, sort: QueueSort, date?: string | null) {
  const url = cardUrl(id, from)
  return sort === 'priority' ? url : `${url}&position=${encodeURIComponent(date ?? '-')}`
}

export function contactRestriction(patient: { phone: string | null; marketing_consent: boolean }) {
  if (!patient.phone && !patient.marketing_consent) return 'Нет телефона и согласия'
  if (!patient.marketing_consent) return 'Нет согласия'
  if (!patient.phone) return 'Нет телефона'
  return null
}
