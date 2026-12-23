import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Bookmark,
  Check,
  CircleCheck,
  Clock,
  History as HistoryIcon,
  Play,
  RotateCcw,
  Search as SearchIcon,
  Trash2,
  X
} from 'lucide-react'
import type { HistoryEntry, LibraryEntry, MediaItem, ProgressEntry } from '@shared/types'
import { formatTime, timeAgo, typeLabel } from '@shared/util'
import { useApp } from '../store/app'
import { usePlayer } from '../store/player'
import { providerReferer } from '../lib/img'
import { PosterCard, posterLink } from '../components/PosterCard'
import { SmartImage } from '../components/SmartImage'
import { EmptyState } from '../components/EmptyState'
import { Modal } from '../components/Modal'
import { Segmented } from '../components/controls'
import { Avatar } from '../components/Avatar'

type Tab = 'list' | 'continue' | 'history'

function toMediaItem(e: LibraryEntry): MediaItem {
  return {
    key: e.id,
    providerId: e.providerId,
    providerName: e.providerName,
    title: e.title,
    url: e.url,
    cover: e.cover,
    type: e.type
  }
}

function episodeLabel(entry: { season?: number; episodeNumber: number; episodeTitle: string }): string {
  const base = entry.season ? `S${entry.season} E${entry.episodeNumber}` : `Episode ${entry.episodeNumber}`
  if (entry.episodeTitle && entry.episodeTitle.toLowerCase() !== `episode ${entry.episodeNumber}`) {
    return `${base} · ${entry.episodeTitle}`
  }
  return base
}

export function Library(): React.JSX.Element {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const tab: Tab = tabParam === 'continue' || tabParam === 'history' ? tabParam : 'list'
  const [confirmClear, setConfirmClear] = useState(false)

  const library = useApp((s) => s.profileData.library)
  const progress = useApp((s) => s.profileData.progress)
  const history = useApp((s) => s.profileData.history)
  const profile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? s.profiles[0])
  const installed = useApp((s) => s.installed)
  const removeLibrary = useApp((s) => s.removeLibrary)
  const removeProgress = useApp((s) => s.removeProgress)
  const toggleProgressCompleted = useApp((s) => s.toggleProgressCompleted)
  const removeHistory = useApp((s) => s.removeHistory)
  const clearLibrary = useApp((s) => s.clearLibrary)
  const clearProgress = useApp((s) => s.clearProgress)
  const clearHistory = useApp((s) => s.clearHistory)
  const openPlayer = usePlayer((s) => s.open)

  const domainById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const p of installed) map[p.id] = p.domain
    return map
  }, [installed])
  const refererFor = (providerId: string): string | undefined => providerReferer(domainById[providerId])

  const continueList = useMemo(() => [...progress].sort((a, b) => b.updatedAt - a.updatedAt), [progress])
  const historyList = useMemo(() => [...history].sort((a, b) => b.watchedAt - a.watchedAt), [history])

  const setTab = (next: Tab): void => {
    if (next === 'list') setParams({}, { replace: true })
    else setParams({ tab: next }, { replace: true })
  }

  const counts: Record<Tab, number> = {
    list: library.length,
    continue: continueList.length,
    history: historyList.length
  }

  const resumeEntry = (entry: ProgressEntry, fromStart = false): void => {
    openPlayer({
      providerId: entry.providerId,
      providerName: entry.providerName,
      mediaUrl: entry.url,
      title: entry.title,
      cover: entry.cover,
      type: entry.type,
      episodeIndex: entry.episodeIndex,
      startAt: fromStart || entry.completed ? 0 : entry.positionSec
    })
  }

  const confirmClearNow = (): void => {
    if (tab === 'list') void clearLibrary()
    else if (tab === 'continue') void clearProgress()
    else void clearHistory()
    setConfirmClear(false)
  }

  const clearLabel =
    tab === 'list' ? 'Clear My List' : tab === 'continue' ? 'Clear Continue Watching' : 'Clear watch history'
  const clearTitle =
    tab === 'list' ? 'Clear My List?' : tab === 'continue' ? 'Clear Continue Watching?' : 'Clear watch history?'
  const clearCopy =
    tab === 'list'
      ? 'Every saved title in My List will be removed from this profile. Your watch progress and history stay untouched.'
      : tab === 'continue'
        ? 'All in-progress episodes for this profile will be forgotten. Titles in My List and your history stay untouched.'
        : 'Every watched episode entry will be removed from this profile. Your My List and saved progress stay untouched.'

  return (
    <div className="screen library-screen">
      <div className="library-head">
        <span className="library-head-avatar">
          {profile ? (
            <Avatar avatar={profile.avatar} name={profile.name} size={60} />
          ) : (
            <Bookmark size={26} />
          )}
        </span>
        <div className="library-head-text">
          <div className="lib-overline">MOVEXA LIST</div>
          <h1 className="lib-title">{profile ? `${profile.name}'s List` : 'My List'}</h1>
          <p className="lib-sub">
            Your saved titles, in-progress episodes and watch history — stored locally on this PC.
          </p>
        </div>
        <div className="library-head-side">
          {counts[tab] > 0 && (
            <button className="btn btn-glass btn-sm btn-danger-ghost" onClick={() => setConfirmClear(true)}>
              <Trash2 size={15} /> {clearLabel}
            </button>
          )}
        </div>
      </div>

      <div className="library-tabs">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'list',
              label: `My List · ${counts.list}`,
              icon: <Bookmark size={15} />
            },
            {
              value: 'continue',
              label: `Continue · ${counts.continue}`,
              icon: <Clock size={15} />
            },
            {
              value: 'history',
              label: `History · ${counts.history}`,
              icon: <HistoryIcon size={15} />
            }
          ]}
        />
      </div>

      {tab === 'list' &&
        (library.length === 0 ? (
          <EmptyState
            icon={Bookmark}
            title="Your list is a blank canvas"
            description="Tap “My List” on any title to keep it here. Saved titles are stored per profile, so everyone gets their own shelf."
          >
            <Link to="/home" className="btn btn-primary">
              Browse Home
            </Link>
            <Link to="/search" className="btn btn-glass">
              <SearchIcon size={16} /> Find something to watch
            </Link>
          </EmptyState>
        ) : (
          <div className="poster-grid lib-grid">
            {library.map((entry, i) => (
              <div className="lib-item" key={entry.id}>
                <PosterCard item={toMediaItem(entry)} referer={refererFor(entry.providerId)} index={i} />
                <button
                  className="lib-remove"
                  title="Remove from My List"
                  onClick={() => void removeLibrary(entry.id)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        ))}

      {tab === 'continue' &&
        (continueList.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="Nothing in progress"
            description="Start watching any episode and MOVEXA will remember exactly where you stopped — even after you close the app."
          >
            <Link to="/home" className="btn btn-primary">
              Find something to watch
            </Link>
          </EmptyState>
        ) : (
          <div className="continue-list">
            {continueList.map((entry) => {
              const pct = entry.durationSec > 0 ? Math.min(100, (entry.positionSec / entry.durationSec) * 100) : 0
              const remaining = Math.max(0, entry.durationSec - entry.positionSec)
              const target = posterLink({
                key: entry.providerId,
                providerId: entry.providerId,
                providerName: entry.providerName,
                title: entry.title,
                url: entry.url,
                cover: entry.cover,
                type: entry.type
              })
              return (
                <div className={`continue-row ${entry.completed ? 'is-completed' : ''}`} key={entry.id}>
                  <Link to={target} className="continue-thumb" title={entry.title}>
                    <SmartImage
                      src={entry.cover}
                      referer={refererFor(entry.providerId)}
                      alt={entry.title}
                      fallbackLabel={entry.title}
                    />
                  </Link>
                  <div className="continue-info">
                    <div className="continue-topline">
                      <span className="provider-pill">{entry.providerName}</span>
                      {entry.completed ? (
                        <span className="pill pill-success">
                          <CircleCheck size={12} /> Completed
                        </span>
                      ) : (
                        <span className="pill">{Math.round(pct)}%</span>
                      )}
                    </div>
                    <Link to={target} className="continue-title">
                      {entry.title}
                    </Link>
                    <div className="continue-ep">{episodeLabel(entry)}</div>
                    <div className="continue-bar">
                      <div className="continue-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="continue-times">
                      <span>{formatTime(entry.positionSec)}</span>
                      <span>
                        {entry.completed
                          ? `Finished · ${timeAgo(entry.updatedAt)}`
                          : `${formatTime(remaining)} left · ${timeAgo(entry.updatedAt)}`}
                      </span>
                      <span>{entry.durationSec > 0 ? formatTime(entry.durationSec) : ''}</span>
                    </div>
                  </div>
                  <div className="continue-actions">
                    <button className="btn btn-primary btn-sm" onClick={() => resumeEntry(entry, entry.completed)}>
                      {entry.completed ? (
                        <>
                          <RotateCcw size={15} /> Replay
                        </>
                      ) : (
                        <>
                          <Play size={15} fill="currentColor" /> Resume
                        </>
                      )}
                    </button>
                    {!entry.completed && (
                      <button
                        className="btn btn-glass btn-sm"
                        onClick={() => void toggleProgressCompleted(entry.id, true)}
                        title="Mark as watched"
                      >
                        <Check size={15} /> Watched
                      </button>
                    )}
                    <button
                      className="icon-btn danger-hover"
                      title="Remove from Continue Watching"
                      onClick={() => void removeProgress(entry.id)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ))}

      {tab === 'history' &&
        (historyList.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title="No watch history yet"
            description="Episodes you start playing appear here with the time you watched them. Turn on Incognito in Settings to watch without leaving a trace."
          >
            <Link to="/home" className="btn btn-primary">
              Browse Home
            </Link>
          </EmptyState>
        ) : (
          <div className="history-list">
            {historyList.map((entry: HistoryEntry) => {
              const pct = entry.durationSec > 0 ? Math.min(100, (entry.positionSec / entry.durationSec) * 100) : 0
              const target = posterLink({
                key: entry.id,
                providerId: entry.providerId,
                providerName: entry.providerName,
                title: entry.title,
                url: entry.url,
                cover: entry.cover,
                type: entry.type
              })
              return (
                <div className="history-row" key={entry.id}>
                  <Link to={target} className="history-thumb" title={entry.title}>
                    <SmartImage
                      src={entry.cover}
                      referer={refererFor(entry.providerId)}
                      alt={entry.title}
                      fallbackLabel={entry.title}
                    />
                  </Link>
                  <div className="history-info">
                    <Link to={target} className="history-title">
                      {entry.title}
                    </Link>
                    <div className="history-sub">
                      {episodeLabel(entry)}
                      {entry.type ? ` · ${typeLabel(entry.type)}` : ''}
                    </div>
                    <div className="history-meta">
                      <span className="provider-pill">{entry.providerName}</span>
                      <span>{timeAgo(entry.watchedAt)}</span>
                      {entry.completed ? (
                        <span className="history-done">
                          <CircleCheck size={13} /> Finished
                        </span>
                      ) : entry.positionSec > 0 && entry.durationSec > 0 ? (
                        <span>
                          {formatTime(entry.positionSec)} · {Math.round(pct)}%
                        </span>
                      ) : (
                        <span>Started</span>
                      )}
                    </div>
                  </div>
                  <div className="history-actions">
                    <button className="btn btn-glass btn-sm" onClick={() => navigate(target)}>
                      Details
                    </button>
                    <button
                      className="icon-btn danger-hover"
                      title="Remove from history"
                      onClick={() => void removeHistory(entry.id)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ))}

      {confirmClear && (
        <Modal
          title={clearTitle}
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <button className="btn btn-glass" onClick={() => setConfirmClear(false)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={confirmClearNow}>
                <Trash2 size={15} /> Yes, clear
              </button>
            </>
          }
        >
          <p className="modal-text">{clearCopy}</p>
        </Modal>
      )}
    </div>
  )
}
