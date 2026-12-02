import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge, Button, Card, CardHeader, ErrorBox, Field, inputClass, PageHeader, Skeleton } from '../components/ui'
import { api, type Meta, type Template, type TemplateInput } from '../lib/api'
import { useUser } from '../lib/auth'
import { plural } from '../lib/format'

const SAMPLE: Record<string, string> = {
  имя: 'Анна', фамилия: 'Смирнова', врач: 'Арина Романовна', давность: '3 месяца',
  услуга: 'Профессиональная гигиена', клиника: 'Ильфа',
}
const preview = (body: string) => body.replace(/\{([^{}]+)\}/g, (m, k: string) => SAMPLE[k.trim()] ?? m)

export default function Templates() {
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta })
  const list = useQuery({ queryKey: ['templates'], queryFn: api.templates })
  const canEdit = useUser().role === 'admin'
  // выбранный шаблон живёт в адресе (?id=12) — на него можно дать ссылку
  const [params, setParams] = useSearchParams()
  const raw = params.get('id')
  const requested: number | 'new' | null = raw === 'new' ? 'new' : raw && Number.isFinite(Number(raw)) ? Number(raw) : null
  const setSelected = (v: number | 'new' | null) => setParams(v === null ? {} : { id: String(v) })

  if (meta.error || list.error) return <ErrorBox error={meta.error ?? list.error} />
  if (!meta.data || !list.data) return <Skeleton className="h-96" />

  const templates = list.data
  const editing = typeof requested === 'number' ? templates.find((t) => t.id === requested) : undefined
  // без выбора (или по устаревшей ссылке) сразу открыт первый шаблон — пустой панели справа не бывает
  const first = meta.data.segments.flatMap((s) => templates.filter((t) => t.segment === s.code))[0]
  const shown = requested === 'new' && canEdit ? null : editing ?? first
  const selected: number | 'new' | null = requested === 'new' && canEdit ? 'new' : shown?.id ?? null
  const audience = (code: string) => meta.data.audiences.find((a) => a.code === code)?.title ?? code

  return (
    <>
      <PageHeader
        title="Шаблоны сообщений"
        subtitle={`${templates.length} ${plural(templates.length, 'шаблон', 'шаблона', 'шаблонов')} · подбираются по поводу и аудитории пациента`}
        action={canEdit && <Button onClick={() => setSelected('new')}><Plus className="size-4" /> Новый шаблон</Button>}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Card className="self-start overflow-hidden lg:col-span-2">
          {meta.data.segments.map((s) => {
            const group = templates.filter((t) => t.segment === s.code)
            return (
              <section key={s.code} className="border-b border-stone-100 last:border-0">
                <div className="flex items-baseline justify-between gap-3 bg-stone-50/60 px-5 py-2 text-xs font-medium text-stone-500">
                  <span>{s.title}</span>
                  <span className="tabular shrink-0 text-stone-400">{group.length}</span>
                </div>
                <ul className="p-1.5">
                  {group.map((t) => (
                    <li key={t.id}>
                      <button onClick={() => setSelected(t.id)} aria-current={selected === t.id}
                        className={clsx('block w-full rounded-xl px-3.5 py-2 text-left transition-colors',
                          selected === t.id ? 'bg-brand-50' : 'hover:bg-stone-50', !t.active && 'opacity-50')}>
                        <span className="flex items-center justify-between gap-2">
                          <span className={clsx('truncate text-sm font-medium', selected === t.id ? 'text-brand-800' : 'text-stone-900')}>{t.title}</span>
                          <Badge>{t.active ? audience(t.audience) : 'выключен'}</Badge>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-stone-500">{preview(t.body)}</span>
                      </button>
                    </li>
                  ))}
                  {group.length === 0 && <li className="px-3.5 py-2 text-[13px] text-amber-700">Нет шаблонов — пациенты с этим поводом останутся без рекомендации</li>}
                </ul>
              </section>
            )
          })}
        </Card>
        <div className="lg:col-span-3">
          {selected === null ? (
            <Card className="p-10 text-center text-sm text-stone-500">Шаблонов пока нет{canEdit ? ' — создайте первый' : ''}</Card>
          ) : (
            <div className="lg:sticky lg:top-8">
              <TemplateEditor key={String(selected)} template={shown ?? null} meta={meta.data} readOnly={!canEdit}
                onSaved={(t) => setSelected(t.id)} onDeleted={() => setSelected(null)} />
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function TemplateEditor({ template, meta, readOnly, onSaved, onDeleted }: {
  template: Template | null; meta: Meta; readOnly: boolean; onSaved: (t: Template) => void; onDeleted: () => void
}) {
  const qc = useQueryClient()
  const body = useRef<HTMLTextAreaElement>(null)
  const [form, setForm] = useState<TemplateInput>(template
    ? { title: template.title, segment: template.segment, audience: template.audience, body: template.body, active: template.active }
    : { title: '', segment: meta.segments[0].code, audience: 'any', body: '', active: true })
  const set = <K extends keyof TemplateInput>(k: K, v: TemplateInput[K]) => setForm((f) => ({ ...f, [k]: v }))

  const refresh = () => {
    for (const key of ['templates', 'recommendations', 'queue', 'segments', 'today', 'next']) {
      qc.invalidateQueries({ queryKey: [key] })
    }
  }
  const save = useMutation({
    mutationFn: () => (template ? api.updateTemplate(template.id, form) : api.createTemplate(form)),
    onSuccess: (t) => { refresh(); onSaved(t) },
  })
  const remove = useMutation({
    mutationFn: () => api.deleteTemplate(template!.id),
    onSuccess: () => { refresh(); onDeleted() },
  })

  const insert = (key: string) => {
    const el = body.current
    const token = `{${key}}`
    const start = el?.selectionStart ?? form.body.length
    const end = el?.selectionEnd ?? form.body.length
    set('body', form.body.slice(0, start) + token + form.body.slice(end))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length) })
  }

  return (
    <Card>
      <CardHeader title={readOnly ? 'Шаблон' : template ? 'Редактирование шаблона' : 'Новый шаблон'} />
      <div className="space-y-4 px-6 pb-6">
        <fieldset disabled={readOnly} className="space-y-4">
          <Field label="Название"><input value={form.title} onChange={(e) => set('title', e.target.value)} className={inputClass} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Повод">
              <select value={form.segment} onChange={(e) => set('segment', e.target.value)} className={inputClass}>
                {meta.segments.map((s) => <option key={s.code} value={s.code}>{s.title}</option>)}
              </select>
            </Field>
            <Field label="Аудитория">
              <select value={form.audience} onChange={(e) => set('audience', e.target.value)} className={inputClass}>
                {meta.audiences.map((a) => <option key={a.code} value={a.code}>{a.title}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Текст">
            <textarea ref={body} value={form.body} onChange={(e) => set('body', e.target.value)} rows={7} className={clsx(inputClass, 'leading-relaxed')} />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {meta.placeholders.map((p) => (
              <button key={p.key} type="button" onClick={() => insert(p.key)} title={p.title}
                className="rounded-lg bg-stone-100 px-2 py-1 font-mono text-xs text-stone-600 hover:bg-brand-50 hover:text-brand-700">
                {`{${p.key}}`}
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-stone-50 p-4">
            <div className="mb-1 text-xs font-medium text-stone-500">Предпросмотр</div>
            <p className="text-[13px] leading-relaxed whitespace-pre-line text-stone-800">{preview(form.body) || '—'}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-stone-700">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} className="size-4 accent-brand-600" />
            Активен — участвует в подборе
          </label>
        </fieldset>
        {readOnly ? <p className="text-xs text-stone-500">Редактировать шаблоны может администратор.</p> : <>
          {(save.error || remove.error) && <p className="text-sm text-rose-600">{(save.error ?? remove.error)?.message}</p>}
          <div className="flex items-center justify-between">
            {template ? (
              <Button variant="danger" onClick={() => confirm('Удалить шаблон?') && remove.mutate()} disabled={remove.isPending}>
                <Trash2 className="size-4" /> Удалить
              </Button>
            ) : <span />}
            <Button onClick={() => save.mutate()} disabled={!form.title.trim() || !form.body.trim() || save.isPending}>
              {save.isPending ? 'Сохраняем…' : 'Сохранить'}
            </Button>
          </div>
        </>}
      </div>
    </Card>
  )
}
