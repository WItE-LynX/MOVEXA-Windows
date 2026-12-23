import { Play, X } from 'lucide-react'
import type { ProgressEntry } from '@shared/types'
import { formatTime } from '@shared/util'
import { usePlayer } from '../store/player'
import { useApp } from '../store/app'
import { imgUrl } from '../lib/img'
import { SmartImage } from './SmartImage'

export function episodeLabel(entry: { season?: number; episodeNumber: number; episodeTitle?: string }): string {
  const base = entry.season ? `S${entry.season} E${entry.episodeNumber}` : `Episode ${entry.episodeNumber}`
  const title = entry.episodeTitle || ''
  if (title && title.toLowerCase() !== `episode ${entry.episodeNumber}` && title.toLowerCase() !== String(entry.episodeNumber)) {
    return `${base} · ${title}`
  }
  return base
}

interface ContinueCardProps {
  entry: ProgressEntry
  referer?: string
  /** Wide 16:9 Denshi-style card (Home rail) or compact row thumbnail. */
  variant?: 'wide' | 'row'
}

/** Continue-watching card: big 16:9 artwork, progress bar, episode chip and resume on click. */
export function ContinueCard({ entry, referer, variant = 'wide' }: ContinueCardProps): React.JSX.Element {
  const open = usePlayer((s) => s.open)
  const removeProgress = useApp((s) => s.removeProgress)
  const pct = entry.durationSec > 0 ? Math.min(100, (entry.positionSec / entry.durationSec) * 100) : 0
  const remaining = Math.max(0, entry.durationSec - entry.positionSec)
  const bg = imgUrl(entry.cover, referer)

  const play = (): void => {
    open({
      providerId: entry.providerId,
      providerName: entry.providerName,
      mediaUrl: entry.url,
      title: entry.title,
      cover: entry.cover,
      type: entry.type,
      episodeIndex: entry.episodeIndex,
      startAt: entry.completed ? 0 : entry.positionSec
    })
  }

  if (variant === 'row') {
    return (
      <div
        className="cw-row"
        role="button"
        tabIndex={0}
        onClick={play}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            play()
          }
        }}
        title={`Resume ${entry.title}`}
      >
        <div className="cw-row-art">
          <SmartImage src={entry.cover} referer={referer} alt={entry.title} fallbackLabel={entry.title} />
          <span className="cw-play">
            <Play size={18} fill="currentColor" />
          </span>
          <div className="cw-bar">
            <div className="cw-bar-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="cw-info">
          <div className="cw-title">{entry.title}</div>
          <div className="cw-meta">
            <span className="cw-meta-ep">{episodeLabel(entry)}</span>
            <span>{entry.completed ? 'Finished' : `${formatTime(remaining)} left`}</span>
          </div>
        </div>
        <button
          className="cw-remove"
          title="Remove from Continue watching"
          onClick={(e) => {
            e.stopPropagation()
            void removeProgress(entry.id)
          }}
        >
          <X size={15} />
        </button>
      </div>
    )
  }

  return (
    <div
      className="cw-card"
      role="button"
      tabIndex={0}
      onClick={play}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          play()
        }
      }}
      title={`Resume ${entry.title}`}
    >
      <div className="cw-art">
        {bg && <div className="cw-bg" style={{ backgroundImage: `url("${bg}")` }} />}
        <div className="cw-shade" />
        <SmartImage src={entry.cover} referer={referer} alt={entry.title} fallbackLabel={entry.title} />
        <span className="cw-play">
          <Play size={22} fill="currentColor" />
        </span>
        <span className="cw-remaining">{formatTime(remaining)} left</span>
        <button
          className="cw-remove"
          title="Remove from Continue watching"
          onClick={(e) => {
            e.stopPropagation()
            void removeProgress(entry.id)
          }}
        >
          <X size={15} />
        </button>
        <span className="cw-ep-chip">{`E${entry.episodeNumber}`}</span>
        <div className="cw-bar">
          <div className="cw-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="cw-info">
        <div className="cw-title">{entry.title}</div>
        <div className="cw-meta">
          <span className="cw-meta-ep">{episodeLabel(entry)}</span>
          <span>{entry.providerName}</span>
        </div>
      </div>
    </div>
  )
}
