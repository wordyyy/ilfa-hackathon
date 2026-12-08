import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, inputClass, PageHeader, Skeleton } from '../components/ui'
import { api, type StaffPatch, type StaffUser } from '../lib/api'
import { useUser } from '../lib/auth'
import { useToast } from '../lib/toast'

const EMPTY = { login: '', name: '', role: 'manager' as 'admin' | 'manager', password: '' }

/** Сотрудники: добавить, сменить пароль, отключить — без терминала. */
export default function Staff() {
  const qc = useQueryClient()
  const toast = useToast()
  const me = useUser()
  const users = useQuery({ queryKey: ['users'], queryFn: api.users })
  const [form, setForm] = useState(EMPTY)
  const create = useMutation({
    mutationFn: () => api.createUser(form),
    onSuccess: (u) => { setForm(EMPTY); qc.invalidateQueries({ queryKey: ['users'] }); toast(`Сотрудник «${u.name}» добавлен, логин для входа — ${u.login}`) },
  })

  return (
    <>
      <PageHeader title="Сотрудники" subtitle="Кто может входить в CRM. Пароль сотрудник получает от вас лично." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-x-auto xl:col-span-2">
          {users.error ? <div className="p-5"><ErrorBox error={users.error} /></div> : !users.data ? <Skeleton className="m-5 h-40" /> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-stone-100 bg-stone-50/60 text-left text-xs text-stone-500">
                  {['Сотрудник', 'Роль', 'Статус', ''].map((h) => <th key={h} className="px-5 py-3 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {users.data.map((u) => <StaffRow key={u.id} u={u} self={u.id === me.id} />)}
              </tbody>
            </table>
          )}
        </Card>
        <Card>
          <CardHeader title="Добавить сотрудника" />
          <form className="space-y-3 px-6 pb-5" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
            <Field label="Имя"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="Анна Петрова" /></Field>
            <Field label="Логин"><input value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} className={inputClass} placeholder="anna" autoCapitalize="none" autoComplete="off" /></Field>
            <Field label="Роль">
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'admin' | 'manager' })} className={inputClass}>
                <option value="manager">Менеджер — очередь, карточки, задачи</option>
                <option value="admin">Администратор — ещё шаблоны, загрузка данных, сотрудники</option>
              </select>
            </Field>
            <Field label="Пароль (не короче 8 символов)">
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} autoComplete="new-password" />
            </Field>
            {create.error && <p className="text-xs text-rose-600">{create.error.message}</p>}
            <Button type="submit" className="w-full" disabled={!form.name.trim() || !form.login.trim() || form.password.length < 8 || create.isPending}>
              Добавить
            </Button>
          </form>
        </Card>
      </div>
    </>
  )
}

function StaffRow({ u, self }: { u: StaffUser; self: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [password, setPassword] = useState<string | null>(null)
  const update = useMutation({
    mutationFn: (body: StaffPatch) => api.updateUser(u.id, body),
    onSuccess: (_, body) => {
      qc.invalidateQueries({ queryKey: ['users'] })
      if (body.password) { setPassword(null); toast(`Пароль для «${u.name}» изменён, прежние входы завершены`) }
      else if (body.active === false) toast(`Доступ для «${u.name}» отключён`)
      else if (body.active) toast(`Вход для «${u.name}» снова открыт`)
    },
  })
  const toggleActive = () => {
    if (u.active && !window.confirm(`Отключить доступ для «${u.name}»? Вход завершится на всех устройствах, войти снова можно будет только после включения.`)) return
    update.mutate({ active: !u.active })
  }

  return (
    <tr className="border-b border-stone-100 align-top last:border-0">
      <td className="px-5 py-3">
        <div className="font-medium text-stone-900">{u.name}{self && <span className="font-normal text-stone-400"> · это вы</span>}</div>
        <div className="text-xs text-stone-500">{u.login}</div>
      </td>
      <td className="px-5 py-3 text-stone-700">{u.role_title}</td>
      <td className="px-5 py-3">{u.active ? <Badge tone="green">активен</Badge> : <Badge>отключён</Badge>}</td>
      <td className="px-5 py-3">
        {password === null ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setPassword('')}>Сменить пароль</Button>
            {!self && (
              <Button variant="secondary" className="px-3 py-1.5 text-xs" disabled={update.isPending} onClick={toggleActive}>
                {u.active ? 'Отключить' : 'Включить'}
              </Button>
            )}
          </div>
        ) : (
          <form className="flex flex-wrap justify-end gap-2" onSubmit={(e) => { e.preventDefault(); update.mutate({ password }) }}>
            <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Новый пароль, от 8 символов"
              aria-label={`Новый пароль для ${u.name}`} autoComplete="new-password" className={`${inputClass} max-w-56 py-1.5 text-xs`} />
            <Button type="submit" className="px-3 py-1.5 text-xs" disabled={password.length < 8 || update.isPending}>Сохранить</Button>
            <Button type="button" variant="secondary" className="px-3 py-1.5 text-xs" onClick={() => setPassword(null)}>Отмена</Button>
          </form>
        )}
        {update.error && <p className="mt-1 text-right text-xs text-rose-600">{update.error.message}</p>}
      </td>
    </tr>
  )
}
