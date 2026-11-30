import type { MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'


/** Откуда пришли в карточку: ссылка «назад» и «Следующий пациент» ведут обратно в тот же список с теми же фильтрами. */
export type FromState = { from?: string }

/**
 * Клик по строке таблицы ведёт в карточку и запоминает текущий список; Ctrl/⌘-клик и средняя кнопка
 * открывают новую вкладку, как у обычной ссылки. Клики по ссылкам и кнопкам внутри строки не перехватываются.
 */
export function useRowLink() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.pathname + location.search
  const state: FromState = { from }
  const inner = (e: MouseEvent) => (e.target as HTMLElement).closest('a, button, input, label') !== null
  return {
    state,
    row: (to: string) => ({
      onClick: (e: MouseEvent) => {
        if (inner(e)) return
        if (e.metaKey || e.ctrlKey) window.open(to, '_blank', 'noopener')
        else navigate(to, { state })
      },
      onAuxClick: (e: MouseEvent) => { if (e.button === 1 && !inner(e)) window.open(to, '_blank', 'noopener') },
    }),
  }
}

/** Состояние для обычной ссылки в карточку: запоминает текущий экран. */
export function useFromState(): FromState {
  const location = useLocation()
  return { from: location.pathname + location.search }
}

const BACK_LABELS: [string, string][] = [
  ['/queue', 'К очереди'], ['/tasks', 'К задачам'], ['/journal', 'К журналу'], ['/patients', 'Все пациенты'],
]

/** Куда и с какой подписью вести ссылку «назад» из карточки. */
export function backLink(from: string | undefined): { to: string; label: string } {
  if (from && from.startsWith('/') && !from.startsWith('//')) {
    const path = from.split('?')[0]
    const hit = BACK_LABELS.find(([prefix]) => path === prefix || path.startsWith(prefix + '/'))
    if (hit && !path.startsWith('/patients/')) return { to: from, label: hit[1] }
    if (path === '/') return { to: from, label: 'На главную' }
  }
  return { to: '/patients', label: 'Все пациенты' }
}
