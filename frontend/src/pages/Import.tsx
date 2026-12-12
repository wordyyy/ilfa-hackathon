import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileSpreadsheet, Files, Loader2, LockKeyhole, TriangleAlert, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, Card, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { useUser } from '../lib/auth'
import { number } from '../lib/format'
import './secondary.css'

const FORMATS = /\.(xls|xlsx|zip)$/i
const SHOW_SKIPPED = 8

export default function Import() {
  const input = useRef<HTMLInputElement>(null)
  const uploading = useRef(false)
  const dragDepth = useRef(0)
  const [drag, setDrag] = useState(false)
  const [skipped, setSkipped] = useState<string[]>([])
  const [folder, setFolder] = useState(false)
  const canImport = useUser().role === 'admin'
  const qc = useQueryClient()
  const upload = useMutation({
    mutationFn: api.importFiles,
    onSuccess: () => qc.invalidateQueries(),
    onSettled: () => { uploading.current = false },
  })

  const send = (list: FileList | null, folders: string[] = []) => {
    if (!canImport || uploading.current) return
    const all = Array.from(list ?? []).filter((f) => !folders.includes(f.name))
    if (!all.length && !folders.length) return
    setFolder(folders.length > 0)
    const files = all.filter((f) => FORMATS.test(f.name))
    setSkipped(all.filter((f) => !FORMATS.test(f.name)).map((f) => f.name))
    if (files.length) {
      uploading.current = true
      upload.mutate(files)
    } else upload.reset()
  }

  const r = upload.data
  const reportTitle = !r ? '' : r.errors.length === 0 ? 'Загрузка завершена'
    : r.errors.length === r.files ? 'Визиты не загрузились' : 'Визиты загружены частично'

  return (
    <div className="secondary-page">
      <PageHeader title="Загрузка данных" subtitle="Импорт выгрузок визитов из информационной системы клиники." />
      {!canImport ? (
        <Card className="secondary-empty">
          <LockKeyhole aria-hidden="true" size={24} />
          <p>Загрузка доступна администратору</p>
        </Card>
      ) : (
        <>
          <div className="import-workspace">
            <section className="import-drop" aria-labelledby="import-drop-title" data-dragging={drag} aria-busy={upload.isPending}
              onDragEnter={(e) => {
                e.preventDefault()
                if (uploading.current || !e.dataTransfer.types.includes('Files')) return
                dragDepth.current++
                setDrag(true)
              }}
              onDragOver={(e) => {
                e.preventDefault()
                if (e.dataTransfer.types.includes('Files')) e.dataTransfer.dropEffect = uploading.current ? 'none' : 'copy'
              }}
              onDragLeave={() => {
                dragDepth.current = Math.max(0, dragDepth.current - 1)
                if (dragDepth.current === 0) setDrag(false)
              }}
              onDrop={(e) => {
                e.preventDefault()
                dragDepth.current = 0
                setDrag(false)
                const folders = Array.from(e.dataTransfer.items).flatMap((item) => {
                  const entry = item.webkitGetAsEntry?.()
                  return entry?.isDirectory ? [entry.name] : []
                })
                send(e.dataTransfer.files, folders)
              }}>
              <span className="import-drop-icon">
                {upload.isPending ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" size={29} /> : <Upload aria-hidden="true" size={29} />}
              </span>
              <h2 id="import-drop-title">Загрузить выгрузку визитов</h2>
              <p>{upload.isPending ? 'Обрабатываем выгрузки…' : 'Выберите файлы или перетащите их сюда.'}</p>
              <span className="sr-only" role="status">{upload.isPending ? 'Обрабатываем выгрузки…' : reportTitle}</span>
              <Button type="button" disabled={upload.isPending} onClick={() => input.current?.click()}>Выбрать файлы</Button>
              <input ref={input} type="file" multiple accept=".xls,.xlsx,.zip" hidden
                onChange={(e) => { send(e.target.files); e.target.value = '' }} />
            </section>

            <aside className="import-guide" aria-labelledby="import-guide">
              <Files aria-hidden="true" size={22} />
              <h2 id="import-guide">Какие файлы подходят</h2>
              <dl>
                <div><dt>.xls, .xlsx</dt><dd>Отдельные выгрузки визитов</dd></div>
                <div><dt>.zip</dt><dd>Архив с выгрузками Excel</dd></div>
              </dl>
              <p>Если визит уже есть в CRM, повторная загрузка обновит его.</p>
            </aside>
          </div>

          {folder && (
            <div className="import-notice" role="alert">
              <TriangleAlert aria-hidden="true" size={20} />
              <p>Папку целиком загрузить нельзя. Выберите файлы внутри неё или упакуйте папку в zip-архив.</p>
            </div>
          )}

          {skipped.length > 0 && (
            <div className="import-notice" role="alert">
              <TriangleAlert aria-hidden="true" size={20} />
              <div>
                <p>{skipped.length === 1 ? 'Пропущен файл' : `Пропущено файлов: ${number(skipped.length)}`}. Подходят форматы .xls, .xlsx и .zip.</p>
                <p className="import-notice-files">
                  {skipped.slice(0, SHOW_SKIPPED).join(', ')}
                  {skipped.length > SHOW_SKIPPED && ` и ещё ${number(skipped.length - SHOW_SKIPPED)}`}
                </p>
              </div>
            </div>
          )}

          {upload.error && (
            <div className="import-notice import-notice--error" role="alert">
              <TriangleAlert aria-hidden="true" size={20} />
              <div><p>Загрузка не удалась</p><p>{upload.error.message}</p></div>
            </div>
          )}

          {r && (
            <section className="import-report" aria-labelledby="import-report">
              <h2 id="import-report">
                {r.errors.length
                  ? <TriangleAlert aria-hidden="true" size={21} />
                  : <CheckCircle2 className="journal-positive" aria-hidden="true" size={21} />}
                {reportTitle}
              </h2>
              <dl className="import-results">
                <Result label="Файлов проверено" value={r.files} />
                <Result label="Новых визитов" value={r.created} />
                <Result label="Визитов обновлено" value={r.updated} />
                <Result label="Новых пациентов" value={r.new_patients} />
              </dl>
              {r.errors.length > 0 && (
                <div className="import-errors">
                  <h3>Файлы с ошибками · {number(r.errors.length)}</h3>
                  <ul>
                    {r.errors.map((e, i) => (
                      <li key={`${e.file}/${i}`}>
                        <FileSpreadsheet aria-hidden="true" size={17} />
                        <div><strong>{e.file}</strong><p>{e.error}</p></div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

function Result({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{number(value)}</dd>
    </div>
  )
}
