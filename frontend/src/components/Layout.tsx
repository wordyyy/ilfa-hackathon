import clsx from 'clsx'
import { FileText, HeartHandshake, History, LayoutDashboard, Upload, Users } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'

const NAV = [
  { to: '/', label: 'Обзор', icon: LayoutDashboard, end: true },
  { to: '/queue', label: 'Возврат пациентов', icon: HeartHandshake },
  { to: '/patients', label: 'Пациенты', icon: Users },
  { to: '/templates', label: 'Шаблоны', icon: FileText },
  { to: '/journal', label: 'Журнал', icon: History },
  { to: '/import', label: 'Загрузка данных', icon: Upload },
]

export default function Layout() {
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white px-4 py-5">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <img src="/favicon.svg" alt="" className="size-8" />
          <div className="leading-tight">
            <div className="text-[15px] font-semibold text-slate-900">Ильфа</div>
            <div className="text-xs text-slate-500">CRM возврата пациентов</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                )
              }
            >
              <Icon className="size-[18px]" strokeWidth={2} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-500">
          Данные пациентов хранятся и анализируются локально. Наружу уходит только сообщение, которое менеджер отправил сам.
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-10 py-8">
        <div className="mx-auto max-w-[1200px]">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
