import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Skeleton } from '../ui'

export function ReportHeader({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <header className="report-panel-header">
      <h2 id={id}>{title}</h2>
      {children && <p>{children}</p>}
    </header>
  )
}

export function ReportLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="report-loading">
      <Skeleton className="h-28" />
      <Skeleton className="h-80" />
    </div>
  )
}

export function ReportLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="report-link" to={to}>{children}<ArrowRight size={16} aria-hidden="true" /></Link>
}

export function ReportBar({ value, max = 1, color, signed = false }: { value: number; max?: number; color?: string; signed?: boolean }) {
  const size = max > 0 ? Math.min(1, Math.abs(value) / max) * (signed ? 50 : 100) : 0
  return (
    <span className={signed ? 'report-bar report-bar-signed' : 'report-bar'} aria-hidden="true">
      <i style={{
        width: `${size}%`,
        insetInlineStart: signed ? `${50 - (value < 0 ? size : 0)}%` : 0,
        background: value < 0 ? 'var(--series-danger)' : color,
      }} />
    </span>
  )
}
