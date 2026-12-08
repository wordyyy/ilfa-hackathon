import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { CheckCircle2, FileSpreadsheet, Loader2, TriangleAlert, UploadCloud } from 'lucide-react'
import { useRef, useState } from 'react'
import { Card, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { number } from '../lib/format'

const FORMATS = /\.(xls|xlsx|zip)$/i
const SHOW_SKIPPED = 8

export default function Import() {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const [folder, setFolder] = useState(false)
  const qc = useQueryClient()
  const upload = useMutation({
    mutationFn: api.importFiles,
    onSuccess: () => qc.invalidateQueries(),
  })

  // Папка при перетаскивании приходит как один «файл» без содержимого — её называем отдельно, а не «не тот формат»
  const send = (list: FileList | null, folders: string[] = []) => {
    const all = Array.from(list ?? []).filter((f) => !folders.includes(f.name))
    if (!all.length && !folders.length) return
    setFolder(folders.length > 0)
    const files = all.filter((f) => FORMATS.test(f.name))
    setSkipped(all.filter((f) => !FORMATS.test(f.name)).map((f) => f.name))
    if (files.length) upload.mutate(files)
    else upload.reset()  // прошлый итог не должен выглядеть как результат этой загрузки
  }

  const r = upload.data

  return (
    <>
      <PageHeader
        title="Загрузка данных"
        subtitle="Выгрузки визитов из информационной системы клиники: отдельные .xls / .xlsx или zip-архив"
      />

      <Card>
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            const folders = Array.from(e.dataTransfer.items).map((i) => i.webkitGetAsEntry?.())
              .filter((entry) => entry?.isDirectory).map((entry) => entry!.name)
            send(e.dataTransfer.files, folders)
          }}
          onClick={() => input.current?.click()}
          className={clsx(
            'm-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors',
            drag ? 'border-brand-500 bg-brand-50/60' : 'border-stone-200 hover:border-brand-500/60 hover:bg-stone-50/60',
          )}
        >
          {upload.isPending ? (
            <Loader2 className="size-10 animate-spin text-brand-600" />
          ) : (
            <span className="grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
              <UploadCloud className="size-7" />
            </span>
          )}
          <div className="mt-4 text-base font-medium text-stone-900">
            {upload.isPending ? 'Разбираем карточки…' : 'Перетащите файлы сюда или нажмите, чтобы выбрать'}
          </div>
          <div className="mt-1 text-sm text-stone-500">
            Повторная загрузка тех же визитов безопасна — они обновятся, а не задвоятся
          </div>
          <input ref={input} type="file" multiple accept=".xls,.xlsx,.zip" hidden
            onChange={(e) => { send(e.target.files); e.target.value = '' }} />
        </div>
      </Card>

      {folder && (
        <Card className="mt-4 border-amber-200 bg-amber-50/60 p-5 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4 shrink-0" />
            Папку целиком загрузить нельзя — откройте её и выберите файлы или упакуйте папку в zip-архив.
          </div>
        </Card>
      )}

      {skipped.length > 0 && (
        <Card className="mt-4 border-amber-200 bg-amber-50/60 p-5 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <TriangleAlert className="size-4 shrink-0" />
            {skipped.length === 1 ? 'Файл пропущен' : `Пропущено файлов: ${number(skipped.length)}`} — не тот формат.
            Подходят .xls, .xlsx и zip-архивы с ними.
          </div>
          <div className="mt-2 text-[13px] text-amber-800">
            {skipped.slice(0, SHOW_SKIPPED).join(', ')}
            {skipped.length > SHOW_SKIPPED && ` и ещё ${number(skipped.length - SHOW_SKIPPED)}`}
          </div>
        </Card>
      )}

      {upload.error && (
        <Card className="mt-4 border-rose-200 bg-rose-50/60 p-5 text-sm text-rose-800">{upload.error.message}</Card>
      )}

      {r && (
        <Card className="mt-4 p-6">
          <div className="flex items-center gap-2 font-medium text-stone-900">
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
              <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-[13px] text-stone-600">
                {r.errors.map((e) => (
                  <li key={e.file} className="flex gap-2">
                    <FileSpreadsheet className="size-4 shrink-0 text-stone-400" /> {e.file} — {e.error}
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
    <div className="rounded-xl bg-stone-50 p-4">
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className="tabular mt-1 text-xl font-semibold text-stone-900">{number(value)}</div>
    </div>
  )
}
