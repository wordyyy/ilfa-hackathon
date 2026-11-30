import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Calculator, FileText, HeartHandshake, History, LayoutDashboard, ListTodo, LogOut, Sun, Upload, UserCog, Users } from 'lucide-react'
import { useEffect } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { api } from '../lib/api'
import { useUser } from '../lib/auth'

type NavItem = { to: string; label: string; icon: typeof Users; end?: boolean; adminOnly?: boolean; badge?: boolean }

const NAV: NavItem[] = [
  { to: '/today', label: 'Сегодня', icon: Sun },
  { to: '/overview', label: 'Обзор', icon: LayoutDashboard },
  { to: '/queue', label: 'Возврат пациентов', icon: HeartHandshake },
  { to: '/tasks', label: 'Задачи', icon: ListTodo, badge: true },
  { to: '/patients', label: 'Пациенты', icon: Users },
  { to: '/templates', label: 'Шаблоны', icon: FileText },
  { to: '/journal', label: 'Журнал', icon: History },
  { to: '/economics', label: 'Экономика', icon: Calculator },
  { to: '/import', label: 'Загрузка данных', icon: Upload, adminOnly: true },
  { to: '/staff', label: 'Сотрудники', icon: UserCog, adminOnly: true },
]

const QUEUE_KEY = 'queue-search'

/** Последний вид очереди (повод, поиск, страница): пункт меню возвращает к нему, а не к началу списка. */
function savedQueueSearch() {
  try { return sessionStorage.getItem(QUEUE_KEY) ?? '' } catch { return '' }
}

export default function Layout() {
  const user = useUser()
  const location = useLocation()
  useEffect(() => {
    if (location.pathname !== '/queue') return
    try { sessionStorage.setItem(QUEUE_KEY, location.search) } catch { /* приватный режим — просто не запоминаем */ }
  }, [location.pathname, location.search])
  const summary = useQuery({ queryKey: ['task-summary'], queryFn: api.taskSummary, refetchInterval: 60_000 })
  const logout = async () => {
    await api.logout().catch(() => undefined)
    window.location.assign('/')
  }
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 xl:w-64 flex-col bg-graphite px-4 py-5 text-stone-300">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <img src="/favicon.svg" alt="" className="size-8 rounded-lg ring-1 ring-white/10" />
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-[0.25em] text-cream">ИЛЬФА</div>
            <div className="text-[11px] whitespace-nowrap text-stone-400">CRM возврата пациентов</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV.filter((n) => !n.adminOnly || user.role === 'admin').map(({ to, label, icon: Icon, end, badge }) => (
            <NavLink
              key={to}
              to={to === '/queue' ? '/queue' + savedQueueSearch() : to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-white/10 text-cream' : 'text-stone-300 hover:bg-white/5 hover:text-white',
                )
              }
            >
              <Icon className="size-[18px]" strokeWidth={2} />
              {label}
              {badge && summary.data?.due ? (
                <span className="tabular ml-auto rounded-full bg-rose-500 px-1.5 text-xs font-semibold text-white">{summary.data.due}</span>
              ) : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto space-y-3">
          <div className="rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-stone-400">
            Данные пациентов хранятся и анализируются локально. Наружу уходит только сообщение, которое менеджер отправил сам.
          </div>
          <div className="flex items-center gap-3 rounded-xl border border-white/10 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-stone-100">{user.name}</div>
              {user.role_title !== user.name && <div className="text-xs text-stone-400">{user.role_title}</div>}
            </div>
            <button onClick={logout} title="Выйти" className="grid size-8 place-items-center rounded-lg text-stone-400 hover:bg-white/10 hover:text-white">
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-6 py-6 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-[1200px]">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
