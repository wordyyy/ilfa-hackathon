import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUpRight, Braces, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, ErrorBox, Field, inputClass, PageHeader, Skeleton } from '../components/ui'
import { api, type Meta, type Template, type TemplateInput } from '../lib/api'
import { useUser } from '../lib/auth'
import { number, plural } from '../lib/format'
import { useToast } from '../lib/toast'
import './secondary.css'

const SAMPLE: Record<string, string> = {
  имя: 'Анна', фамилия: 'Смирнова', врач: 'Арина Романовна', давность: '3 месяца',
  услуга: 'Профессиональная гигиена', клиника: 'Ильфа',
}
const preview = (body: string) => body.replace(/\{([^{}]+)\}/g, (m, k: string) => SAMPLE[k.trim()] ?? m)

export default function Templates() {
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const list = useQuery({ queryKey: ['templates'], queryFn: api.templates })
  const canEdit = useUser().role === 'admin'
  const editor = useRef<HTMLElement>(null)
  const [params, setParams] = useSearchParams()
  const raw = params.get('id')
  const requested: number | 'new' | null = raw === 'new' ? 'new' : raw && Number.isFinite(Number(raw)) ? Number(raw) : null
  const setSelected = (v: number | 'new' | null) => setParams(v === null ? {} : { id: String(v) })
  const openEditor = (v: number | 'new') => {
    setSelected(v)
    requestAnimationFrame(() => {
      editor.current?.focus({ preventScroll: true })
      editor.current?.scrollIntoView({ block: 'nearest' })
    })
  }
  const editing = typeof requested === 'number' ? list.data?.find((t) => t.id === requested) : undefined
  const first = meta.data?.segments.flatMap((s) => list.data?.filter((t) => t.segment === s.code) ?? [])[0]
  const shown = requested === 'new' && canEdit ? null : editing ?? first
  const selected: number | 'new' | null = requested === 'new' && canEdit ? 'new' : shown?.id ?? null
  const audience = (code: string) => meta.data?.audiences.find((a) => a.code === code)?.title ?? code

  return (
    <div className="secondary-page">
      <PageHeader title="Шаблоны сообщений"
        subtitle={canEdit ? 'CRM подбирает шаблоны по поводу контакта и аудитории.' : 'Просмотр доступен всем сотрудникам. Изменения вносит администратор.'}
        action={canEdit && meta.data && list.data && <Button onClick={() => openEditor('new')}><Plus aria-hidden="true" size={18} /> Новый шаблон</Button>}
      />
      {meta.error || list.error ? <ErrorBox error={meta.error ?? list.error} retry={() => { void meta.refetch(); void list.refetch() }} /> : !meta.data || !list.data ? (
        <div role="status"><span className="sr-only">Загружаем шаблоны</span><Skeleton className="h-72" /></div>
      ) : (
        <div className="template-workspace">
          <section aria-labelledby="template-library">
            <div className="secondary-section-header">
              <h2 id="template-library">Библиотека</h2>
              <p>{number(list.data.length)} {plural(list.data.length, 'шаблон', 'шаблона', 'шаблонов')}</p>
            </div>
            {selected !== null && <button type="button" className="template-skip" onClick={() => openEditor(selected)}>
              К открытому шаблону <ArrowDown aria-hidden="true" size={16} />
            </button>}
            <Card className="template-library">
              {meta.data.segments.map((s) => {
                const group = list.data.filter((t) => t.segment === s.code)
                return (
                  <section key={s.code} className="template-group">
                    <h3>{s.title} <span className="tabular">{number(group.length)}</span></h3>
                    {group.length > 0 ? (
                      <ul>
                        {group.map((t) => (
                          <li key={t.id}>
                            <button type="button" onClick={() => openEditor(t.id)} aria-current={selected === t.id ? 'true' : undefined}
                              className="template-option">
                              <span className="template-option-title">{t.title}</span>
                              <span className="template-option-arrow"><ArrowUpRight aria-hidden="true" size={16} /></span>
                              <span className="template-option-meta">{t.active ? audience(t.audience) : 'Выключен'}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="template-group-empty">Нет шаблонов для этого повода</p>}
                  </section>
                )
              })}
            </Card>
          </section>

          <section ref={editor} tabIndex={-1} aria-labelledby="template-editor" className="template-editor-section">
            <div className="secondary-section-header">
              <h2 id="template-editor">{selected === 'new' ? 'Новый шаблон' : canEdit ? 'Редактор шаблона' : 'Шаблон'}</h2>
              {shown && <Badge tone={shown.active ? 'green' : 'neutral'}>{shown.active ? 'Активен' : 'Выключен'}</Badge>}
            </div>
            {selected === null ? (
              <Card className="secondary-empty">
                <p>Шаблонов пока нет</p>
                {canEdit && <Button onClick={() => openEditor('new')}><Plus aria-hidden="true" size={17} /> Создать шаблон</Button>}
              </Card>
            ) : canEdit ? (
              <TemplateEditor key={String(selected)} template={shown ?? null} meta={meta.data}
                onSaved={(t) => setSelected(t.id)} onDeleted={() => setSelected(null)} />
            ) : shown && (
              <Card className="template-editor">
                <h3 className="template-read-title">{shown.title}</h3>
                <p className="secondary-detail">{meta.data.segments.find((s) => s.code === shown.segment)?.title ?? shown.segment} · {audience(shown.audience)}</p>
                <div className="template-read-body">{shown.body}</div>
                <TemplatePreview body={shown.body} />
              </Card>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

function TemplateEditor({ template, meta, onSaved, onDeleted }: {
  template: Template | null; meta: Meta; onSaved: (t: Template) => void; onDeleted: () => void
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const body = useRef<HTMLTextAreaElement>(null)
  const [form, setForm] = useState<TemplateInput>(template
    ? { title: template.title, segment: template.segment, audience: template.audience, body: template.body, active: template.active }
    : { title: '', segment: meta.segments[0]?.code ?? '', audience: 'any', body: '', active: true })
  const set = <K extends keyof TemplateInput>(k: K, v: TemplateInput[K]) => setForm((f) => ({ ...f, [k]: v }))

  const refresh = () => Promise.all(['templates', 'recommendations', 'queue', 'segments', 'today', 'next']
    .map((key) => qc.invalidateQueries({ queryKey: [key] })))
  const save = useMutation({
    mutationFn: () => (template ? api.updateTemplate(template.id, form) : api.createTemplate(form)),
    onSuccess: async (t) => {
      qc.setQueryData<Template[]>(['templates'], (previous) => template
        ? previous?.map((row) => row.id === t.id ? t : row)
        : [...(previous ?? []), t])
      await refresh()
      onSaved(t)
      toast('Шаблон сохранён')
    },
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTemplate(id),
    onSuccess: async (_, id) => {
      qc.setQueryData<Template[]>(['templates'], (previous) => previous?.filter((row) => row.id !== id))
      await refresh()
      onDeleted()
      toast('Шаблон удалён')
    },
  })
  const busy = save.isPending || remove.isPending
  const valid = Boolean(form.title.trim() && form.body.trim() && form.segment)

  const insert = (key: string) => {
    const el = body.current
    const token = `{${key}}`
    const start = el?.selectionStart ?? form.body.length
    const end = el?.selectionEnd ?? form.body.length
    const updatedBody = form.body.slice(0, start) + token + form.body.slice(end)
    if (updatedBody.length > 4000) return
    set('body', updatedBody)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length) })
  }

  return (
    <Card className="template-editor">
      <form onSubmit={(e) => {
        e.preventDefault()
        if (valid && !busy) save.mutate()
      }}>
        <fieldset disabled={busy} className="template-fields">
          <Field label="Название"><input value={form.title} onChange={(e) => set('title', e.target.value)} className={inputClass} maxLength={200} required /></Field>
          <div className="template-fields-grid">
            <Field label="Повод" htmlFor="template-segment">
              <select id="template-segment" value={form.segment} onChange={(e) => set('segment', e.target.value)} className={inputClass}>
                {meta.segments.map((s) => <option key={s.code} value={s.code}>{s.title}</option>)}
              </select>
            </Field>
            <Field label="Аудитория" htmlFor="template-audience">
              <select id="template-audience" value={form.audience} onChange={(e) => set('audience', e.target.value)} className={inputClass}>
                {meta.audiences.map((a) => <option key={a.code} value={a.code}>{a.title}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Текст сообщения">
            <textarea ref={body} value={form.body} onChange={(e) => set('body', e.target.value)} rows={6} className={inputClass} maxLength={4000} required />
          </Field>
          {meta.placeholders.length > 0 && (
            <div className="template-variables">
              <p id="template-variables"><Braces aria-hidden="true" size={17} /> Вставить переменную</p>
              <div role="group" aria-labelledby="template-variables">
                {meta.placeholders.map((p) => (
                  <button key={p.key} type="button" onClick={() => insert(p.key)} title={p.title}>
                    {`{${p.key}}`}
                  </button>
                ))}
              </div>
            </div>
          )}
          <TemplatePreview body={form.body} />
          <label className="template-active">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
            Использовать при подборе сообщений
          </label>
        </fieldset>
        {(save.error || remove.error) && <p className="secondary-error-text" role="alert">{(save.error ?? remove.error)?.message}</p>}
        <div className="template-actions">
          {template && (
            <Button type="button" variant="danger" onClick={() => confirm('Удалить шаблон?') && remove.mutate(template.id)} disabled={busy}>
              <Trash2 aria-hidden="true" size={17} /> {remove.isPending ? 'Удаляем…' : 'Удалить'}
            </Button>
          )}
          <Button type="submit" disabled={!valid || busy}>{save.isPending ? 'Сохраняем…' : 'Сохранить шаблон'}</Button>
        </div>
      </form>
    </Card>
  )
}

function TemplatePreview({ body }: { body: string }) {
  return (
    <div className="template-preview">
      <h3>Предпросмотр</h3>
      <p className="secondary-detail">Для примера подставлены вымышленные значения.</p>
      <p className="template-preview-text">{preview(body) || 'Здесь появится текст сообщения.'}</p>
    </div>
  )
}
