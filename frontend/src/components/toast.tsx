import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ToastContext, type ShowToast, type ToastAction } from '../lib/toast'

type Toast = { id: number; text: string; action?: ToastAction; tone?: 'success' | 'error' }

/** Короткое подтверждение действия внизу экрана; с кнопкой «Отменить» держится дольше. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const close = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), [])
  const show = useCallback<ShowToast>((text, options) => {
    const id = nextId.current++
    setToasts((all) => [...all.slice(-2), { id, text, action: options?.action, tone: options?.tone }])
  }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="crm-toast-stack pointer-events-none fixed z-50 flex flex-col gap-2">
        {toasts.map((t) => <ToastItem key={t.id} toast={t} onClose={() => close(t.id)} />)}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })
  const [hovering, setHovering] = useState(false)
  const [focused, setFocused] = useState(false)
  const [hidden, setHidden] = useState(() => document.hidden)
  const long = !!toast.action || toast.tone === 'error'
  const Icon = toast.tone === 'error' ? CircleAlert : CircleCheck

  useEffect(() => {
    const onVisibilityChange = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [])

  useEffect(() => {
    if (hovering || focused || hidden) return
    const timer = setTimeout(() => closeRef.current(), long ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [long, hovering, focused, hidden])

  return (
    <div data-tone={toast.tone} className="crm-toast pointer-events-auto flex items-center gap-2 py-2 pr-2 pl-4 text-sm"
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHovering(true) }}
      onPointerLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) }}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 wrap-anywhere">{toast.text}</span>
      {toast.action && (
        <button type="button" onClick={() => { toast.action!.run(); onClose() }} className="min-h-11 shrink-0 px-1 font-semibold text-cream hover:underline">
          {toast.action.label}
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="Закрыть уведомление" className="crm-icon-button text-cream">
        <X aria-hidden="true" />
      </button>
    </div>
  )
}
