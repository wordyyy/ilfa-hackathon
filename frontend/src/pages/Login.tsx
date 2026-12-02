import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ToothMark } from '../components/Mark'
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
    <div className="grid min-h-dvh lg:grid-cols-[1.15fr_1fr]">
      {/* Графитовая половина: что делает CRM, и знак клиники, обрезанный краем экрана */}
      <section className="relative flex flex-col overflow-hidden bg-graphite px-6 pt-7 pb-24 text-cream sm:px-10 lg:px-14 lg:pt-12 lg:pb-10">
        <div className="text-sm font-semibold tracking-[0.25em]">ИЛЬФА</div>
        <h1 className="relative z-10 mt-8 max-w-[11ch] text-[clamp(2rem,min(7vh,10vw),4rem)] leading-[1.02] font-semibold tracking-tight lg:mt-[10vh]">
          Кому написать сегодня
        </h1>
        <p className="relative z-10 mt-4 max-w-[34ch] text-sm leading-relaxed text-stone-300 sm:text-base">
          CRM возврата пациентов: очередь по поводам из истории визитов, готовый текст сообщения и отметка результата.
        </p>
        <ToothMark className="pointer-events-none absolute right-0 bottom-0 h-32 w-auto translate-x-[28%] translate-y-[48%] text-brand-300 sm:h-44 lg:h-[64%] lg:translate-x-[24%] lg:translate-y-[42%]" />
      </section>

      <form onSubmit={(e) => { e.preventDefault(); submit.mutate() }} className="flex flex-col justify-center px-4 py-10 sm:px-10 lg:px-16">
        <div className="mx-auto w-full max-w-sm lg:mx-0">
          <h2 className="mb-5 text-xl font-semibold tracking-tight text-stone-900">Вход для сотрудников</h2>
          <Card className="space-y-4 p-6">
            <Field label="Логин">
              <input autoFocus autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} className={inputClass} />
            </Field>
            <Field label="Пароль">
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </Field>
            {submit.error && <p role="alert" className="text-sm text-rose-600">{submit.error.message}</p>}
            <Button type="submit" className="w-full" disabled={!login || !password || submit.isPending}>
              {submit.isPending ? 'Входим…' : 'Войти'}
            </Button>
          </Card>
        </div>
      </form>
    </div>
  )
}
