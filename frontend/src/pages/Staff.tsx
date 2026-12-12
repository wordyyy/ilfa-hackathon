import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, UserPlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge, Button, Card, ErrorBox, Field, inputClass, PageHeader, Skeleton } from '../components/ui'
import { api, type StaffPatch, type StaffUser } from '../lib/api'
import { useUser } from '../lib/auth'
import { number } from '../lib/format'
import { useToast } from '../lib/toast'
import './secondary.css'

const EMPTY = { login: '', name: '', role: 'manager' as StaffUser['role'], password: '' }

export default function Staff() {
  const qc = useQueryClient()
  const toast = useToast()
  const me = useUser()
  const users = useQuery({ queryKey: ['users'], queryFn: api.users })
  const [form, setForm] = useState(EMPTY)
  const create = useMutation({
    mutationFn: () => api.createUser(form),
    onSuccess: async (u) => {
      setForm(EMPTY)
      await qc.invalidateQueries({ queryKey: ['users'] })
      toast(`Сотрудник «${u.name}» добавлен, логин для входа — ${u.login}`)
    },
  })

  return (
    <div className="secondary-page">
      <PageHeader title="Сотрудники" subtitle="Учётные записи и доступ к CRM." />
      <div className="staff-workspace">
        <section aria-labelledby="staff-access">
          <div className="secondary-section-header">
            <h2 id="staff-access">Доступ к CRM</h2>
            {users.data && <p role="status">{number(users.data.filter((u) => u.active).length)} из {number(users.data.length)} с доступом</p>}
          </div>
          {users.error ? <ErrorBox error={users.error} retry={() => users.refetch()} /> : !users.data ? (
            <div role="status"><span className="sr-only">Загружаем сотрудников</span><Skeleton className="h-40" /></div>
          ) : (
            <Card className="secondary-ledger">
              {users.data.length
                ? <ul aria-label="Сотрудники">{users.data.map((u) => <StaffRow key={u.id} u={u} self={u.id === me.id} />)}</ul>
                : <div className="secondary-empty"><p>Список сотрудников пуст</p></div>}
            </Card>
          )}
        </section>

        <section className="staff-create" aria-labelledby="staff-create">
          <div className="secondary-section-header"><h2 id="staff-create">Добавить сотрудника</h2></div>
          <Card className="staff-create-card">
            <form onSubmit={(e) => {
              e.preventDefault()
              if (form.name.trim() && form.login.trim().length >= 2 && form.password.length >= 8 && !create.isPending) create.mutate()
            }}>
              <fieldset disabled={create.isPending} className="staff-form">
                <Field label="Имя"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="Анна Петрова" maxLength={200} required /></Field>
                <Field label="Логин"><input value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} className={inputClass} placeholder="anna" autoCapitalize="none" autoComplete="off" minLength={2} maxLength={64} required /></Field>
                <Field label="Роль" htmlFor="staff-role">
                  <select id="staff-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffUser['role'] })} className={inputClass} aria-describedby="staff-role-details">
                    <option value="manager">Менеджер</option>
                    <option value="admin">Администратор</option>
                  </select>
                </Field>
                <p id="staff-role-details" className="secondary-detail">
                  {form.role === 'manager' ? 'Работает с пациентами, очередью и задачами.' : 'Управляет шаблонами, загрузкой данных и доступом сотрудников.'}
                </p>
                <Field label="Пароль">
                  <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass}
                    autoComplete="new-password" minLength={8} maxLength={200} required aria-describedby="staff-password-details" />
                </Field>
                <p id="staff-password-details" className="secondary-detail">От 8 символов. Передайте пароль сотруднику лично.</p>
              </fieldset>
              {create.error && <p className="secondary-error-text" role="alert">{create.error.message}</p>}
              <Button type="submit" className="staff-create-button" disabled={!form.name.trim() || form.login.trim().length < 2 || form.password.length < 8 || create.isPending}>
                <UserPlus aria-hidden="true" size={17} /> {create.isPending ? 'Добавляем…' : 'Добавить сотрудника'}
              </Button>
            </form>
          </Card>
        </section>
      </div>
    </div>
  )
}

function StaffRow({ u, self }: { u: StaffUser; self: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const passwordButton = useRef<HTMLButtonElement>(null)
  const [password, setPassword] = useState<string | null>(null)
  const cancelPassword = () => {
    setPassword(null)
    requestAnimationFrame(() => passwordButton.current?.focus())
  }
  const update = useMutation({
    mutationFn: (body: StaffPatch) => api.updateUser(u.id, body),
    onSuccess: async (user, body) => {
      qc.setQueryData<StaffUser[]>(['users'], (previous) => previous?.map((row) => row.id === user.id ? user : row))
      await qc.invalidateQueries({ queryKey: ['users'] })
      if (body.password) {
        cancelPassword()
        toast(`Пароль для «${u.name}» изменён, прежние входы завершены`)
      } else if (body.active === false) toast(`Доступ для «${u.name}» отключён`)
      else if (body.active) toast(`Вход для «${u.name}» снова открыт`)
    },
  })
  const toggleActive = () => {
    if (update.isPending) return
    if (u.active && !window.confirm(`Отключить доступ для «${u.name}»? Вход завершится на всех устройствах, войти снова можно будет только после включения.`)) return
    update.mutate({ active: !u.active })
  }

  return (
    <li className="staff-entry">
      <div className="staff-entry-name">
        <h3>{u.name}{self && <span> · это вы</span>}</h3>
        <p className="secondary-detail">{u.login} · {u.role_title}</p>
      </div>
      <div className="staff-entry-status">
        {u.active ? <Badge tone="green">Доступ открыт</Badge> : <span className="staff-restricted">Отключён</span>}
      </div>
      {password === null ? (
        <div className="staff-entry-actions">
          <button ref={passwordButton} type="button" className="ui-button ui-button--secondary" disabled={update.isPending} onClick={() => { update.reset(); setPassword('') }}>
            <KeyRound aria-hidden="true" size={15} /> Сменить пароль
          </button>
          {!self && (
            <Button variant="secondary" disabled={update.isPending} onClick={toggleActive}>
              {update.isPending ? 'Сохраняем…' : u.active ? 'Отключить' : 'Включить'}
            </Button>
          )}
        </div>
      ) : (
        <form className="staff-password-form" onSubmit={(e) => {
          e.preventDefault()
          if (password.length >= 8 && !update.isPending) update.mutate({ password })
        }}>
          <Field label={`Новый пароль для ${u.name}`}>
            <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
              placeholder="От 8 символов" autoComplete="new-password" className={inputClass} minLength={8} maxLength={200} required />
          </Field>
          <div className="staff-entry-actions">
            <Button type="submit" disabled={password.length < 8 || update.isPending}>{update.isPending ? 'Сохраняем…' : 'Сохранить'}</Button>
            <Button type="button" variant="secondary" disabled={update.isPending} onClick={() => { update.reset(); cancelPassword() }}>Отмена</Button>
          </div>
        </form>
      )}
      {update.error && <p className="secondary-error-text" role="alert">{update.error.message}</p>}
    </li>
  )
}
