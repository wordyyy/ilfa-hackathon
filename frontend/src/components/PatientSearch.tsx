import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { date, fullName } from '../lib/format'
import { cardUrl } from '../lib/rowLink'
import { ErrorBox, Skeleton, inputClass } from './ui'

const PREVIEW_SIZE = 6

export default function PatientSearch() {
  const panel = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const typed = input.trim()
  const enabled = open && query.length >= 2 && query === typed
  const patients = useQuery({
    queryKey: ['patient-quick-search', query],
    queryFn: () => api.patients({ q: query, limit: PREVIEW_SIZE }),
    enabled,
  })
  const resultsUrl = '/patients?' + new URLSearchParams({ q: typed })

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(typed), 220)
    return () => window.clearTimeout(timer)
  }, [typed])

  const show = () => {
    if (!panel.current || panel.current.open || document.querySelector('dialog[open]')) return
    panel.current.showModal()
    setOpen(true)
    field.current?.focus()
    field.current?.select()
  }

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.isComposing || (event.code !== 'KeyK' && event.key.toLowerCase() !== 'k')) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      show()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  const close = () => panel.current?.close()

  return (
    <>
      <div className="crm-find-wrap">
        <button ref={trigger} type="button" className="crm-find" onClick={show} aria-label="Найти пациента"
          aria-haspopup="dialog" aria-controls="patient-quick-search" aria-expanded={open} aria-keyshortcuts="Control+K Meta+K">
          <Search aria-hidden="true" /><span>Найти пациента</span>
        </button>
        <kbd aria-hidden="true">Ctrl / ⌘ K</kbd>
      </div>
      <dialog ref={panel} id="patient-quick-search" className="crm-search-dialog" aria-labelledby="quick-search-title"
        onClose={() => {
          setOpen(false)
          if (document.activeElement === document.body) trigger.current?.focus()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          close()
        }}
        onClick={(event) => {
          if (event.target !== panel.current) return
          const box = event.currentTarget.getBoundingClientRect()
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
        }}>
        <form className="crm-search-form" role="search" aria-label="Поиск по пациентам"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.length < 2) return
            close()
            navigate(resultsUrl)
          }}>
          <div className="crm-search-heading">
            <h2 className="ui-section-title" id="quick-search-title">Найти пациента</h2>
            <button type="button" className="crm-icon-button" onClick={close} aria-label="Закрыть поиск"><X aria-hidden="true" /></button>
          </div>
          <input ref={field} type="search" className={inputClass} value={input} onChange={(event) => setInput(event.target.value)}
            aria-label="Имя или телефон пациента" placeholder="Имя или телефон пациента" autoComplete="off" maxLength={150}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown') return
              const first = panel.current?.querySelector<HTMLAnchorElement>('.crm-search-results a')
              if (!first) return
              event.preventDefault()
              first.focus()
            }} />
        </form>
        <div className="crm-search-results" aria-busy={typed.length >= 2 && (!enabled || patients.isPending)}>
          {typed.length < 2 && <p className="ui-section-hint" role="status">Введите хотя бы два символа.</p>}
          {typed.length >= 2 && (!enabled || patients.isPending) && <Skeleton className="h-12" />}
          {enabled && patients.error && <ErrorBox error={patients.error} retry={() => void patients.refetch()} />}
          {enabled && patients.data && (
            <>
              <p role="status" className={patients.data.total ? 'sr-only' : 'ui-section-hint'}>
                {patients.data.total ? `Найдено: ${patients.data.total}` : 'Пациенты не найдены.'}
              </p>
              <ul>
                {patients.data.items.map((patient) => (
                  <li key={patient.id}>
                    <Link to={cardUrl(patient.id, resultsUrl)} onClick={close}>
                      <span>{fullName(patient)}<small className="mt-1 block">Визит {date(patient.last_visit)}</small></span>
                      <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        {enabled && !!patients.data?.total && <Link to={resultsUrl} onClick={close} className="crm-search-more">Все результаты <ArrowRight className="size-4" aria-hidden="true" /></Link>}
      </dialog>
    </>
  )
}
