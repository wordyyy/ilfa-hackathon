import { createContext, useContext } from 'react'

export type ToastAction = { label: string; run: () => void }
export type ShowToast = (text: string, options?: { action?: ToastAction; tone?: 'success' | 'error' }) => void

export const ToastContext = createContext<ShowToast>(() => undefined)

/** Показать короткое подтверждение: `toast('Сохранено')` или с кнопкой «Отменить». */
export const useToast = () => useContext(ToastContext)
