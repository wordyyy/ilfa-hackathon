import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, Card, Field, inputClass } from '../components/ui'
import { api } from '../lib/api'

export default function Login() {
  const qc = useQueryClient()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const submit = useMutation({
    mutationFn: () => api.login(login, password),
    onSuccess: (user) => {
      // кэш не очищаем целиком: шлюз подписан на запрос «me», его просто перезаписываем
      qc.setQueryData(['me'], user)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    },
  })
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={(e) => { e.preventDefault(); submit.mutate() }} className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="size-12" />
          <h1 className="mt-4 text-xl font-semibold tracking-[0.25em] text-graphite">ИЛЬФА</h1>
          <p className="mt-1 text-sm text-stone-500">CRM возврата пациентов · вход для сотрудников</p>
        </div>
        <Card className="space-y-4 p-6">
          <Field label="Логин">
            <input autoFocus autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Пароль">
            <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </Field>
          {submit.error && <p className="text-sm text-rose-600">{submit.error.message}</p>}
          <Button type="submit" className="w-full" disabled={!login || !password || submit.isPending}>
            {submit.isPending ? 'Входим…' : 'Войти'}
          </Button>
        </Card>
      </form>
    </div>
  )
}
