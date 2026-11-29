import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { CheckCircle2, FileSpreadsheet, Loader2, UploadCloud } from 'lucide-react'
import { useRef, useState } from 'react'
import { Card, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { number } from '../lib/format'

export default function Import() {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const qc = useQueryClient()
  const upload = useMutation({
    mutationFn: api.importFiles,
    onSuccess: () => qc.invalidateQueries(),
  })

  const send = (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => /\.(xls|zip)$/i.test(f.name))
    if (files.length) upload.mutate(files)
  }

  const r = upload.data

  return (
    <>
      <PageHeader
        title="Загрузка данных"
        subtitle="Выгрузки визитов из информационной системы клиники: отдельные .xls или zip-архив"
      />

      <Card>
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files) }}
          onClick={() => input.current?.click()}
          className={clsx(
            'm-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors',
            drag ? 'border-brand-500 bg-brand-50/60' : 'border-slate-200 hover:border-brand-500/60 hover:bg-slate-50/60',
          )}
        >
          {upload.isPending ? (
            <Loader2 className="size-10 animate-spin text-brand-600" />
          ) : (
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <UploadCloud className="size-7" />
            </span>
          )}
          <div className="mt-4 text-base font-medium text-slate-900">
            {upload.isPending ? 'Разбираем карточки…' : 'Перетащите файлы сюда или нажмите, чтобы выбрать'}
          </div>
          <div className="mt-1 text-sm text-slate-500">
            Повторная загрузка тех же визитов безопасна — они обновятся, а не задвоятся
          </div>
          <input ref={input} type="file" multiple accept=".xls,.zip" hidden onChange={(e) => send(e.target.files)} />
        </div>
      </Card>

      {upload.error && (
        <Card className="mt-4 border-rose-200 bg-rose-50/60 p-5 text-sm text-rose-800">{upload.error.message}</Card>
      )}

      {r && (
        <Card className="mt-4 p-6">
          <div className="flex items-center gap-2 font-medium text-slate-900">
            <CheckCircle2 className="size-5 text-emerald-600" /> Загрузка завершена
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Result label="Файлов обработано" value={r.files} />
            <Result label="Новых визитов" value={r.created} />
            <Result label="Обновлено" value={r.updated} />
            <Result label="Новых пациентов" value={r.new_patients} />
          </div>
          {r.errors.length > 0 && (
            <div className="mt-5">
              <div className="text-sm font-medium text-rose-700">Не удалось разобрать: {r.errors.length}</div>
              <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-[13px] text-slate-600">
                {r.errors.map((e) => (
                  <li key={e.file} className="flex gap-2">
                    <FileSpreadsheet className="size-4 shrink-0 text-slate-400" /> {e.file} — {e.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </>
  )
}

function Result({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="tabular mt-1 text-xl font-semibold text-slate-900">{number(value)}</div>
    </div>
  )
}
