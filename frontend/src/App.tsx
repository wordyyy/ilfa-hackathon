import { QueryCache, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { ToastProvider } from './components/toast'
import { ErrorBox } from './components/ui'
import { api, AuthError } from './lib/api'
import { UserContext } from './lib/auth'
import Dashboard from './pages/Dashboard'
import Economics from './pages/Economics'
import Import from './pages/Import'
import Journal from './pages/Journal'
import Login from './pages/Login'
import PatientCard from './pages/PatientCard'
import Patients from './pages/Patients'
import Queue from './pages/Queue'
import Tasks from './pages/Tasks'
import Templates from './pages/Templates'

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
            <Route index element={<Dashboard />} />
            <Route path="queue" element={<Queue />} />
            <Route path="tasks" element={<Tasks />} />
            <Route path="patients" element={<Patients />} />
            <Route path="patients/:id" element={<PatientCard />} />
            <Route path="templates" element={<Templates />} />
            <Route path="journal" element={<Journal />} />
            <Route path="economics" element={<Economics />} />
            <Route path="import" element={<Import />} />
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
