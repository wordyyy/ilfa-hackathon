import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { api } from './api'
import { queueCardUrl, queueOrder } from './recall'

export function useNextPatient(patientId: number) {
  const [search] = useSearchParams()
  const from = search.get('from') ?? ''
  const [path, query] = from.split('?')
  const params = new URLSearchParams(query)
  const sort = queueOrder(params.get('sort'))
  const position = search.get('position')
  const active = path === '/queue'
  const next = useQuery({
    queryKey: ['next', patientId, from, position],
    queryFn: () => api.nextPatient({
      after: patientId, segment: params.get('seg'), q: params.get('q'), sort,
      ready: ['1', 'true'].includes(params.get('ready') ?? ''),
      restricted: ['1', 'true'].includes(params.get('restricted') ?? ''),
      anchor_set: sort !== 'priority' && position !== null,
      after_due_date: sort === 'deadline' && position !== '-' ? position : null,
      after_last_contact_at: sort === 'last_contact' && position !== '-' ? position : null,
    }),
    enabled: active,
  })
  const linkTo = (candidate: NonNullable<typeof next.data>) => candidate.patient_id === null ? null
    : queueCardUrl(candidate.patient_id, from, sort, candidate.order_anchor)
  return { next, active, linkTo }
}
