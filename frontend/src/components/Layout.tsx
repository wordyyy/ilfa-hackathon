import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Calculator, ChartColumnIncreasing, FileText, HeartHandshake, History, LayoutDashboard, ListTodo, LogOut, Menu, PieChart, Stethoscope, Sun, TrendingUp, Upload, UserCog, Users, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { date } from '../lib/format'
import { useUser } from '../lib/auth'
import { Logo } from './Mark'

type NavItem = { to: string; label: string; icon: typeof Users; end?: boolean; adminOnly?: boolean; badge?: boolean }

/* Разделы сгруппированы по вопросу сотрудника: работа с пациентами каждый день, обзор результатов, настройка CRM */
const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Работа с пациентами', items: [
    { to: '/today', label: 'Сегодня', icon: Sun },
    { to: '/queue', label: 'Возврат пациентов', icon: HeartHandshake },
    { to: '/tasks', label: 'Задачи', icon: ListTodo, badge: true },
    { to: '/patients', label: 'Пациенты', icon: Users },
    { to: '/journal', label: 'Журнал', icon: History },
  ] },
  { title: 'Обзор и анализ', items: [
    { to: '/overview', label: 'Обзор', icon: LayoutDashboard },
    { to: '/results', label: 'Результаты', icon: TrendingUp },
    { to: '/analytics', label: 'Аналитика', icon: ChartColumnIncreasing },
    { to: '/segments', label: 'Сегменты', icon: PieChart },
    { to: '/economics', label: 'Экономика', icon: Calculator },
    { to: '/doctors', label: 'Врачи', icon: Stethoscope, adminOnly: true },
  ] },
  { title: 'Настройка', items: [
    { to: '/templates', label: 'Шаблоны', icon: FileText },
    { to: '/import', label: 'Загрузка данных', icon: Upload, adminOnly: true },
    { to: '/staff', label: 'Сотрудники', icon: UserCog, adminOnly: true },
  ] },
]

/** Где я: группа и раздел по адресу — для полосы контекста над страницей. Карточка пациента живёт в «Пациентах». */
function whereAmI(pathname: string) {
  if (pathname.startsWith('/patients/')) return { group: 'Работа с пациентами', label: 'Карточка пациента' }
  for (const g of NAV_GROUPS) {
    const item = g.items.find((i) => pathname === i.to || pathname.startsWith(i.to + '/'))
    if (item) return { group: g.title, label: item.label }
  }
  return null
}

const QUEUE_KEY = 'queue-search'

/** Последний вид очереди (повод, поиск, страница): пункт меню возвращает к нему, а не к началу списка. */
function savedQueueSearch() {
  try { return sessionStorage.getItem(QUEUE_KEY) ?? '' } catch { return '' }
}

export default function Layout() {
  const user = useUser()
  const location = useLocation()
  const where = whereAmI(location.pathname)
  useEffect(() => {
    if (location.pathname !== '/queue') return
    try { sessionStorage.setItem(QUEUE_KEY, location.search) } catch { /* приватный режим — просто не запоминаем */ }
  }, [location.pathname, location.search])
  const summary = useQuery({ queryKey: ['task-summary'], queryFn: api.taskSummary, refetchInterval: 60_000 })
  // дата данных меняется только с загрузкой выгрузки — сводку берём один раз за сеанс (её же показывает «Обзор»)
  const data = useQuery({ queryKey: ['summary'], queryFn: api.summary, staleTime: Infinity })
  const logout = async () => {
    await api.logout().catch(() => undefined)
    window.location.assign('/')
  }
  // Меню на телефоне открыто только на том экране, где его открыли: любой переход его закрывает
  const [menuKey, setMenuKey] = useState<string | null>(null)
  const menuOpen = menuKey === location.key
  const menuButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const closeMenu = () => setMenuKey(null)
  useEffect(() => {
    if (!menuOpen) return
    const button = menuButton.current
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMenuKey(null); return }
      if (e.key !== 'Tab' || !panel.current) return
      // фокус остаётся внутри открытого меню: страница под затемнением недоступна
      const items = panel.current.querySelectorAll<HTMLElement>('a[href], button')
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'  // страница под меню не прокручивается
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      if (!document.activeElement || document.activeElement === document.body) button?.focus()  // фокус — туда, откуда открыли меню
    }
  }, [menuOpen])

  const content = (
    <>
      <div className="mb-6 flex items-center gap-2.5 px-2">
        <Logo className="size-8 shrink-0" />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-[0.25em] text-cream">ИЛЬФА</div>
          <div className="text-[11px] tracking-[0.01em] whitespace-nowrap text-shell-muted">стоматология · CRM возврата</div>
        </div>
      </div>
      <nav className="flex flex-col gap-5" aria-label="Разделы">
        {NAV_GROUPS.map((g) => {
          const items = g.items.filter((n) => !n.adminOnly || user.role === 'admin')
          if (!items.length) return null
          return (
            <div key={g.title}>
              <h2 className="mb-1.5 px-3 text-[11px] font-semibold tracking-[0.06em] text-shell-muted uppercase">{g.title}</h2>
              <ul className="flex flex-col gap-px">
                {items.map(({ to, label, icon: Icon, end, badge }) => (
                  <li key={to}>
                    <NavLink
                      to={to === '/queue' ? '/queue' + savedQueueSearch() : to}
                      end={end}
                      onClick={closeMenu}
                      className={({ isActive }) =>
                        clsx(
                          'flex min-h-11 items-center gap-3 px-3 text-[13.5px] font-medium transition-colors duration-100 lg:min-h-9',
                          isActive ? 'bg-brand-600 font-semibold text-white' : 'text-shell-text hover:bg-shell-hover hover:text-white',
                        )
                      }
                    >
                      <Icon className="size-[17px] shrink-0" strokeWidth={1.75} />
                      {label}
                      {badge && summary.data?.due ? (
                        <span className="tabular ml-auto bg-overdue px-1.5 py-px text-[11.5px] font-semibold text-white" aria-label={`задач на сегодня и просроченных: ${summary.data.due}`}>{summary.data.due}</span>
                      ) : null}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </nav>
      <div className="mt-auto space-y-3 pt-6">
        {/* на телефоне полосы контекста нет — дата данных остаётся в меню */}
        {data.data && (
          <p className="px-3 text-[11.5px] leading-snug text-shell-muted sm:hidden">
            Визиты в данных клиники<br /><span className="tabular font-medium text-white">по {date(data.data.as_of)}</span>
          </p>
        )}
        <div className="flex items-center gap-3 border border-white/12 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user.name}</div>
            {user.role_title !== user.name && <div className="text-xs text-shell-muted">{user.role_title}</div>}
          </div>
          <button onClick={logout} title="Выйти" aria-label="Выйти" className="grid size-9 cursor-pointer place-items-center text-shell-muted transition-colors duration-100 hover:bg-shell-hover hover:text-white">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </>
  )

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Графитовая колонка тянется на всю высоту страницы, а меню внутри неё прилипает к экрану:
          при любой высоте окна и длине страницы под меню не остаётся светлой полосы */}
      <aside className="hidden w-60 shrink-0 bg-shell lg:block xl:w-64">
        <div className="sticky top-0 flex h-dvh flex-col overflow-y-auto px-4 py-5">
          {content}
        </div>
      </aside>

      {/* Телефон и планшет: полоса сверху и выезжающее меню */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-shell px-4 py-2.5 lg:hidden">
        <Logo className="size-7 shrink-0" />
        <span className="min-w-0 truncate text-sm font-semibold text-white">{where?.label ?? 'ИЛЬФА'}</span>
        {summary.data?.due ? (
          <NavLink to="/tasks" className="tabular shrink-0 bg-overdue px-2 py-0.5 text-xs font-semibold text-white" aria-label={`Задач на сегодня и просроченных: ${summary.data.due}`}>
            {summary.data.due}
          </NavLink>
        ) : null}
        <button ref={menuButton} onClick={() => setMenuKey(location.key)} aria-expanded={menuOpen} aria-controls="mobile-menu"
          className="ml-auto inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 px-3 text-sm font-medium text-white hover:bg-shell-hover">
          <Menu className="size-5" /> Меню
        </button>
      </header>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/45 [animation:fade-in_160ms_ease-out]" onClick={closeMenu} aria-hidden="true" />
          <div id="mobile-menu" ref={panel} role="dialog" aria-modal="true" aria-label="Меню"
            className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] animate-panel-in flex-col overflow-y-auto bg-shell px-4 py-5 shadow-layer">
            <button onClick={closeMenu} aria-label="Закрыть меню" autoFocus
              className="absolute top-3 right-2 grid size-11 cursor-pointer place-items-center text-shell-muted hover:bg-shell-hover hover:text-white">
              <X className="size-5" />
            </button>
            {content}
          </div>
        </div>
      )}

      <main className="min-w-0 flex-1">
        {/* Полоса контекста: где я, по каким данным считаются цифры и под какой ролью я работаю */}
        <div className="border-b border-canvas-line max-sm:hidden">
          <div className="mx-auto flex max-w-[1200px] min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-[12.5px] sm:px-6 lg:box-content lg:px-10">
            <p className="hidden min-w-0 items-center gap-1.5 text-stone-600 lg:flex">
              {where && <><span>{where.group}</span><span aria-hidden="true" className="text-stone-500">/</span><span className="font-semibold text-stone-900">{where.label}</span></>}
            </p>
            <p className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-stone-600">
              <span>Клиника «Ильфа» · все визиты{data.data ? <> по <b className="tabular font-semibold text-stone-900">{date(data.data.as_of)}</b></> : null}</span>
              <span className="hidden sm:inline">Роль: <b className="font-semibold text-stone-900">{user.role === 'admin' ? 'администратор' : 'менеджер'}</b></span>
            </p>
          </div>
        </div>
        <div className="mx-auto max-w-[1200px] px-4 py-5 sm:px-6 lg:box-content lg:px-10 lg:py-6">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
