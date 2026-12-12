import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useNextPatient } from '../../lib/useNextPatient'

export function NextPatient({ patientId, variant = 'link' }: { patientId: number; variant?: 'link' | 'button' }) {
  const { next, active, linkTo } = useNextPatient(patientId)
  if (!active) return null
  if (next.isError && !next.data) {
    return variant === 'link' ? (
      <button type="button" className="recall-text-button" onClick={() => void next.refetch()}>Повторить поиск следующего</button>
    ) : null
  }
  if (!next.data) return null
  const to = linkTo(next.data)
  if (!to) {
    return variant === 'link' ? <span className="recall-subtle">Конец списка</span> : null
  }
  return (
    <Link to={to} className={variant === 'button' ? 'ui-button ui-button--secondary recall-next' : 'recall-nav-link recall-nav-next'}>
      Следующий пациент <ArrowRight size={17} aria-hidden="true" />
    </Link>
  )
}
