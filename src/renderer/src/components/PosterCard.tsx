import { Link } from 'react-router-dom'
import { Play, Star } from 'lucide-react'
import type { MediaItem } from '@shared/types'
import { typeLabel } from '@shared/util'
import { SmartImage } from './SmartImage'
import { useApp } from '../store/app'

interface PosterCardProps {
  item: MediaItem
  referer?: string
  showProvider?: boolean
  index?: number
}

export function posterLink(item: MediaItem): string {
  const q = new URLSearchParams()
  q.set('url', item.url)
  q.set('title', item.title)
  if (item.cover) q.set('cover', item.cover)
  return `/detail/${encodeURIComponent(item.providerId)}?${q.toString()}`
}

function shortBadge(value?: string): string {
  if (!value) return ''
  const v = value.trim()
  if (!v) return ''
  if (v.length <= 12) return v.toUpperCase()
  return ''
}

export function PosterCard({ item, referer, showProvider = false, index = 0 }: PosterCardProps): React.JSX.Element {
  const progress = useApp((s) => {
    let best: (typeof s.profileData.progress)[number] | null = null
    for (const p of s.profileData.progress) {
      if (p.providerId !== item.providerId || p.url !== item.url) continue
      if (!best || p.updatedAt > best.updatedAt) best = p
    }
    return best
  })

  const pct =
    progress && progress.durationSec > 0
      ? Math.min(100, Math.max(0, (progress.positionSec / progress.durationSec) * 100))
      : 0
  const resume = progress && !progress.completed && pct > 1 && pct < 96
  const finished = progress && progress.completed
  const right = shortBadge(item.quality)

  return (
    <Link
      to={posterLink(item)}
      className="poster-card"
      style={{ animationDelay: `${Math.min(index, 14) * 28}ms` }}
      title={item.title}
    >
      <div className={`poster-art ${resume ? 'has-progress' : ''}`}>
        <SmartImage
          src={item.cover}
          referer={referer}
          alt={item.title}
          fallbackLabel={item.title}
          fallbackMode="poster"
        />
        <div className="poster-shade" />
        <div className="poster-badges">
          {item.score ? (
            <span className="poster-badge rating">
              <Star size={10} fill="currentColor" /> {item.score}
            </span>
          ) : (
            <span />
          )}
          {right && <span className="poster-badge outline">{right}</span>}
        </div>
        {finished && <span className="poster-status">Watched</span>}
        {resume && progress && <span className="poster-status">{`EP ${progress.episodeNumber}`}</span>}
        <span className="poster-play">
          <Play size={20} fill="currentColor" />
        </span>
        {pct > 0 && (
          <div className="poster-progress">
            <div className="poster-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      <div className="poster-info">
        <div className="poster-title">{item.title}</div>
        <div className="poster-meta">
          {showProvider && item.providerName ? item.providerName : typeLabel(item.type)}
          {showProvider && item.type ? ` · ${typeLabel(item.type)}` : ''}
        </div>
      </div>
    </Link>
  )
}
