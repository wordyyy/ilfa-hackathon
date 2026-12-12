import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { Wordmark } from '../components/Layout'
import { Button, Field, inputClass } from '../components/ui'
import { api } from '../lib/api'

export default function Login() {
  const qc = useQueryClient()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const inFlight = useRef(false)
  const submit = useMutation({
    mutationFn: () => api.login(login.trim(), password),
    onSuccess: (user) => {
      // кэш не очищаем целиком: шлюз подписан на запрос «me», его просто перезаписываем
      qc.setQueryData(['me'], user)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    },
    onSettled: () => { inFlight.current = false },
  })

  return (
    <main className="login-screen">
      <div className="login-sheet">
        <div className="login-brand">
          <Wordmark />
          <p className="login-product">Возврат <span className="login-product-emphasis">пациентов</span></p>
          <p className="login-brand-note">CRM сети стоматологических клиник «Ильфа»</p>
        </div>
        <div className="login-access">
          <form className="login-form" aria-labelledby="login-title" onSubmit={(event) => {
            event.preventDefault()
            if (inFlight.current || !login.trim() || !password) return
            inFlight.current = true
            submit.mutate()
          }}>
            <h1 id="login-title" className="ui-page-title">Вход в CRM</h1>
            <div className="login-credentials" aria-busy={submit.isPending}>
              <Field label="Логин" htmlFor="login">
                <input id="login" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required
                  value={login} onChange={(event) => { setLogin(event.target.value); if (submit.isError) submit.reset() }} className={inputClass} />
              </Field>
              <Field label="Пароль" htmlFor="password">
                <div className="login-password">
                  <input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required
                    value={password} onChange={(event) => { setPassword(event.target.value); if (submit.isError) submit.reset() }} className={inputClass} />
                  <button type="button" className="crm-icon-button" aria-label="Показать пароль" aria-pressed={showPassword}
                    onClick={() => setShowPassword((value) => !value)}>
                    {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  </button>
                </div>
              </Field>
              {submit.error && <p role="alert" className="ui-panel ui-error px-3 py-2.5 text-sm">{submit.error.message}</p>}
              <Button type="submit" className="login-submit ui-button-arrow" disabled={submit.isPending}>
                {submit.isPending ? 'Входим…' : 'Войти'}
                <span aria-hidden="true"><ArrowRight className="size-4" /></span>
              </Button>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}
