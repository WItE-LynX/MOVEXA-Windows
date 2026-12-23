import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Bookmark,
  BookmarkCheck,
  Calendar,
  ChevronLeft,
  CircleAlert,
  Clock,
  Film,
  Layers,
  ListVideo,
  Loader2,
  Play,
  RefreshCw,
  Search as SearchIcon,
  Star,
  Zap
} from 'lucide-react'
import type { Episode, MediaDetail } from '@shared/types'
import { formatTime, mediaKey, typeLabel } from '@shared/util'
import { useApp } from '../store/app'
import { usePlayer } from '../store/player'
import { getCachedDetail, latestProgressFor, progressForEpisode, putCachedDetail } from '../lib/cache'
import { imgUrl, providerReferer } from '../lib/img'
import { isProviderFluff, useMetadata } from '../lib/metadata'
import { SmartImage } from '../components/SmartImage'
import { EmptyState } from '../components/EmptyState'

function episodeProgressPct(pos: number, dur: number): number {
  if (!dur || dur <= 0) return 0
  return Math.min(100, Math.max(0, (pos / dur) * 100))
}

function formatRuntime(min: number): string {
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

function formatVotes(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
  return String(n)
}

export function Detail(): React.JSX.Element {
  const navigate = useNavigate()
  const { providerId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const urlParam = params.get('url') || ''
  const titleParam = params.get('title') || ''
  const coverParam = params.get('cover') || ''
  const playParam = params.get('play') === '1'
  const mediaUrl = urlParam || titleParam

  const [detail, setDetail] = useState<MediaDetail | null>(() => getCachedDetail(providerId, mediaUrl))
  const [loading, setLoading] = useState(!getCachedDetail(providerId, mediaUrl))
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const [seasonFilter, setSeasonFilter] = useState<number | 'all'>('all')
  const [epQuery, setEpQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [logoFailed, setLogoFailed] = useState('')
  const autoPlayedRef = useRef(false)
  const autoPlayKeyRef = useRef('')

  const installed = useApp((s) => s.installed)
  const progress = useApp((s) => s.profileData.progress)
  const library = useApp((s) => s.profileData.library)
  const settings = useApp((s) => s.settings)
  const toggleLibrary = useApp((s) => s.toggleLibrary)
  const openPlayer = usePlayer((s) => s.open)

  const referer = useMemo(
    () => providerReferer(installed.find((p) => p.id === providerId)?.domain),
    [installed, providerId]
  )

  useEffect(() => {
    const cached = getCachedDetail(providerId, mediaUrl)
    setDetail(cached)
    setSeasonFilter('all')
    setEpQuery('')
    setExpanded(false)
    setError(null)
    if (!mediaUrl) {
      setLoading(false)
      setError('This title link is missing a URL.')
      return
    }
    if (!cached) setLoading(true)
    else setRefreshing(true)
    let alive = true
    window.movexa.sources
      .detail(providerId, mediaUrl)
      .then((d) => {
        if (!alive) return
        putCachedDetail(d)
        setDetail(d)
        setLoading(false)
        setRefreshing(false)
        setError(null)
      })
      .catch((err) => {
        if (!alive) return
        setLoading(false)
        setRefreshing(false)
        const message = err instanceof Error ? err.message : String(err)
        if (!cached) setError(message)
      })
    return () => {
      alive = false
    }
  }, [providerId, mediaUrl, nonce])

  const episodes = detail?.episodes ?? []
  const displayTitle = detail?.title || titleParam || 'Untitled'
  const displayCover = detail?.cover || coverParam || undefined

  const metaInput = useMemo(
    () =>
      detail
        ? {
            providerId,
            providerName: detail.providerName,
            type: detail.type,
            title: detail.title || titleParam,
            year: detail.year,
            url: mediaUrl
          }
        : null,
    [detail, providerId, titleParam, mediaUrl]
  )
  const meta = useMetadata(metaInput)
  const displayYear = detail?.year || meta?.year
  const backdropUrl = meta?.backdrop
    ? imgUrl(meta.backdrop)
    : displayCover
      ? imgUrl(displayCover, referer)
      : ''
  const posterUrl = displayCover || meta?.poster || undefined
  const providerSynopsisRaw = (detail?.description || '').trim()
  const providerSynopsis = isProviderFluff(providerSynopsisRaw) ? '' : providerSynopsisRaw
  const synopsis =
    meta?.overview && providerSynopsis.length < 60
      ? meta.overview
      : providerSynopsis || meta?.overview || ''
  const showLogo = Boolean(meta?.logo) && logoFailed !== meta?.logo

  const seasons = useMemo(() => {
    const set = new Set<number>()
    for (const ep of episodes) if (typeof ep.season === 'number') set.add(ep.season)
    return [...set].sort((a, b) => a - b)
  }, [episodes])

  const filteredEpisodes = useMemo(() => {
    const q = epQuery.trim().toLowerCase()
    return episodes.filter((ep) => {
      if (seasonFilter !== 'all' && ep.season !== seasonFilter) return false
      if (!q) return true
      return (
        ep.title.toLowerCase().includes(q) ||
        String(ep.number).includes(q) ||
        `episode ${ep.number}`.includes(q) ||
        `e${ep.number}` === q
      )
    })
  }, [episodes, seasonFilter, epQuery])

  const latest = useMemo(
    () => latestProgressFor(progress, providerId, mediaUrl),
    [progress, providerId, mediaUrl]
  )
  const resumable =
    latest && !latest.completed && latest.positionSec > 5 && (!latest.durationSec || latest.positionSec < latest.durationSec - 10)
      ? latest
      : null

  const inList = library.some((e) => e.id === mediaKey(providerId, mediaUrl))

  const playEpisode = (ep: Episode, startAt?: number): void => {
    openPlayer({
      providerId,
      providerName: detail?.providerName,
      mediaUrl,
      title: displayTitle,
      cover: displayCover,
      type: detail?.type,
      episodeIndex: ep.index,
      startAt
    })
  }

  const resumeFor = (ep: Episode): number | undefined => {
    if (!settings.resumeOnPlay) return undefined
    const pe = progressForEpisode(progress, providerId, mediaUrl, ep.index)
    if (!pe || pe.completed || pe.positionSec <= 5) return undefined
    if (pe.durationSec > 0 && pe.positionSec >= pe.durationSec - 10) return undefined
    return pe.positionSec
  }

  const playEpisodeWithResume = (ep: Episode): void => {
    playEpisode(ep, resumeFor(ep) ?? 0)
  }

  const playPrimary = (): void => {
    if (episodes.length === 0) return
    if (resumable) {
      const ep =
        episodes.find((e) => e.index === resumable.episodeIndex) ??
        episodes.find((e) => e.number === resumable.episodeNumber) ??
        episodes[0]
      playEpisode(ep, resumable.positionSec)
      return
    }
    playEpisode(episodes[0], 0)
  }

  // Auto-play when arriving from a "Watch now" call-to-action.
  useEffect(() => {
    if (!playParam || !detail || episodes.length === 0) return
    const key = `${providerId}:${mediaUrl}`
    if (autoPlayedRef.current && autoPlayKeyRef.current === key) return
    autoPlayedRef.current = true
    autoPlayKeyRef.current = key
    const latestNow = latestProgressFor(useApp.getState().profileData.progress, providerId, mediaUrl)
    const settingsNow = useApp.getState().settings
    let ep = episodes[0]
    let startAt = 0
    if (latestNow && !latestNow.completed && latestNow.positionSec > 5 && settingsNow.resumeOnPlay) {
      ep =
        episodes.find((e) => e.index === latestNow.episodeIndex) ??
        episodes.find((e) => e.number === latestNow.episodeNumber) ??
        episodes[0]
      startAt = latestNow.positionSec
    }
    playEpisode(ep, startAt)
    const next = new URLSearchParams(params)
    next.delete('play')
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playParam, detail, episodes])

  const onToggleList = (): void => {
    void toggleLibrary({
      id: mediaKey(providerId, mediaUrl),
      providerId,
      providerName: detail?.providerName || providerId,
      title: displayTitle,
      url: mediaUrl,
      cover: displayCover,
      type: detail?.type,
      year: detail?.year,
      description: detail?.description
    })
  }

  const primaryLabel = ((): string => {
    if (episodes.length === 0) return 'No episodes'
    if (resumable) {
      const epLabel = resumable.season
        ? `S${resumable.season} E${resumable.episodeNumber}`
        : `E${resumable.episodeNumber}`
      return `Resume ${epLabel} · ${formatTime(resumable.positionSec)}`
    }
    if (latest && latest.completed) return 'Play again'
    return 'Play now'
  })()

  const heroPills: { key: string; className: string; icon?: React.JSX.Element; label: string }[] = []
  if (detail?.type) {
    heroPills.push({
      key: 'type',
      className: 'dpill dpill-type',
      label: typeLabel(detail.type)
    })
  }
  if (displayYear) {
    heroPills.push({
      key: 'year',
      className: 'dpill',
      icon: <Calendar size={13} />,
      label: String(displayYear)
    })
  }
  if (meta?.score) {
    heroPills.push({
      key: 'score',
      className: 'dpill dpill-rating',
      icon: <Star size={13} fill="currentColor" />,
      label: meta.score.toFixed(1)
    })
  }
  if (episodes.length > 0) {
    heroPills.push({
      key: 'eps',
      className: 'dpill',
      icon: <ListVideo size={13} />,
      label: `${episodes.length} episode${episodes.length === 1 ? '' : 's'}`
    })
  }
  if (seasons.length > 0) {
    heroPills.push({
      key: 'seasons',
      className: 'dpill',
      icon: <Layers size={13} />,
      label: `${seasons.length} season${seasons.length === 1 ? '' : 's'}`
    })
  }
  if (detail?.subCount) {
    heroPills.push({ key: 'sub', className: 'dpill', label: `Sub ${detail.subCount}` })
  }
  if (detail?.dubCount) {
    heroPills.push({ key: 'dub', className: 'dpill', label: `Dub ${detail.dubCount}` })
  }
  if (inList) {
    heroPills.push({
      key: 'saved',
      className: 'dpill dpill-saved',
      icon: <BookmarkCheck size={13} />,
      label: 'In My List'
    })
  }

  return (
    <div className="screen detail-screen">
      {backdropUrl ? (
        <>
          <div className="detail-backdrop" style={{ backgroundImage: `url("${backdropUrl}")` }} />
          <div className="detail-backdrop-scrim" />
        </>
      ) : (
        <div className="detail-backdrop" />
      )}

      <button className="detail-back" onClick={() => navigate(-1)} title="Back" aria-label="Back">
        <ChevronLeft size={22} />
      </button>

      <div className="detail-inner">
        {loading && !detail ? (
          <div className="detail-skeleton">
            <div className="sk sk-line" style={{ width: 220, height: 14 }} />
            <div className="sk sk-line" style={{ width: '56%', height: 78, marginTop: 12 }} />
            <div className="sk sk-line" style={{ width: 360, height: 26, marginTop: 14, borderRadius: 999 }} />
            <div style={{ display: 'flex', gap: 12, marginTop: 22 }}>
              <div className="sk" style={{ width: 220, height: 50, borderRadius: 999 }} />
              <div className="sk" style={{ width: 160, height: 50, borderRadius: 999 }} />
            </div>
          </div>
        ) : error && !detail ? (
          <div className="detail-error-wrap">
            <EmptyState icon={CircleAlert} tone="error" title="Couldn't load this title" description={error}>
              <button className="btn btn-primary" onClick={() => setNonce((n) => n + 1)}>
                <RefreshCw size={16} /> Try again
              </button>
              <button className="btn btn-glass" onClick={() => navigate(-1)}>
                Go back
              </button>
            </EmptyState>
          </div>
        ) : detail ? (
          <>
            <header className="detail-hero">
              <div className="detail-overline">
                <span className="provider-pill">{detail.providerName}</span>
                <span>{detail.type ? typeLabel(detail.type) : meta?.format || 'Title'}</span>
                {refreshing && (
                  <span className="detail-sync">
                    <Loader2 size={12} className="spin" /> syncing…
                  </span>
                )}
              </div>
              {showLogo && meta?.logo ? (
                <img
                  className="detail-logo"
                  src={imgUrl(meta.logo)}
                  alt={displayTitle}
                  onError={() => setLogoFailed(meta.logo || '')}
                />
              ) : (
                <h1 className="detail-title">{displayTitle}</h1>
              )}

              <div className="detail-pills">
                {heroPills.map((p) => (
                  <span key={p.key} className={p.className}>
                    {p.icon}
                    {p.label}
                  </span>
                ))}
              </div>

              {meta && meta.genres.length > 0 && (
                <div className="detail-genres">
                  {meta.genres.slice(0, 6).map((g) => (
                    <span key={g}>{g}</span>
                  ))}
                </div>
              )}

              <div className="detail-actions">
                <button
                  className="btn btn-primary btn-lg detail-play"
                  onClick={playPrimary}
                  disabled={episodes.length === 0}
                  title={episodes.length === 0 ? 'This title has no playable episodes yet' : primaryLabel}
                >
                  <Play size={19} fill="currentColor" />
                  <span>{primaryLabel}</span>
                </button>
                <button
                  className={`btn btn-lg detail-secondary ${inList ? 'detail-saved-btn' : ''}`}
                  onClick={onToggleList}
                >
                  {inList ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
                  <span>{inList ? 'In My List' : 'My List'}</span>
                </button>
              </div>

              {resumable && resumable.durationSec > 0 && (
                <div className="detail-resume-hint">
                  <Clock size={14} />
                  <span>
                    You stopped at {formatTime(resumable.positionSec)} of {formatTime(resumable.durationSec)} on{' '}
                    {resumable.season ? `S${resumable.season} ` : ''}Episode {resumable.episodeNumber}.
                  </span>
                </div>
              )}
            </header>

            <div className="detail-body">
              <div className="detail-main">
                <section className="d-card">
                  <div className="d-card-head">
                    <h2 className="d-card-title">Storyline</h2>
                  </div>
                  <p className={`d-synopsis-text ${expanded ? '' : 'clamped'}`}>
                    {synopsis ||
                      'No synopsis was provided by this source. Press play to pick an episode and start watching.'}
                  </p>
                  {synopsis.length > 280 && (
                    <button className="link-btn" style={{ marginTop: 10 }} onClick={() => setExpanded((v) => !v)}>
                      {expanded ? 'Show less' : 'Read more'}
                    </button>
                  )}
                </section>

                <section className="d-card episodes-card">
                  <div className="episodes-head">
                    <div className="episodes-head-left">
                      <span className="d-card-title">Episodes</span>
                      <span className="d-card-count">{episodes.length}</span>
                      {seasons.length > 1 && (
                        <div className="season-tabs">
                          <button
                            className={`season-tab ${seasonFilter === 'all' ? 'active' : ''}`}
                            onClick={() => setSeasonFilter('all')}
                          >
                            All
                          </button>
                          {seasons.map((s) => (
                            <button
                              key={s}
                              className={`season-tab ${seasonFilter === s ? 'active' : ''}`}
                              onClick={() => setSeasonFilter(s)}
                            >
                              Season {s}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {episodes.length > 8 && (
                      <div className="episodes-filter">
                        <SearchIcon size={14} />
                        <input
                          value={epQuery}
                          onChange={(e) => setEpQuery(e.target.value)}
                          placeholder="Find episode…"
                          spellCheck={false}
                        />
                      </div>
                    )}
                  </div>

                  {episodes.length === 0 ? (
                    <div className="episodes-empty">
                      <Film size={22} />
                      <div>
                        <strong>No playable episodes were returned.</strong>
                        <span>
                          The source may still be updating this title, or it might only list episodes on the provider
                          page.
                        </span>
                      </div>
                      <button className="btn btn-glass btn-sm" onClick={() => setNonce((n) => n + 1)}>
                        <RefreshCw size={14} /> Refresh
                      </button>
                    </div>
                  ) : filteredEpisodes.length === 0 ? (
                    <div className="episodes-empty">
                      <SearchIcon size={20} />
                      <div>
                        <strong>No episodes match “{epQuery}”.</strong>
                        <span>Try a different episode number or clear the filter.</span>
                      </div>
                      <button
                        className="btn btn-glass btn-sm"
                        onClick={() => {
                          setEpQuery('')
                          setSeasonFilter('all')
                        }}
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : (
                    <div className="ep-list">
                      {filteredEpisodes.map((ep) => {
                        const pe = progressForEpisode(progress, providerId, mediaUrl, ep.index)
                        const pct = pe ? episodeProgressPct(pe.positionSec, pe.durationSec) : 0
                        const partial = pe && !pe.completed && pct > 1 && pct < 96
                        const done = pe?.completed || (pe && pct >= 96)
                        return (
                          <button
                            key={`${ep.index}-${ep.data}`}
                            className={`ep-card ${partial ? 'is-partial' : ''} ${done ? 'is-done' : ''}`}
                            onClick={() => playEpisodeWithResume(ep)}
                            title={`Play ${ep.title}`}
                          >
                            <span className="ep-thumb">
                              <SmartImage
                                src={displayCover}
                                referer={referer}
                                alt={ep.title}
                                fallbackLabel={displayTitle}
                                fallbackMode="wide"
                              />
                              <span className="ep-play">
                                <Play size={15} fill="currentColor" />
                              </span>
                              <span className="ep-num-badge">EP {ep.number}</span>
                            </span>
                            <span className="ep-body">
                              <span className="ep-title">{ep.title}</span>
                              <span className={`ep-meta ${partial ? 'partial' : ''} ${done && !partial ? 'done' : ''}`}>
                                {partial && pe
                                  ? `Resume at ${formatTime(pe.positionSec)}${pe.durationSec ? ` · ${Math.round(pct)}%` : ''}`
                                  : done
                                    ? 'Watched'
                                    : ep.season
                                      ? `Season ${ep.season} · Episode ${ep.number}`
                                      : `Episode ${ep.number}`}
                              </span>
                              <span className="ep-desc">
                                {ep.season ? `S${ep.season} · ` : ''}Tap to play on {detail.providerName}
                              </span>
                            </span>
                            {done && !partial && (
                              <span className="ep-done-mark" aria-hidden="true">
                                <BookmarkCheck size={15} />
                              </span>
                            )}
                            {partial && pct > 0 && (
                              <span className="ep-card-progress">
                                <span style={{ width: `${pct}%` }} />
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </section>
              </div>

              <aside className="detail-aside">
                <section className="d-card detail-poster-card">
                  <div className="detail-poster-art">
                    <SmartImage
                      src={posterUrl}
                      referer={displayCover ? referer : undefined}
                      alt={displayTitle}
                      fallbackLabel={displayTitle}
                      fallbackMode="poster"
                      eager
                    />
                  </div>
                  <div className="detail-facts">
                    <div className="fact-row">
                      <span className="fact-label">Source</span>
                      <span className="fact-value">{detail.providerName}</span>
                    </div>
                    <div className="fact-row">
                      <span className="fact-label">Type</span>
                      <span className="fact-value">
                        {detail.type ? typeLabel(detail.type) : meta?.format || '—'}
                      </span>
                    </div>
                    {displayYear && (
                      <div className="fact-row">
                        <span className="fact-label">Year</span>
                        <span className="fact-value">{displayYear}</span>
                      </div>
                    )}
                    {meta?.score ? (
                      <div className="fact-row">
                        <span className="fact-label">Rating</span>
                        <span className="fact-value">
                          {meta.score.toFixed(1)} / 10
                          {meta.votes ? ` · ${formatVotes(meta.votes)} votes` : ''}
                        </span>
                      </div>
                    ) : null}
                    {meta?.runtime ? (
                      <div className="fact-row">
                        <span className="fact-label">Runtime</span>
                        <span className="fact-value">{formatRuntime(meta.runtime)}</span>
                      </div>
                    ) : null}
                    {meta?.status ? (
                      <div className="fact-row">
                        <span className="fact-label">Status</span>
                        <span className="fact-value">{meta.status}</span>
                      </div>
                    ) : null}
                    {meta?.seasons ? (
                      <div className="fact-row">
                        <span className="fact-label">Seasons</span>
                        <span className="fact-value">{meta.seasons}</span>
                      </div>
                    ) : null}
                    <div className="fact-row">
                      <span className="fact-label">Episodes</span>
                      <span className="fact-value">{episodes.length}</span>
                    </div>
                    {detail.subCount ? (
                      <div className="fact-row">
                        <span className="fact-label">Subtitle tracks</span>
                        <span className="fact-value">{detail.subCount}</span>
                      </div>
                    ) : null}
                    {detail.dubCount ? (
                      <div className="fact-row">
                        <span className="fact-label">Dub tracks</span>
                        <span className="fact-value">{detail.dubCount}</span>
                      </div>
                    ) : null}
                    {latest && (
                      <div className="fact-row">
                        <span className="fact-label">Last watched</span>
                        <span className="fact-value">
                          {latest.completed ? 'Finished' : `EP ${latest.episodeNumber} · ${formatTime(latest.positionSec)}`}
                        </span>
                      </div>
                    )}
                  </div>
                </section>

                <section className="d-card resolve-card">
                  <span className="resolve-icon">
                    <Zap size={22} />
                  </span>
                  <div className="resolve-text">
                    <div className="resolve-title-row">
                      <span className="resolve-title">Auto Resolve</span>
                      <span className="pill pill-accent">
                        {refreshing ? 'Syncing' : episodes.length > 0 ? 'Ready' : 'Idle'}
                      </span>
                    </div>
                    <div className="resolve-sub">
                      {refreshing
                        ? 'Refreshing episode list from the provider…'
                        : episodes.length > 0
                          ? `Pick any episode and MOVEXA resolves playable links automatically.${resumable ? ` Resumes E${resumable.episodeNumber} at ${formatTime(resumable.positionSec)}.` : ''}`
                          : 'Waiting for the provider to return playable episodes.'}
                    </div>
                  </div>
                  <div className="resolve-bar">
                    <span className={`resolve-bar-fill ${refreshing ? '' : 'ready'}`} />
                  </div>
                </section>

                {latest && !resumable && latest.completed && (
                  <div className="notice">
                    <BookmarkCheck size={16} />
                    <div className="notice-body">
                      <strong>You finished this title.</strong>
                      <div>Play again any time — progress stays saved per profile.</div>
                    </div>
                  </div>
                )}

                {!inList && (
                  <div className="notice">
                    <Star size={16} />
                    <div className="notice-body">
                      <strong>Keep it for later</strong>
                      <div>Add this title to My List to find it instantly from your Library.</div>
                    </div>
                  </div>
                )}
              </aside>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
