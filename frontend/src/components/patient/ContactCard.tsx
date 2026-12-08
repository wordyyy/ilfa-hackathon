import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, type PatientCard } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { Button, Card, CardHeader, Field, inputClass } from '../ui'
import { MessengerLinks } from './MessengerLinks'

export function ContactCard({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [phone, setPhone] = useState(patient.phone ?? '')
  const [consent, setConsent] = useState(patient.marketing_consent)
  const [note, setNote] = useState(patient.note ?? '')
  const save = useMutation({
    mutationFn: () => api.updatePatient(patient.id, { phone, marketing_consent: consent, note }),
    onSuccess: (data) => {
      qc.setQueryData(['patient', String(patient.id)], data)
      setPhone(data.phone ?? '')
      qc.invalidateQueries({ queryKey: ['queue'] })
      qc.invalidateQueries({ queryKey: ['patients'] })
      qc.invalidateQueries({ queryKey: ['next'] })
      qc.invalidateQueries({ queryKey: ['today'] })
      // телефон и согласие меняют «можно написать» в сегментах и пометки в их списках
      qc.invalidateQueries({ queryKey: ['segment-catalog'] })
      qc.invalidateQueries({ queryKey: ['segment-patients'] })
      toast('Контакты сохранены')
    },
  })
  const dirty = phone !== (patient.phone ?? '') || consent !== patient.marketing_consent || note !== (patient.note ?? '')

  return (
    <Card>
      <CardHeader title="Контакты" hint="В выгрузках телефонов нет — заполняет менеджер" />
      <div className="space-y-3 px-6 pb-5">
        <Field label="Телефон">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 900 000-00-00" className={inputClass} inputMode="tel" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="size-4 accent-brand-600" />
          Согласие на информационные сообщения
        </label>
        <Field label="Заметка">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={inputClass} placeholder="Например: удобно звонить после 18:00" />
        </Field>
        {save.error && <p className="text-xs text-rose-600">{save.error.message}</p>}
        <Button variant="secondary" className="w-full" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить'}
        </Button>
        <MessengerLinks patient={patient} />
      </div>
    </Card>
  )
}
