import { useQuery } from '@tanstack/react-query'
import { Calculator, ChartColumnIncreasing, ChevronRight, FileText, HeartHandshake, History, LayoutDashboard, ListTodo, LogOut, Menu, PieChart, Stethoscope, Sun, TrendingUp, Upload, UserCog, Users, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { date } from '../lib/format'
import { Logo } from './Mark'
import { useUser } from '../lib/auth'
import { useToast } from '../lib/toast'
import PatientSearch from './PatientSearch'

const NAV = [
  {
    label: 'Приёмная',
    items: [
      { to: '/today', label: 'Сегодня', icon: Sun },
      { to: '/queue', label: 'Возврат пациентов', icon: HeartHandshake },
      { to: '/tasks', label: 'Задачи', icon: ListTodo },
      { to: '/patients', label: 'Пациенты', icon: Users },
      { to: '/journal', label: 'Журнал', icon: History },
      { to: '/templates', label: 'Шаблоны', icon: FileText },
    ],
  },
  {
    label: 'Результаты клиники',
    items: [
      { to: '/overview', label: 'Обзор', icon: LayoutDashboard },
      { to: '/results', label: 'Результаты', icon: TrendingUp },
      { to: '/analytics', label: 'Аналитика', icon: ChartColumnIncreasing },
      { to: '/segments', label: 'Сегменты', icon: PieChart },
      { to: '/economics', label: 'Экономика', icon: Calculator },
    ],
  },
  {
    label: 'Администрирование',
    adminOnly: true,
    items: [
      { to: '/doctors', label: 'Врачи', icon: Stethoscope },
      { to: '/import', label: 'Загрузка данных', icon: Upload },
      { to: '/staff', label: 'Сотрудники', icon: UserCog },
    ],
  },
]

const QUEUE_KEY = 'queue-search'
const QUICK = NAV[0].items.slice(0, 3)

/** Последний вид очереди (повод, поиск, страница): пункт меню возвращает к нему, а не к началу списка. */
function savedQueueSearch() {
  try { return sessionStorage.getItem(QUEUE_KEY) ?? '' } catch { return '' }
}

export function Wordmark({ description }: { description?: string }) {
  return (
    <div className="crm-brand">
      <Logo />
      <div>
        <strong>ИЛЬФА</strong>
        {description && <small>{description}</small>}
      </div>
    </div>
  )
}

export default function Layout() {
  const user = useUser()
  const toast = useToast()
  const signingOut = useRef(false)
  const [outPending, setOutPending] = useState(false)
  const location = useLocation()
  const panel = useRef<HTMLDialogElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const summary = useQuery({ queryKey: ['task-summary'], queryFn: api.taskSummary, refetchInterval: 60_000 })
  const coverage = useQuery({ queryKey: ['summary'], queryFn: api.summary, staleTime: Infinity })
  const dataDate = coverage.data?.visits ? date(coverage.data.as_of) : null
  const due = summary.data?.due ?? 0
  const inPatient = /^\/patients\/[^/]+$/.test(location.pathname)
  const from = inPatient ? new URLSearchParams(location.search).get('from')?.split('?')[0] : null
  const navPath = inPatient ? (from && NAV.some((group) => group.items.some((item) => item.to === from)) ? from : '/patients') : location.pathname
  const group = NAV.find((section) => section.items.some((item) => item.to === navPath))
  const sectionName = inPatient ? 'Карточка пациента' : group?.items.find((item) => item.to === navPath)?.label
  const destination = (to: string) => to === '/queue' ? to + savedQueueSearch() : to
  const closeMenu = useCallback(() => {
    panel.current?.close()
    setMenuOpen(false)
  }, [])

  useEffect(() => {
    if (location.pathname !== '/queue') return
    try { sessionStorage.setItem(QUEUE_KEY, location.search) } catch { /* приватный режим — просто не запоминаем */ }
  }, [location.pathname, location.search])

  useEffect(() => {
    panel.current?.close()
  }, [location.key])

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches && panel.current?.open) {
        closeMenu()
        document.querySelector<HTMLElement>('.crm-sidebar [aria-current="page"]')?.focus()
      }
    }
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [closeMenu])

  const openMenu = () => {
    if (!panel.current || panel.current.open) return
    panel.current.showModal()
    setMenuOpen(true)
  }

  const logout = async () => {
    if (signingOut.current) return
    signingOut.current = true
    setOutPending(true)
    try {
      await api.logout()
      try { sessionStorage.removeItem(QUEUE_KEY) } catch { /* хранилище недоступно */ }
      window.location.assign('/')
    } catch {
      signingOut.current = false
      setOutPending(false)
      if (panel.current?.open) closeMenu()
      toast('Не удалось выйти из CRM. Повторите попытку.', { tone: 'error' })
    }
  }

  const navigation = (
    <div className="crm-navigation">
      <Wordmark description="Сеть стоматологических клиник" />
      <nav aria-label="Разделы">
        {NAV.filter((group) => !group.adminOnly || user.role === 'admin').map((group) => (
          <div className="crm-nav-group" key={group.label}>
            <p className="crm-nav-label">{group.label}</p>
            {group.items.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={destination(to)}
                aria-current={navPath === to ? "page" : undefined}
                onClick={closeMenu}
                className="crm-nav-link"
              >
                <Icon aria-hidden="true" />
                {label}
                {to === '/tasks' && due > 0 && (
                  <span className="crm-nav-count tabular" aria-label={`Задач на сегодня и просроченных: ${due}`}>{due}</span>
                )}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      {dataDate && <p className="crm-nav-data-date lg:hidden">Визиты по {dataDate}</p>}
      <div className="crm-user">
        <div className="crm-user-detail">
          <div className="crm-user-name">{user.name}</div>
          {user.role_title !== user.name && <div className="crm-user-role">{user.role_title}</div>}
        </div>
        <button type="button" onClick={logout} title="Выйти" aria-label={outPending ? "Выходим…" : "Выйти"} aria-disabled={outPending} className="crm-icon-button">
          <LogOut aria-hidden="true" />
        </button>
      </div>
    </div>
  )

  return (
    <div className="crm-shell">
      <a className="crm-skip" href="#crm-main">К содержимому</a>
      <aside className="crm-sidebar">{navigation}</aside>
      <dialog id="mobile-menu" ref={panel} aria-label="Меню"
        className="crm-menu-dialog"
        onCancel={(event) => {
          event.preventDefault()
          closeMenu()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          const items = event.currentTarget.querySelectorAll<HTMLElement>('a[href], button')
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last?.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first?.focus()
          }
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return
          const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
          if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) closeMenu()
        }}
        onClose={() => {
          if (panel.current?.open) return
          setMenuOpen(false)
          if (document.activeElement === document.body && openButton.current?.getClientRects().length) openButton.current.focus()
        }}
      >
        <button type="button" onClick={closeMenu} aria-label="Закрыть меню" autoFocus className="crm-close crm-icon-button">
          <X aria-hidden="true" />
        </button>
        {navigation}
      </dialog>
      <div className="crm-area">
        <header className="crm-toolbar">
          <div className="crm-command">
            <Wordmark />
            <p className="crm-where">
              <span>Сеть клиник «Ильфа»</span>
              {sectionName && <><ChevronRight className="size-3.5" aria-hidden="true" /><strong>{sectionName}</strong></>}
            </p>
            {dataDate && <p className="crm-data-date">Визиты по {dataDate}</p>}
            <PatientSearch />
            <button type="button" ref={openButton} onClick={openMenu} aria-expanded={menuOpen} aria-controls="mobile-menu" className="crm-menu-button">
              <Menu aria-hidden="true" /> Меню
            </button>
          </div>
          <nav className="crm-mobile-quick" aria-label="Быстрые переходы">
            {QUICK.map(({ to, icon: Icon }) => (
              <Link key={to} to={destination(to)} aria-current={navPath === to ? 'page' : undefined}>
                <Icon aria-hidden="true" />
                {to === '/queue' ? 'Возврат' : to === '/tasks' ? 'Задачи' : 'Сегодня'}
                {to === '/tasks' && due > 0 && <span className="crm-nav-count tabular" aria-label={`Срок сегодня или прошёл: ${due}`}>{due}</span>}
              </Link>
            ))}
          </nav>
        </header>
        <main className="crm-main" id="crm-main" tabIndex={-1}>
          <div className="crm-content"><Outlet /></div>
        </main>
      </div>
    </div>
  )
}
