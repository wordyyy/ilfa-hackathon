import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Текущий экран — чтобы карточка знала, куда вести «назад» и по какому списку искать «Следующего пациента». */
export function useFrom(): string {
  const location = useLocation()
  return location.pathname + location.search
}

/**
 * Адрес карточки с пометкой, откуда пришли. Пометка живёт в адресе, а не в скрытом состоянии истории,
 * поэтому переживает обновление страницы и открытие в новой вкладке.
 */
export function cardUrl(id: number, from: string) {
  return `/patients/${id}?from=${encodeURIComponent(from)}`
}

/**
 * Клик по строке таблицы ведёт в карточку; Ctrl/⌘-клик и средняя кнопка открывают новую вкладку,
 * как у обычной ссылки. Клики по ссылкам и кнопкам внутри строки не перехватываются.
 */
export function useRowLink() {
  const navigate = useNavigate()
  const from = useFrom()
  const inner = (e: MouseEvent) => (e.target as HTMLElement).closest('a, button, input, label') !== null
  return {
    from,
    row: (id: number) => {
      const to = cardUrl(id, from)
      return {
        onClick: (e: MouseEvent) => {
          if (inner(e)) return
          if (e.metaKey || e.ctrlKey) window.open(to, '_blank', 'noopener')
          else navigate(to)
        },
        onAuxClick: (e: MouseEvent) => { if (e.button === 1 && !inner(e)) window.open(to, '_blank', 'noopener') },
      }
    },
  }
}

const BACK_LABELS: [string, string][] = [
  ['/queue', 'К очереди'], ['/today', 'К плану на сегодня'], ['/tasks', 'К задачам'], ['/journal', 'К журналу'],
  ['/segments', 'К сегментам'], ['/patients', 'Все пациенты'],
]

/** Куда и с какой подписью вести ссылку «назад» из карточки. Принимаются только внутренние адреса. */
export function backLink(from: string | null | undefined): { to: string; label: string } {
  if (from && from.startsWith('/') && !from.startsWith('//')) {
    const path = from.split('?')[0]
    if (path === '/') return { to: from, label: 'На главную' }
    const hit = BACK_LABELS.find(([prefix]) => path === prefix)
    if (hit) return { to: from, label: hit[1] }
  }
  return { to: '/patients', label: 'Все пациенты' }
}
