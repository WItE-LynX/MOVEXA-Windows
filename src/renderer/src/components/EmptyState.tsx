import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { BrandMark } from './Logo'

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  children?: ReactNode
  compact?: boolean
  tone?: 'default' | 'error'
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  compact = false,
  tone = 'default'
}: EmptyStateProps): React.JSX.Element {
  return (
    <div className={`empty-state ${compact ? 'compact' : ''} ${tone === 'error' ? 'error' : ''}`}>
      <div className="empty-art" aria-hidden="true">
        <span className="empty-art-icon">{Icon ? <Icon size={30} /> : <BrandMark size={52} />}</span>
      </div>
      <h3 className="empty-title">{title}</h3>
      {description && <p className="empty-desc">{description}</p>}
      {children && <div className="empty-actions">{children}</div>}
    </div>
  )
}
