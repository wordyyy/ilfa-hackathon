import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { ToastProvider } from './components/toast'
import { Card, ErrorBox, Skeleton } from './components/ui'
import { api, AuthError } from './lib/api'
import { UserContext } from './lib/auth'
import Import from './pages/Import'
import Journal from './pages/Journal'
import Login from './pages/Login'
import PatientCard from './pages/PatientCard'
import Patients from './pages/Patients'
import Queue from './pages/Queue'
import Staff from './pages/Staff'
import Tasks from './pages/Tasks'
import Templates from './pages/Templates'
import Today from './pages/Today'

// Экраны с графиками (recharts — самая тяжёлая библиотека) грузятся отдельно, только когда их открывают
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Economics = lazy(() => import('./pages/Economics'))
const chart = (page: React.ReactNode) => <Suspense fallback={<Skeleton className="h-96" />}>{page}</Suspense>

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
  if (me.isPending) return <div className="grid min-h-screen place-items-center text-sm text-stone-400">Загрузка…</div>
  if (me.error instanceof AuthError) return <Login />
  if (me.error || !me.data) return <div className="p-10"><ErrorBox error={me.error} /></div>
  return (
    <UserContext.Provider value={me.data}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            {/* менеджер начинает день с «Сегодня», администратор — с обзора клиники */}
            <Route index element={<Navigate to={me.data.role === 'admin' ? '/overview' : '/today'} replace />} />
            <Route path="overview" element={chart(<Dashboard />)} />
            <Route path="today" element={<Today />} />
            <Route path="queue" element={<Queue />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="patients" element={<Patients />} />
            <Route path="patients/:id" element={<PatientCard />} />
            <Route path="templates" element={<Templates />} />
            <Route path="journal" element={<Journal />} />
            <Route path="economics" element={chart(<Economics />)} />
            <Route path="import" element={<Import />} />
            {me.data.role === 'admin' && <Route path="staff" element={<Staff />} />}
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
