import { CircleCheck, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type ShowToast, type ToastAction } from '../lib/toast'

type Toast = { id: number; text: string; action?: ToastAction }

/** Короткое подтверждение действия внизу экрана; с кнопкой «Отменить» держится дольше. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const close = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const show = useCallback<ShowToast>((text, options) => {
    const id = nextId.current++
    setToasts((all) => [...all.slice(-2), { id, text, action: options?.action }])
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
        {toasts.map((t) => <ToastItem key={t.id} toast={t} onClose={() => close(t.id)} />)}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  const long = !!toast.action
  useEffect(() => {  // таймер заводится один раз на уведомление и не сбрасывается от новых
    const timer = setTimeout(() => closeRef.current(), long ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [long])
  return (
    <div className="pointer-events-auto flex animate-layer-in items-center gap-3 border border-white/10 bg-graphite py-2 pr-2 pl-4 text-sm text-stone-100 shadow-layer">
      <CircleCheck className="size-4 shrink-0 text-brand-300" />
      <span className="flex-1 py-1">{toast.text}</span>
      {toast.action && (
        <button onClick={() => { toast.action!.run(); onClose() }}
          className="min-h-9 cursor-pointer px-2 font-semibold text-cream underline-offset-4 hover:bg-white/10 hover:underline">
          {toast.action.label}
        </button>
      )}
      <button onClick={onClose} aria-label="Закрыть" className="grid size-9 shrink-0 cursor-pointer place-items-center text-stone-500 hover:bg-white/10 hover:text-white"><X className="size-4" /></button>
    </div>
  )
}
