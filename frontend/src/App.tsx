import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { ToastProvider } from './components/toast'
import { Card, ErrorBox, Skeleton } from './components/ui'
import { api, AuthError } from './lib/api'
import { UserContext } from './lib/auth'
import Doctors from './pages/Doctors'
import Import from './pages/Import'
import Journal from './pages/Journal'
import Login from './pages/Login'
import PatientCard from './pages/PatientCard'
import Patients from './pages/Patients'
import Queue from './pages/Queue'
import Results from './pages/Results'
import Segments from './pages/Segments'
import Staff from './pages/Staff'
import Tasks from './pages/Tasks'
import Templates from './pages/Templates'
import Today from './pages/Today'

// Экраны с графиками (recharts — самая тяжёлая библиотека) грузятся отдельно, только когда их открывают
const RELOAD_KEY = 'chunk-reload'

/**
 * После обновления CRM на сервере у открытой вкладки старые имена файлов, и подгрузка экрана падает.
 * Тогда страница один раз перезагружается и берёт новую версию; повторный сбой показывается как обычная ошибка.
 */
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() => load().then((m) => {
    try { sessionStorage.removeItem(RELOAD_KEY) } catch { /* хранилище недоступно — не страшно */ }
    return m
  }).catch((error) => {
    let reloaded = false
    try { reloaded = sessionStorage.getItem(RELOAD_KEY) === '1'; sessionStorage.setItem(RELOAD_KEY, '1') } catch { reloaded = true }
    if (reloaded) throw error
    window.location.reload()
    return new Promise<never>(() => undefined)
  }))
}

const Dashboard = lazyPage(() => import('./pages/Dashboard'))
const Economics = lazyPage(() => import('./pages/Economics'))
const Analytics = lazyPage(() => import('./pages/Analytics'))
const chart = (page: ReactNode) => <Suspense fallback={<Skeleton className="h-96" />}>{page}</Suspense>

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    // сессия истекла посреди работы — перепроверяем «кто я», шлюз покажет форму входа
    onError: (error, query) => {
      if (error instanceof AuthError && query.queryKey[0] !== 'me') queryClient.invalidateQueries({ queryKey: ['me'] })
    },
  }),
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof AuthError) && n < 2 },
  },
})

function NotFound() {
  return (
    <Card className="p-10 text-center text-sm text-stone-500">
      Такой страницы нет или она доступна только администратору.{' '}
      <Link to="/" className="font-medium text-brand-700 underline">Вернуться к работе</Link>
    </Card>
  )
}

function AuthGate() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me })
  if (me.isPending) return <main className="grid min-h-dvh place-items-center text-sm text-stone-600"><p role="status">Загрузка…</p></main>
  if (me.error instanceof AuthError) return <Login />
  if (me.error || !me.data) return <main className="mx-auto max-w-lg p-5"><ErrorBox error={me.error} retry={() => void me.refetch()} /></main>
  return (
    <UserContext.Provider value={me.data}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            {/* менеджер начинает день с «Сегодня», администратор — с обзора клиники */}
            <Route index element={<Navigate to={me.data.role === 'admin' ? '/overview' : '/today'} replace />} />
            <Route path="overview" element={chart(<Dashboard />)} />
            <Route path="analytics" element={chart(<Analytics />)} />
            <Route path="segments" element={<Segments />} />
            <Route path="today" element={<Today />} />
            <Route path="queue" element={<Queue />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="patients" element={<Patients />} />
            <Route path="patients/:id" element={<PatientCard />} />
            <Route path="templates" element={<Templates />} />
            <Route path="journal" element={<Journal />} />
            <Route path="results" element={<Results />} />
            <Route path="economics" element={chart(<Economics />)} />
            {me.data.role === 'admin' && <Route path="import" element={<Import />} />}
            {me.data.role === 'admin' && <Route path="staff" element={<Staff />} />}
            {me.data.role === 'admin' && <Route path="doctors" element={<Doctors />} />}
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </UserContext.Provider>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthGate />
      </ToastProvider>
    </QueryClientProvider>
  )
}
