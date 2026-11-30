import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

type Value = string | number | boolean
type Values<T> = { [K in keyof T]: T[K] }

/**
 * Состояние списка (фильтры, поиск, страница) хранится в адресе: «Назад» из карточки, обновление страницы
 * и ссылка коллеге возвращают ровно тот же вид. Значения по умолчанию в адрес не пишутся,
 * смена любого фильтра сбрасывает страницу, история браузера не засоряется (replace).
 */
export function useListParams<T extends Record<string, Value>>(defaults: T): [Values<T>, (patch: Partial<T>) => void] {
  const [params, setParams] = useSearchParams()

  const values = useMemo(() => {
    const out = { ...defaults } as Record<string, Value>
    for (const [key, fallback] of Object.entries(defaults)) {
      const raw = params.get(key)
      if (raw === null) continue
      if (typeof fallback === 'number') {
        const n = Number(raw)
        if (Number.isFinite(n)) out[key] = n
      } else if (typeof fallback === 'boolean') out[key] = raw === '1' || raw === 'true'
      else out[key] = raw
    }
    return out as Values<T>
  }, [params, defaults])

  const update = useCallback((patch: Partial<T>) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      const resetsPage = Object.keys(patch).some((k) => k !== 'page')
      const merged: Record<string, Value | undefined> = { ...patch }
      if (resetsPage && 'page' in defaults && !('page' in patch)) merged.page = defaults.page
      for (const [key, value] of Object.entries(merged)) {
        if (value === undefined || value === defaults[key] || value === '') next.delete(key)
        else next.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
      }
      return next
    }, { replace: true })
  }, [setParams, defaults])

  return [values, update]
}
