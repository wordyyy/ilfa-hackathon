import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LockKeyhole, Phone, ShieldCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, type PatientCard } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { Button, Field } from '../ui'

export function ContactCard({ patient }: { patient: PatientCard }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [phone, setPhone] = useState(patient.phone ?? '')
  const [consent, setConsent] = useState(patient.marketing_consent)
  const [note, setNote] = useState(patient.note ?? '')
  const saving = useRef(false)
  const details = useRef<HTMLDetailsElement>(null)
  const toggle = useRef<HTMLElement>(null)
  const save = useMutation({
    mutationFn: () => api.updatePatient(patient.id, { phone, marketing_consent: consent, note }),
    onSettled: () => { saving.current = false },
    onSuccess: (data) => {
      qc.setQueryData(['patient', String(patient.id)], data)
      setPhone(data.phone ?? '')
      setConsent(data.marketing_consent)
      setNote(data.note ?? '')
      if (details.current?.contains(document.activeElement)) toggle.current?.focus()
      if (details.current) details.current.open = false
      for (const key of ['queue', 'patients', 'next', 'today', 'segment-catalog', 'segment-patients']) {
        void qc.invalidateQueries({ queryKey: [key] })
      }
      toast('Контакты сохранены')
    },
  })
  const dirty = phone !== (patient.phone ?? '') || consent !== patient.marketing_consent || note !== (patient.note ?? '')
  const ConsentIcon = patient.marketing_consent ? ShieldCheck : LockKeyhole

  return (
    <section className="recall-contact" id="patient-contacts" tabIndex={-1} aria-labelledby="recall-contact-heading">
      <h3 id="recall-contact-heading">Контакты и согласие</h3>
      <div className="recall-contact-points">
        <p className="recall-contact-phone">
          <Phone size={15} aria-hidden="true" />
          {patient.phone && patient.marketing_consent ? (
            <a href={`tel:${patient.phone}`}>{patient.phone}</a>
          ) : patient.phone ?? 'Телефон не указан'}
        </p>
        <p className="recall-contact-status" data-restricted={!patient.marketing_consent}>
          <ConsentIcon size={16} aria-hidden="true" />{patient.marketing_consent ? 'Согласие на сообщения есть' : 'Нет согласия на сообщения'}
        </p>
      </div>
      {patient.note && <p className="recall-contact-note">{patient.note}</p>}
      <details className="recall-contact-edit" ref={details}>
        <summary ref={toggle}>Изменить контакты и заметку <ChevronDown size={16} aria-hidden="true" /></summary>
        <form className="recall-contact-form" onSubmit={(event) => {
          event.preventDefault()
          if (!dirty || saving.current) return
          saving.current = true
          save.mutate()
        }}>
          <Field label="Телефон">
            <input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+7 900 000-00-00"
              className="ui-input" inputMode="tel" disabled={save.isPending} />
          </Field>
          <label className="recall-consent-field">
            <input type="checkbox" checked={consent} disabled={save.isPending} onChange={(event) => setConsent(event.target.checked)} />
            Согласие на информационные сообщения
          </label>
          <Field label="Заметка">
            <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} className="ui-input" disabled={save.isPending} />
          </Field>
          {save.error && <p role="alert" className="recall-error">{save.error.message}</p>}
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? 'Сохраняем…' : 'Сохранить контакты'}
          </Button>
        </form>
      </details>
    </section>
  )
}
