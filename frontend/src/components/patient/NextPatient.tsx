import { useQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../lib/api'
import { cardUrl } from '../../lib/rowLink'
import { buttonClass } from '../../lib/ui'

/** Фильтры очереди, из которой пришли в карточку (`?from=/queue?seg=…`), или null, если пришли не из очереди. */
function queueFilters(from: string | null) {
  if (!from || !from.startsWith('/queue')) return null
  const params = new URLSearchParams(from.split('?')[1] ?? '')
  return { segment: params.get('seg'), q: params.get('q'), ready: params.get('ready') === '1' }
}

/** «Следующий пациент →» по той же очереди и тем же фильтрам; пропуск без действия тоже допустим. */
export function NextPatient({ patientId, variant = 'link' }: { patientId: number; variant?: 'link' | 'button' }) {
  const [search] = useSearchParams()
  const from = search.get('from')
  const filters = queueFilters(from)
  const next = useQuery({
    queryKey: ['next', patientId, from],
    queryFn: () => api.nextPatient({ after: patientId, ...filters }),
    enabled: filters !== null,
  })
  if (!filters || !next.data) return null
  if (next.data.patient_id === null) {
    return <span className="text-[13px] text-stone-500">Это последний пациент в списке</span>
  }
  const to = cardUrl(next.data.patient_id, from!)
  return variant === 'button' ? (
    <Link to={to} className={buttonClass('secondary', 'md', 'w-full')}>
      Следующий пациент <ArrowRight className="size-4" />
    </Link>
  ) : (
    <Link to={to} className={buttonClass('secondary', 'sm')}>
      Следующий пациент <ArrowRight className="size-4" />
    </Link>
  )
}
