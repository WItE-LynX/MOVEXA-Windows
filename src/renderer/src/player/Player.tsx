import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import Hls from 'hls.js'
import {
  ArrowLeft,
  Captions,
  Check,
  CircleAlert,
  Clock,
  EllipsisVertical,
  Gauge,
  Layers,
  Loader2,
  Lock,
  LockOpen,
  Maximize,
  Minimize,
  MonitorUp,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Server,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'
import type {
  CreateSessionResult,
  DetectedPlayer,
  Episode,
  ExternalPlayerId,
  MediaDetail,
  PlayLinks,
  StreamSource
} from '@shared/types'
import { clamp, formatTime } from '@shared/util'
import { useApp } from '../store/app'
import { usePlayer, type PlayerTarget } from '../store/player'
import { getCachedDetail, progressForEpisode, putCachedDetail } from '../lib/cache'
import { imgUrl, providerReferer } from '../lib/img'
import { chooseSourceIndex, mergeHeaders, sourceBadge, sourceLabel } from '../lib/sources'
import { activeCuesAt, parseSubtitle, type Cue } from '../lib/subtitles'
import { LynxMark } from '../components/Logo'

type Phase = 'resolving' | 'links' | 'preparing' | 'ready' | 'error'
type MenuKind = 'sources' | 'episodes' | 'subtitles' | 'speed' | 'external' | null

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
const PLAYER_NAMES: Record<ExternalPlayerId, string> = {
  off: 'Built-in player',
  vlc: 'VLC media player',
  mpchc: 'MPC-HC',
  mpv: 'mpv'
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function epLabel(ep: Episode): string {
  const num = ep.season ? `S${ep.season} E${ep.number}` : `Episode ${ep.number}`
  if (ep.title && ep.title.toLowerCase() !== `episode ${ep.number}` && ep.title.toLowerCase() !== String(ep.number)) {
    return `${num} · ${ep.title}`
  }
  return num
}

export function PlayerOverlay(): React.JSX.Element | null {
  const target = usePlayer((s) => s.target)
  if (!target) return null
  // Remount only when a brand-new player session is opened; episode changes
  // inside PlayerHost are handled without tearing down the overlay.
  const key = `${target.providerId}:${target.mediaUrl}:${target.openedAt ?? 0}`
  return <PlayerHost key={key} target={target} />
}

function PlayerHost({ target }: { target: PlayerTarget }): React.JSX.Element {
  const settings = useApp((s) => s.settings)
  const installed = useApp((s) => s.installed)
  const updateSettings = useApp((s) => s.updateSettings)
  const saveProgressSilent = useApp((s) => s.saveProgressSilent)
  const addHistorySilent = useApp((s) => s.addHistorySilent)
  const toast = useApp((s) => s.toast)
  const closePlayer = usePlayer((s) => s.close)
  const updateTarget = usePlayer((s) => s.updateTarget)

  // ---- pipeline state ------------------------------------------------------
  const [detail, setDetail] = useState<MediaDetail | null>(null)
  const [episode, setEpisode] = useState<Episode | null>(null)
  const [phase, setPhase] = useState<Phase>('resolving')
  const [error, setError] = useState<string | null>(null)
  const [links, setLinks] = useState<PlayLinks | null>(null)
  const [sourceIndex, setSourceIndex] = useState(0)
  const [failedSources, setFailedSources] = useState<number[]>([])
  const [session, setSession] = useState<CreateSessionResult | null>(null)
  const [resolveNonce, setResolveNonce] = useState(0)
  const [linksNonce, setLinksNonce] = useState(0)
  const [sessionNonce, setSessionNonce] = useState(0)

  // ---- player state --------------------------------------------------------
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [ended, setEnded] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedEnd, setBufferedEnd] = useState(0)
  const [needsGesture, setNeedsGesture] = useState(false)
  const [volume, setVolume] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('movexa:volume')
      const n = raw != null ? parseFloat(raw) : useApp.getState().settings.defaultVolume
      return clamp(Number.isFinite(n) ? n : 1, 0, 1)
    } catch {
      return 1
    }
  })
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('movexa:muted') === '1'
    } catch {
      return false
    }
  })
  const [speed, setSpeed] = useState<number>(() => useApp.getState().settings.defaultSpeed || 1)

  // ---- ui state ------------------------------------------------------------
  const [controlsVisible, setControlsVisible] = useState(true)
  const [menu, setMenu] = useState<MenuKind>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [dragTime, setDragTime] = useState<number | null>(null)
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [extPlayers, setExtPlayers] = useState<DetectedPlayer[]>([])
  const [locked, setLocked] = useState(false)
  /** When set, the "Resume playback?" dialog is open for this position. */
  const [resumePrompt, setResumePrompt] = useState<number | null>(null)

  // ---- subtitles -----------------------------------------------------------
  const [subIndex, setSubIndex] = useState(-1)
  const [cues, setCues] = useState<Cue[]>([])
  const [subtitleText, setSubtitleText] = useState('')
  const [subLoading, setSubLoading] = useState(false)
  const [subError, setSubError] = useState<string | null>(null)

  // ---- refs ----------------------------------------------------------------
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<Hls | null>(null)
  const hideTimerRef = useRef<number | null>(null)
  const startAtRef = useRef<number>(target.startAt ?? 0)
  const wantPlayRef = useRef(true)
  const lastTimeRef = useRef(0)
  const lastDurationRef = useRef(0)
  const historyLoggedRef = useRef(false)
  const subtitleTextRef = useRef('')
  const dragTimeRef = useRef<number | null>(null)
  const clickTimerRef = useRef<number | null>(null)
  const fatalRef = useRef<(reason: string) => void>(() => undefined)
  const persistRef = useRef<() => void>(() => undefined)
  const endedRef = useRef(false)
  const menuRef = useRef<MenuKind>(null)
  const sessionRef = useRef<CreateSessionResult | null>(null)
  const promptOpenRef = useRef(false)

  const source: StreamSource | undefined = links?.sources[sourceIndex]
  const referer = useMemo(
    () => providerReferer(installed.find((p) => p.id === target.providerId)?.domain),
    [installed, target.providerId]
  )
  const nextEp = useMemo(() => {
    if (!detail || !episode) return null
    const idx = detail.episodes.findIndex((e) => e.index === episode.index)
    const byIndex = detail.episodes.find((e) => e.index === episode.index + 1)
    return byIndex ?? (idx >= 0 ? detail.episodes[idx + 1] ?? null : null)
  }, [detail, episode])

  // Keep latest values accessible from async callbacks.
  endedRef.current = ended
  menuRef.current = menu
  sessionRef.current = session

  // ---- 1. resolve detail + episode ----------------------------------------
  useEffect(() => {
    let alive = true
    setPhase('resolving')
    setError(null)
    const cached = getCachedDetail(target.providerId, target.mediaUrl)
    const promise = cached
      ? Promise.resolve(cached)
      : window.movexa.sources.detail(target.providerId, target.mediaUrl)
    promise
      .then((d) => {
        if (!alive) return
        putCachedDetail(d)
        setDetail(d)
        if (!d.episodes || d.episodes.length === 0) {
          setPhase('error')
          setError('This title has no playable episodes yet. Go back and try another title or source.')
          return
        }
        const ep =
          d.episodes.find((e) => e.index === target.episodeIndex) ??
          d.episodes[Math.max(0, target.episodeIndex - 1)] ??
          d.episodes[0]
        let start = target.startAt
        if (start == null) {
          const st = useApp.getState()
          const prog = progressForEpisode(st.profileData.progress, target.providerId, target.mediaUrl, ep.index)
          if (
            st.settings.resumeOnPlay &&
            prog &&
            !prog.completed &&
            prog.positionSec > 5 &&
            (!prog.durationSec || prog.positionSec < prog.durationSec - 10)
          ) {
            start = prog.positionSec
          } else {
            start = 0
          }
        }
        startAtRef.current = start ?? 0
        historyLoggedRef.current = false
        setEpisode(ep)
        setLinksNonce((n) => n + 1)
      })
      .catch((err) => {
        if (!alive) return
        setPhase('error')
        setError(errText(err))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.providerId, target.mediaUrl, resolveNonce])

  // ---- 2. resolve links for the current episode ---------------------------
  useEffect(() => {
    if (!episode) return
    let alive = true
    setPhase('links')
    setError(null)
    setLinks(null)
    setSession(null)
    setFailedSources([])
    window.movexa.sources
      .links(target.providerId, episode.data, false)
      .then((res) => {
        if (!alive) return
        if (!res.sources || res.sources.length === 0) {
          setLinks(res)
          setPhase('error')
          setError('The provider returned no playable video sources for this episode.')
          return
        }
        const idx = chooseSourceIndex(res.sources, useApp.getState().settings.preferredQuality)
        setLinks(res)
        setSourceIndex(Math.max(0, idx))
        setPhase('preparing')
        setSessionNonce((n) => n + 1)
      })
      .catch((err) => {
        if (!alive) return
        setPhase('error')
        setError(errText(err))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode, linksNonce])

  // ---- 3. create a proxy session for the selected source -------------------
  useEffect(() => {
    if (!links || !source) return
    let alive = true
    let created: CreateSessionResult | null = null
    setPhase((p) => (p === 'error' ? p : 'preparing'))
    setError(null)
    setSession(null)
    window.movexa.playback
      .createSession({
        url: source.url,
        headers: source.headers,
        referer: source.referer || detail?.url || target.mediaUrl,
        isM3u8: source.isM3u8
      })
      .then((s) => {
        if (!alive) {
          void window.movexa.playback.revokeSession(s.sid).catch(() => undefined)
          return
        }
        created = s
        setSession(s)
      })
      .catch((err) => {
        if (!alive) return
        setPhase('error')
        setError(errText(err))
      })
    return () => {
      alive = false
      if (created) void window.movexa.playback.revokeSession(created.sid).catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links, sourceIndex, sessionNonce])

  const attemptPlay = useCallback((): void => {
    const v = videoRef.current
    if (!v) return
    try {
      const p = v.play()
      if (p && typeof p.then === 'function') {
        p.then(() => setNeedsGesture(false)).catch(() => {
          if (!endedRef.current) setNeedsGesture(true)
        })
      }
    } catch {
      setNeedsGesture(true)
    }
  }, [])

  // ---- 4. attach stream to the <video> element -----------------------------
  useEffect(() => {
    const video = videoRef.current
    if (!video || !session || !links || !source) return
    let hls: Hls | null = null
    // Hold autoplay when we're about to ask "Resume playback?" so audio doesn't start
    // behind the dialog. Anything shorter than 10s just seeks silently.
    wantPlayRef.current = startAtRef.current < 10
    setNeedsGesture(false)
    setBuffering(true)
    setEnded(false)
    setCountdown(null)
    setResumePrompt(null)
    promptOpenRef.current = false
    setPhase((p) => (p === 'error' ? p : 'preparing'))

    if (source.isDash) {
      handleFatalRef.current('DASH (.mpd) streams are not supported in the built-in player')
      return
    }

    if (source.isM3u8) {
      if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 30,
          maxBufferLength: 40,
          manifestLoadingTimeOut: 20000,
          manifestLoadingMaxRetry: 2,
          fragLoadingMaxRetry: 3
        })
        hlsRef.current = hls
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return
          const reason =
            data.type === Hls.ErrorTypes.NETWORK_ERROR
              ? 'The stream could not be reached'
              : data.type === Hls.ErrorTypes.MEDIA_ERROR
                ? 'This stream could not be decoded'
                : 'The HLS stream failed'
          handleFatalRef.current(reason)
        })
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (wantPlayRef.current) attemptPlay()
        })
        hls.attachMedia(video)
        hls.loadSource(session.hlsUrl)
      } else {
        video.src = session.hlsUrl
        attemptPlay()
      }
    } else {
      video.src = session.directUrl
      video.load()
    }

    return () => {
      if (hls) {
        try {
          hls.destroy()
        } catch {
          /* ignore */
        }
      }
      if (hlsRef.current === hls) hlsRef.current = null
      try {
        video.pause()
      } catch {
        /* ignore */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, links, sourceIndex])

  // ---- source failure / auto-fallback --------------------------------------
  const handleFatalRef = useRef<(reason: string) => void>(() => undefined)
  handleFatalRef.current = (reason: string): void => {
    if (!links || links.sources.length === 0) {
      setPhase('error')
      setError(reason)
      return
    }
    const failed = failedSources.includes(sourceIndex) ? failedSources : [...failedSources, sourceIndex]
    setFailedSources(failed)
    const nextIdx = links.sources.findIndex((s, i) => !failed.includes(i) && !s.isDash)
    if (nextIdx >= 0) {
      toast(`${reason} — trying ${links.sources[nextIdx].name}`, 'info')
      setError(null)
      setSession(null)
      setPhase('preparing')
      setSourceIndex(nextIdx)
      setSessionNonce((n) => n + 1)
    } else {
      setPhase('error')
      setError(`${reason}. No other sources are left to try.`)
    }
    void failed
  }

  // ---- progress persistence -------------------------------------------------
  const persistProgress = useCallback(
    (opts?: { completed?: boolean }): void => {
      const video = videoRef.current
      const d = detail
      const ep = episode
      if (!d || !ep) return
      const st = useApp.getState()
      if (st.settings.incognito) return
      const dur =
        video && Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : lastDurationRef.current
      if (!dur || dur < 1) return
      const pos = opts?.completed ? dur : video ? video.currentTime : lastTimeRef.current
      if (!opts?.completed && pos < 0.2) return
      const completed = opts?.completed ?? (dur - pos < 10 || pos >= dur - 1)
      const common = {
        providerId: target.providerId,
        providerName: d.providerName,
        title: d.title || target.title,
        url: target.mediaUrl,
        cover: d.cover ?? target.cover,
        type: d.type ?? target.type
      }
      void saveProgressSilent({
        ...common,
        episodeIndex: ep.index,
        episodeNumber: ep.number,
        episodeTitle: ep.title,
        season: ep.season,
        positionSec: pos,
        durationSec: dur,
        completed
      })
      void addHistorySilent({
        ...common,
        episodeNumber: ep.number,
        episodeTitle: ep.title,
        positionSec: pos,
        durationSec: dur,
        completed
      })
    },
    [detail, episode, target.providerId, target.title, target.mediaUrl, target.cover, target.type, saveProgressSilent, addHistorySilent]
  )
  persistRef.current = () => persistProgress()

  // Save every 5s while playing + a final save when closing.
  useEffect(() => {
    if (!playing || phase !== 'ready') return
    const t = window.setInterval(() => persistRef.current(), 5000)
    return () => window.clearInterval(t)
  }, [playing, phase])

  useEffect(() => {
    const onUnload = (): void => persistRef.current()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      persistRef.current()
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
      if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current)
      try {
        hlsRef.current?.destroy()
      } catch {
        /* ignore */
      }
      hlsRef.current = null
    }
  }, [])

  // ---- volume / speed sync ---------------------------------------------------
  useEffect(() => {
    const v = videoRef.current
    if (v) {
      v.volume = volume
      v.muted = muted
    }
    try {
      localStorage.setItem('movexa:volume', String(volume))
      localStorage.setItem('movexa:muted', muted ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [volume, muted, session])

  useEffect(() => {
    const v = videoRef.current
    if (v) {
      try {
        v.playbackRate = speed
      } catch {
        /* ignore */
      }
    }
  }, [speed, session])

  // ---- fullscreen listener ---------------------------------------------------
  useEffect(() => {
    const onFs = (): void => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  // ---- subtitles loading -----------------------------------------------------
  const subTrack = links && subIndex >= 0 ? links.subtitles[subIndex] : null
  useEffect(() => {
    if (subIndex < 0 || !subTrack || !session) return
    let alive = true
    setSubLoading(true)
    setSubError(null)
    setCues([])
    setSubtitleText('')
    subtitleTextRef.current = ''
    window.movexa.playback
      .subtitleProxyUrl(session.sid, subTrack.url)
      .then((url) => fetch(url))
      .then((res) => {
        if (!res.ok) throw new Error(`Subtitle download failed (HTTP ${res.status})`)
        return res.text()
      })
      .then((text) => {
        if (!alive) return
        const parsed = parseSubtitle(text)
        setSubLoading(false)
        if (parsed.length === 0) {
          setSubError('This subtitle track could not be read.')
          return
        }
        setCues(parsed)
      })
      .catch((err) => {
        if (!alive) return
        setSubLoading(false)
        setSubError(errText(err))
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subIndex, subTrack?.url, session?.sid])

  // Subtitle cue tracking (rAF while cues are loaded).
  useEffect(() => {
    if (subIndex < 0 || cues.length === 0) {
      if (subtitleTextRef.current) {
        subtitleTextRef.current = ''
        setSubtitleText('')
      }
      return
    }
    let raf = 0
    const tick = (): void => {
      const v = videoRef.current
      if (v) {
        const t = v.currentTime + useApp.getState().settings.subtitleDelay
        const text = activeCuesAt(cues, t)
          .map((c) => c.text.replace(/\\N/g, '\n'))
          .join('\n')
        if (text !== subtitleTextRef.current) {
          subtitleTextRef.current = text
          setSubtitleText(text)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [cues, subIndex])

  // External player detection when the menu opens.
  useEffect(() => {
    if (menu === 'external') void window.movexa.app.detectPlayers().then(setExtPlayers).catch(() => undefined)
  }, [menu])

  // Controls auto-hide.
  const armHideTimer = useCallback((): void => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    hideTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current
      if (v && !v.paused && !menuRef.current && !endedRef.current) setControlsVisible(false)
    }, 3000)
  }, [])

  useEffect(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current)
    if (playing && !menu && !ended && phase === 'ready') {
      armHideTimer()
    } else {
      setControlsVisible(true)
    }
  }, [playing, menu, ended, phase, armHideTimer])

  const onMouseMove = (): void => {
    if (!controlsVisible) setControlsVisible(true)
    if (playing && !menu && !ended) armHideTimer()
  }

  // ---- core control actions ---------------------------------------------------
  const seekTo = (t: number): void => {
    const v = videoRef.current
    const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : lastDurationRef.current
    const max = dur > 0 ? Math.max(0, dur - 0.15) : Math.max(0, t)
    const targetT = clamp(t, 0, max)
    if (v) {
      try {
        v.currentTime = targetT
      } catch {
        /* ignore */
      }
    }
    lastTimeRef.current = targetT
    setCurrentTime(targetT)
    if (ended && targetT < max - 1) {
      setEnded(false)
      setCountdown(null)
    }
  }

  const seekBy = (delta: number): void => seekTo(lastTimeRef.current + delta)

  const togglePlay = (): void => {
    const v = videoRef.current
    if (!v || phase !== 'ready') return
    if (ended || v.ended) {
      setEnded(false)
      setCountdown(null)
      seekTo(0)
      wantPlayRef.current = true
      attemptPlay()
      return
    }
    if (v.paused) {
      wantPlayRef.current = true
      attemptPlay()
    } else {
      wantPlayRef.current = false
      v.pause()
    }
  }

  const replay = (): void => {
    setEnded(false)
    setCountdown(null)
    seekTo(0)
    wantPlayRef.current = true
    attemptPlay()
  }

  const applyVolume = (next: number): void => {
    const v = clamp(next, 0, 1)
    setVolume(v)
    if (v > 0 && muted) setMuted(false)
  }

  const toggleMute = (): void => setMuted((m) => !m)

  const resumeStartFor = (ep: Episode): number => {
    const st = useApp.getState()
    if (!st.settings.resumeOnPlay) return 0
    const prog = progressForEpisode(st.profileData.progress, target.providerId, target.mediaUrl, ep.index)
    if (!prog || prog.completed || prog.positionSec <= 5) return 0
    if (prog.durationSec > 0 && prog.positionSec >= prog.durationSec - 10) return 0
    return prog.positionSec
  }

  const playEpisode = (ep: Episode, startAt: number): void => {
    persistRef.current()
    setMenu(null)
    setEnded(false)
    setCountdown(null)
    setResumePrompt(null)
    setPlaying(false)
    setBuffering(true)
    setNeedsGesture(false)
    setCurrentTime(0)
    setDuration(0)
    setBufferedEnd(0)
    lastTimeRef.current = 0
    lastDurationRef.current = 0
    startAtRef.current = startAt || 0
    historyLoggedRef.current = false
    setSubIndex(-1)
    setCues([])
    setSubtitleText('')
    setSubError(null)
    subtitleTextRef.current = ''
    setSpeed(useApp.getState().settings.defaultSpeed || 1)
    setLinks(null)
    setSession(null)
    setFailedSources([])
    setError(null)
    setEpisode(ep)
    updateTarget({ episodeIndex: ep.index, startAt })
    setLinksNonce((n) => n + 1)
  }

  const retry = (): void => {
    setError(null)
    setFailedSources([])
    if (!episode) {
      setResolveNonce((n) => n + 1)
      return
    }
    setLinks(null)
    setSession(null)
    setPhase('links')
    setLinksNonce((n) => n + 1)
  }

  const selectSource = (idx: number): void => {
    setMenu(null)
    if (idx === sourceIndex && session) return
    if (failedSources.includes(idx)) {
      setFailedSources((prev) => prev.filter((i) => i !== idx))
    }
    setSession(null)
    setError(null)
    setPhase('preparing')
    setSourceIndex(idx)
    setSessionNonce((n) => n + 1)
  }

  const toggleMenu = (kind: Exclude<MenuKind, null>): void => {
    setControlsVisible(true)
    setMenu((m) => (m === kind ? null : kind))
  }

  const handleClose = (): void => {
    persistRef.current()
    closePlayer()
  }

  const toggleFullscreen = (): void => {
    const el = rootRef.current
    if (!el) return
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined)
    } else {
      void el.requestFullscreen().catch(() => undefined)
    }
  }

  const togglePip = async (): Promise<void> => {
    const v = videoRef.current
    if (!v) return
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture()
      else await v.requestPictureInPicture()
    } catch {
      toast('Picture-in-picture is not available for this stream', 'info')
    }
  }

  const selectSubtitle = (idx: number): void => {
    setSubError(null)
    if (idx < 0) {
      setSubIndex(-1)
      setCues([])
      setSubtitleText('')
      subtitleTextRef.current = ''
      setMenu(null)
      return
    }
    if (idx === subIndex) {
      setMenu(null)
      return
    }
    setSubIndex(idx)
    setMenu(null)
  }

  const cycleSubtitle = (): void => {
    const subs = links?.subtitles ?? []
    if (subs.length === 0) return
    const next = subIndex + 1
    if (next >= subs.length) selectSubtitle(-1)
    else selectSubtitle(next)
  }

  const stepSubDelay = (delta: number): void => {
    const next = Math.round(clamp(settings.subtitleDelay + delta, -30, 30) * 10) / 10
    void updateSettings({ subtitleDelay: next })
  }

  const chooseResume = (resume: boolean): void => {
    promptOpenRef.current = false
    setResumePrompt(null)
    if (!resume) {
      seekTo(0)
      setEnded(false)
      setCountdown(null)
    }
    wantPlayRef.current = true
    attemptPlay()
  }

  const launchExternal = async (player: ExternalPlayerId): Promise<void> => {
    if (!links || !source) return
    const headers = mergeHeaders(source, detail?.url || target.mediaUrl)
    const res = await window.movexa.app.openInPlayer(
      player,
      source.url,
      headers,
      source.referer || detail?.url || target.mediaUrl
    )
    if (res.ok) {
      setMenu(null)
      wantPlayRef.current = false
      videoRef.current?.pause()
      toast(`Opened in ${PLAYER_NAMES[player]}`, 'success')
    } else {
      toast(res.error || 'Could not launch the external player', 'error')
    }
  }

  // ---- countdown for autoplay-next ---------------------------------------------
  useEffect(() => {
    if (!ended || countdown == null) return
    if (countdown <= 0) {
      if (nextEp) playEpisode(nextEp, 0)
      return
    }
    const t = window.setTimeout(() => setCountdown((c) => (c == null ? null : c - 1)), 1000)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, countdown])

  // ---- keyboard shortcuts ---------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const key = e.key
      if (resumePrompt != null) {
        if (key === 'Enter' || key === 'Escape') {
          e.preventDefault()
          chooseResume(true)
        }
        return
      }
      if (locked) {
        if (key === 'Escape') {
          e.preventDefault()
          setLocked(false)
          setControlsVisible(true)
        }
        return
      }
      switch (key) {
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault()
          togglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          seekBy(-useApp.getState().settings.seekStep)
          break
        case 'ArrowRight':
          e.preventDefault()
          seekBy(useApp.getState().settings.seekStep)
          break
        case 'j':
        case 'J':
          seekBy(-10)
          break
        case 'l':
        case 'L':
          seekBy(10)
          break
        case 'ArrowUp':
          e.preventDefault()
          applyVolume((muted ? 0 : volume) + 0.05)
          break
        case 'ArrowDown':
          e.preventDefault()
          applyVolume((muted ? 0 : volume) - 0.05)
          break
        case 'm':
        case 'M':
          toggleMute()
          break
        case 'f':
        case 'F':
          toggleFullscreen()
          break
        case 'c':
        case 'C':
          cycleSubtitle()
          break
        case 'Escape':
          if (menu) {
            e.preventDefault()
            setMenu(null)
          } else if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => undefined)
          } else {
            e.preventDefault()
            handleClose()
          }
          break
        default:
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- video element handlers -----------------------------------------------------
  const onLoadedMetadata = (e: React.SyntheticEvent<HTMLVideoElement>): void => {
    const v = e.currentTarget
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    lastDurationRef.current = dur
    setDuration(dur)
    v.volume = volume
    v.muted = muted
    try {
      v.playbackRate = speed
    } catch {
      /* ignore */
    }
    if (startAtRef.current > 0) {
      const targetT = startAtRef.current
      startAtRef.current = 0
      const withinRange = targetT < 10 || !dur || targetT < dur - 10
      if (targetT >= 10 && withinRange) {
        // Park at the saved position and let the viewer pick Resume or Start over.
        try {
          v.currentTime = targetT
          lastTimeRef.current = targetT
          setCurrentTime(targetT)
        } catch {
          /* ignore */
        }
        wantPlayRef.current = false
        try {
          v.pause()
        } catch {
          /* ignore */
        }
        promptOpenRef.current = true
        setResumePrompt(targetT)
      } else if (targetT > 0 && withinRange) {
        try {
          v.currentTime = targetT
          lastTimeRef.current = targetT
          setCurrentTime(targetT)
        } catch {
          /* ignore */
        }
      } else {
        wantPlayRef.current = true
      }
    }
  }

  const onCanPlay = (e: React.SyntheticEvent<HTMLVideoElement>): void => {
    setBuffering(false)
    setPhase((p) => (p === 'preparing' ? 'ready' : p))
    const v = e.currentTarget
    if (wantPlayRef.current && v.paused && !v.ended && !endedRef.current) attemptPlay()
  }

  // While "Resume playback?" is open the stream is parked on a paused seek, so the
  // browser may never fire `canplay` until play() is called. Once the frame at the
  // saved position is decodable we can drop the loading card and reveal the player
  // behind the dialog.
  const onLoadedData = (): void => {
    if (!promptOpenRef.current) return
    setBuffering(false)
    setPhase((p) => (p === 'preparing' ? 'ready' : p))
  }

  const onPlaying = (e: React.SyntheticEvent<HTMLVideoElement>): void => {
    setPlaying(true)
    setBuffering(false)
    setNeedsGesture(false)
    setPhase((p) => (p === 'preparing' || p === 'links' || p === 'resolving' ? 'ready' : p))
    if (!historyLoggedRef.current) {
      historyLoggedRef.current = true
      persistRef.current()
      const v = e.currentTarget
      if (!Number.isFinite(lastDurationRef.current) || lastDurationRef.current <= 0) {
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
        if (dur > 0) {
          lastDurationRef.current = dur
          setDuration(dur)
        }
      }
    }
  }

  const onPause = (): void => {
    setPlaying(false)
    persistRef.current()
  }

  const onTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>): void => {
    const v = e.currentTarget
    lastTimeRef.current = v.currentTime
    if (dragTimeRef.current == null) setCurrentTime(v.currentTime)
    if (v.duration && Number.isFinite(v.duration) && Math.abs(v.duration - lastDurationRef.current) > 0.5) {
      lastDurationRef.current = v.duration
      setDuration(v.duration)
    }
  }

  const onProgress = (e: React.SyntheticEvent<HTMLVideoElement>): void => {
    const v = e.currentTarget
    try {
      if (v.buffered.length > 0) setBufferedEnd(v.buffered.end(v.buffered.length - 1))
    } catch {
      /* ignore */
    }
  }

  const onVideoError = (): void => {
    if (!sessionRef.current) return
    handleFatalRef.current('This stream could not be loaded')
  }

  const onEnded = (): void => {
    setPlaying(false)
    setEnded(true)
    setControlsVisible(true)
    persistRef.current()
    if (nextEp && useApp.getState().settings.autoplayNext) setCountdown(5)
  }

  const onStageClick = (): void => {
    if (locked) {
      setControlsVisible(true)
      if (playing && !menu && !ended) armHideTimer()
      return
    }
    if (resumePrompt != null) return
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current)
      clickTimerRef.current = null
      toggleFullscreen()
      return
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null
      togglePlay()
    }, 220)
  }

  // ---- progress bar interaction ------------------------------------------------------
  const barRef = useRef<HTMLDivElement>(null)
  const ratioFromClientX = (clientX: number): number => {
    const el = barRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return clamp((clientX - rect.left) / rect.width, 0, 1)
  }
  const barDuration = duration > 0 ? duration : 0
  const displayTime = dragTime ?? currentTime
  const playedRatio = barDuration > 0 ? clamp(displayTime / barDuration, 0, 1) : 0
  const bufferedRatio = barDuration > 0 ? clamp(bufferedEnd / barDuration, 0, 1) : 0
  const hoverRatio = hoverTime != null && barDuration > 0 ? clamp(hoverTime / barDuration, 0, 1) : null

  const onBarPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (barDuration <= 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const t = ratioFromClientX(e.clientX) * barDuration
    dragTimeRef.current = t
    setDragTime(t)
  }
  const onBarPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (barDuration <= 0) return
    const ratio = ratioFromClientX(e.clientX)
    setHoverTime(ratio * barDuration)
    if (dragTimeRef.current != null) {
      const t = ratio * barDuration
      dragTimeRef.current = t
      setDragTime(t)
    }
  }
  const onBarPointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (dragTimeRef.current != null) {
      const t = dragTimeRef.current
      dragTimeRef.current = null
      setDragTime(null)
      seekTo(t)
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
  const onBarPointerLeave = (): void => setHoverTime(null)

  // ---- derived UI flags ---------------------------------------------------------------
  const overlayVisible = controlsVisible || phase !== 'ready' || ended || menu !== null
  const hideCursor = !overlayVisible && playing && !buffering
  const subs = links?.subtitles ?? []
  const showSubs = subtitleText && !subLoading
  const subtitleBottom = locked || ended ? 46 : overlayVisible ? 212 : 46
  const bottomVisible = overlayVisible && phase === 'ready' && !ended
  const remaining = barDuration > 0 ? Math.max(0, barDuration - displayTime) : 0
  const percent = barDuration > 0 ? Math.round(playedRatio * 100) : 0
  const rawQuality = source?.quality && !/^quality$/i.test(source.quality) ? source.quality : ''
  const qualityText = rawQuality || (source ? sourceBadge(source) : 'Auto')
  const hdProbe = `${rawQuality} ${source?.name ?? ''}`
  const qualityBadge = /(2160|4k)/i.test(hdProbe) ? '4K' : /(1080|720|\bhd\b|fhd)/i.test(hdProbe) ? 'HD' : 'SD'

  return (
    <div
      ref={rootRef}
      className={`player ${hideCursor ? 'hide-cursor' : ''} ${isFullscreen ? 'is-fullscreen' : ''} ${locked ? 'is-locked' : ''}`}
      data-subsize={settings.subtitleSize}
      onMouseMove={onMouseMove}
      onMouseLeave={() => {
        if (playing && !menu && !ended) armHideTimer()
      }}
    >
      {detail && episode && (
        <video
          ref={videoRef}
          className="player-video"
          playsInline
          preload="auto"
          onClick={onStageClick}
          onLoadedMetadata={onLoadedMetadata}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration
            if (Number.isFinite(d) && d > 0) {
              lastDurationRef.current = d
              setDuration(d)
            }
          }}
          onCanPlay={onCanPlay}
          onLoadedData={onLoadedData}
          onPlaying={onPlaying}
          onPlay={() => {
            setPlaying(true)
            setNeedsGesture(false)
          }}
          onPause={onPause}
          onWaiting={() => setBuffering(true)}
          onStalled={() => setBuffering(true)}
          onTimeUpdate={onTimeUpdate}
          onProgress={onProgress}
          onSeeked={(e) => {
            lastTimeRef.current = e.currentTarget.currentTime
            setCurrentTime(e.currentTarget.currentTime)
            setBuffering(false)
          }}
          onEnded={onEnded}
          onError={onVideoError}
        />
      )}

      {phase !== 'ready' && (
        <div
          className="player-backdrop"
          style={{
            backgroundImage:
              detail?.cover || target.cover
                ? `url("${imgUrl(detail?.cover || target.cover, referer)}")`
                : undefined
          }}
        />
      )}
      <div className="player-vignette" aria-hidden="true" />

      {/* Subtitles */}
      {phase === 'ready' && showSubs && (
        <div
          className={`player-subtitle ${settings.subtitleOutline ? 'has-outline' : ''} ${settings.subtitleBackground ? 'has-bg' : ''}`}
          style={{ bottom: subtitleBottom }}
        >
          <span className="player-subtitle-text">{subtitleText}</span>
        </div>
      )}

      {/* Top bar */}
      <div className={`player-top ${overlayVisible ? 'visible' : ''}`}>
        <div className="player-top-left">
          <button
            className="player-glass player-back"
            onClick={handleClose}
            title="Back to browsing (Esc)"
            aria-label="Back to browsing"
          >
            <ArrowLeft size={22} />
          </button>
          <div className="player-titles">
            <div className="player-title">{detail?.title || target.title}</div>
            <div className="player-subline">
              {episode ? epLabel(episode) : 'Preparing…'}
              {detail?.providerName ? ` · ${detail.providerName}` : ''}
            </div>
          </div>
        </div>
        <div className="player-top-right">
          {phase === 'ready' && (
            <span className={`player-state-pill ${buffering ? 'buffering' : playing ? 'playing' : 'paused'}`}>
              <span className="player-state-dot" />
              {buffering ? 'Buffering' : playing ? 'Playing' : 'Paused'}
            </span>
          )}
          <span className="player-clock-pill" title="Position and progress">
            <Clock size={13} />
            <span className="player-clock-time">{formatTime(displayTime)}</span>
            <span className="player-clock-pct">{barDuration > 0 ? `${percent}%` : '--'}</span>
          </span>
          {nextEp && (
            <button
              className="player-glass player-glass-icon"
              onClick={() => playEpisode(nextEp, resumeStartFor(nextEp))}
              title="Next episode"
              aria-label="Next episode"
            >
              <SkipForward size={19} />
            </button>
          )}
          <button
            className="player-glass player-glass-icon"
            onClick={() => toggleMenu('external')}
            title="Open in external player"
            aria-label="Open in external player"
          >
            <MonitorUp size={19} />
          </button>
        </div>
      </div>

      {/* Lock controls (left edge, like Android) */}
      {phase === 'ready' && !ended && (
        <button
          className={`player-lock ${overlayVisible || locked ? 'visible' : ''} ${locked ? 'active' : ''}`}
          onClick={() => {
            if (locked) {
              setLocked(false)
              setControlsVisible(true)
            } else {
              setLocked(true)
              setMenu(null)
              setControlsVisible(false)
            }
          }}
          title={locked ? 'Unlock controls (Esc)' : 'Lock controls'}
          aria-label={locked ? 'Unlock controls' : 'Lock controls'}
        >
          {locked ? <LockOpen size={20} /> : <Lock size={20} />}
        </button>
      )}

      {/* Buffering spinner */}
      {phase === 'ready' && buffering && !ended && (
        <div className="player-center">
          <span className="player-spinner" />
        </div>
      )}

      {/* Autoplay blocked */}
      {phase === 'ready' && needsGesture && !playing && !buffering && !ended && resumePrompt == null && (
        <button
          className="player-bigplay"
          onClick={() => {
            wantPlayRef.current = true
            attemptPlay()
          }}
        >
          <span className="player-bigplay-circle">
            <Play size={38} fill="currentColor" />
          </span>
          <span className="player-bigplay-label">Click to play</span>
        </button>
      )}

      {/* Ended overlay */}
      {ended && phase === 'ready' && (
        <div className="player-ended">
          <div className="player-ended-card">
            <span className="player-ended-kicker">{nextEp ? 'Episode finished' : 'You finished the season'}</span>
            <h2>{detail?.title || target.title}</h2>
            <p>
              {episode ? epLabel(episode) : ''} complete
              {nextEp
                ? countdown != null
                  ? ` · Next episode starts in ${countdown}s`
                  : ''
                : ' — no more episodes are available in this title.'}
            </p>
            <div className="player-ended-actions">
              <button className="btn btn-glass btn-lg" onClick={replay}>
                <RotateCcw size={17} /> Replay
              </button>
              {nextEp && (
                <button className="btn btn-primary btn-lg" onClick={() => playEpisode(nextEp, 0)}>
                  <SkipForward size={17} /> Next episode
                  {countdown != null ? ` (${countdown})` : ''}
                </button>
              )}
              <button className="btn btn-ghost btn-lg" onClick={handleClose}>
                Back to browsing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading / error overlay */}
      {phase !== 'ready' && (
        <div className="player-overlay">
          {phase === 'error' ? (
            <div className="player-error-card">
              <span className="player-error-icon">
                <CircleAlert size={30} />
              </span>
              <h2>Can&apos;t play this right now</h2>
              {episode && (
                <div className="player-error-ep">
                  {epLabel(episode)} · {detail?.providerName}
                </div>
              )}
              <p className="player-error-msg">{error || 'Something went wrong while preparing this episode.'}</p>
              <div className="player-error-actions">
                <button className="btn btn-primary btn-lg" onClick={retry}>
                  <RefreshCw size={17} /> Try again
                </button>
                {links && links.sources.length > 0 && (
                  <button
                    className="btn btn-glass btn-lg"
                    onClick={() => {
                      setControlsVisible(true)
                      setMenu('sources')
                    }}
                  >
                    <Server size={17} /> Choose source ({links.sources.length})
                  </button>
                )}
                <button className="btn btn-ghost btn-lg" onClick={handleClose}>
                  Back
                </button>
              </div>
              {links && links.sources.length > 0 && (
                <div className="player-error-sources">
                  <div className="player-error-sources-title">Or try another source</div>
                  <div className="player-error-source-chips">
                    {links.sources.map((s, i) => (
                      <button
                        key={`${s.url}-${i}`}
                        className={`error-source-chip ${failedSources.includes(i) ? 'failed' : ''}`}
                        onClick={() => selectSource(i)}
                        title={s.url}
                      >
                        {s.name}
                        <span>{sourceBadge(s)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="player-loading-card">
              <div className="player-loader-art">
                <span className="player-loader-ring" />
                <LynxMark size={48} />
              </div>
              <div className="player-loading-title">{detail?.title || target.title}</div>
              <div className="player-loading-status">
                {phase === 'resolving'
                  ? 'Opening title…'
                  : phase === 'links'
                    ? `Finding playable sources${episode ? ` for ${epLabel(episode)}` : ''}…`
                    : source
                      ? `Buffering ${sourceLabel(source)}…`
                      : 'Buffering stream…'}
              </div>
              <div className="player-loading-bar">
                <span />
              </div>
              <div className="player-loading-hint">
                {episode ? `${epLabel(episode)} · ${detail?.providerName}` : target.providerName || target.providerId}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom controls: timeline row → transport → glass pills */}
      <div className={`player-bottom ${bottomVisible ? 'visible' : ''}`}>
        <div className="player-timeline-row">
          <span className="player-remaining" title="Remaining time">
            -{barDuration > 0 ? formatTime(remaining) : '--:--'}
          </span>
          <div
            ref={barRef}
            className={`ptrack ${dragTime != null ? 'dragging' : ''}`}
            onPointerDown={onBarPointerDown}
            onPointerMove={onBarPointerMove}
            onPointerUp={onBarPointerUp}
            onPointerCancel={onBarPointerUp}
            onPointerLeave={onBarPointerLeave}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(barDuration)}
            aria-valuenow={Math.round(displayTime)}
          >
            {hoverRatio != null && (
              <span className="ptrack-tip" style={{ left: `${hoverRatio * 100}%` }}>
                {formatTime(hoverTime ?? 0)}
              </span>
            )}
            <div className="ptrack-rail">
              <div className="ptrack-buffer" style={{ width: `${bufferedRatio * 100}%` }} />
              <div className="ptrack-fill" style={{ width: `${playedRatio * 100}%` }} />
              <div className="ptrack-thumb" style={{ left: `${playedRatio * 100}%` }} />
            </div>
          </div>
          <span className="player-total" title="Total duration">
            {barDuration > 0 ? formatTime(barDuration) : '--:--'}
          </span>
          <button
            className="player-glass player-jump"
            onClick={() => seekBy(90)}
            title="Skip forward 90 seconds"
          >
            <SkipForward size={15} />
            <span>+90s</span>
          </button>
        </div>

        <div className="player-transport">
          <button
            className="player-skip"
            onClick={() => seekBy(-10)}
            title="Back 10 seconds (J)"
            aria-label="Back 10 seconds"
          >
            <RotateCcw size={24} />
            <span className="player-skip-num">10</span>
          </button>
          <button
            className="player-play pc-btn-main"
            onClick={togglePlay}
            title="Play / Pause (Space)"
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={42} fill="currentColor" /> : <Play size={42} fill="currentColor" />}
          </button>
          <button
            className="player-skip"
            onClick={() => seekBy(10)}
            title="Forward 10 seconds (L)"
            aria-label="Forward 10 seconds"
          >
            <RotateCw size={24} />
            <span className="player-skip-num">10</span>
          </button>
        </div>

        <div className="player-controls">
          <div className="player-controls-left">
            <button
              className={`player-pill ${menu === 'speed' ? 'on' : ''}`}
              onClick={() => toggleMenu('speed')}
              title="Playback speed"
            >
              <Gauge size={18} />
              <span>{speed}×</span>
            </button>
            <button
              className={`player-pill ${menu === 'subtitles' ? 'on' : ''} ${subIndex >= 0 ? 'accent' : ''}`}
              onClick={() => toggleMenu('subtitles')}
              title="Subtitles (C)"
            >
              <Captions size={18} />
              <span className="player-pill-label">
                {subIndex >= 0 ? subs[subIndex]?.lang || 'Subs' : 'Subtitles'}
              </span>
              {subs.length > 0 && subIndex < 0 && <span className="player-pill-count">{subs.length}</span>}
            </button>
            <button
              className={`player-pill ${menu === 'sources' ? 'on' : ''}`}
              onClick={() => toggleMenu('sources')}
              title="Quality & sources"
            >
              <span className="quality-badge">{qualityBadge}</span>
              <span className="player-pill-label">{qualityText}</span>
            </button>
            <button
              className={`player-pill ${menu === 'episodes' ? 'on' : ''}`}
              onClick={() => toggleMenu('episodes')}
              title="Episodes"
            >
              <Layers size={18} />
              <span className="player-pill-label">Episodes</span>
            </button>
            <button
              className={`player-pill player-pill-source ${menu === 'sources' ? 'on' : ''}`}
              onClick={() => toggleMenu('sources')}
              title="Switch source"
            >
              <Server size={18} />
              <span className="player-pill-label">{source ? source.name : 'Sources'}</span>
            </button>
            <button
              className={`player-pill player-pill-icon ${menu === 'external' ? 'on' : ''}`}
              onClick={() => toggleMenu('external')}
              title="More — external players"
            >
              <EllipsisVertical size={19} />
            </button>
          </div>

          <div className="player-controls-right">
            <div className="player-volume">
              <button
                className="player-vol-btn"
                onClick={toggleMute}
                title="Mute (M)"
                aria-label="Mute"
              >
                {muted || volume === 0 ? (
                  <VolumeX size={18} />
                ) : volume < 0.5 ? (
                  <Volume1 size={18} />
                ) : (
                  <Volume2 size={18} />
                )}
              </button>
              <input
                className="vol-slider"
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => applyVolume(parseFloat(e.target.value))}
                style={{ '--vol': `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
                aria-label="Volume"
              />
            </div>
            <button
              className="player-glass player-glass-icon"
              onClick={() => void togglePip()}
              title="Picture in picture"
              aria-label="Picture in picture"
            >
              <PictureInPicture2 size={19} />
            </button>
            <button
              className="player-glass player-glass-icon"
              onClick={toggleFullscreen}
              title="Fullscreen (F)"
              aria-label="Fullscreen"
            >
              {isFullscreen ? <Minimize size={19} /> : <Maximize size={19} />}
            </button>
          </div>
        </div>
      </div>

      {/* Resume playback? dialog (Android MOVEXA) */}
      {resumePrompt != null && (
        <div className="player-dialog" role="presentation">
          <div className="resume-card" role="dialog" aria-modal="true" aria-labelledby="resume-title">
            <h2 id="resume-title">Resume playback?</h2>
            <p>Continue from {formatTime(resumePrompt)}?</p>
            <div className="resume-actions">
              <button type="button" className="resume-start" onClick={() => chooseResume(false)}>
                Start over
              </button>
              <button type="button" className="resume-go" onClick={() => chooseResume(true)} autoFocus>
                Resume
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-over menus */}
      {menu && overlayVisible && (
        <div className="player-menu" onMouseDown={(e) => e.stopPropagation()}>
          {menu === 'sources' && (
            <>
              <div className="menu-head">
                <div>
                  <div className="menu-title">Sources</div>
                  <div className="menu-sub">
                    {links?.sources.length ?? 0} available{episode ? ` for ${epLabel(episode)}` : ''}
                  </div>
                </div>
                <button className="icon-btn" onClick={() => setMenu(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="menu-list">
                {(links?.sources ?? []).map((s, i) => {
                  const failed = failedSources.includes(i)
                  const active = i === sourceIndex
                  return (
                    <button
                      key={`${s.url}-${i}`}
                      className={`menu-item ${active ? 'active' : ''} ${failed ? 'failed' : ''}`}
                      onClick={() => selectSource(i)}
                    >
                      <span className="menu-item-main">
                        <span className="menu-item-title">{s.name}</span>
                        <span className="menu-item-sub">
                          {[s.quality, s.source].filter((x) => x && x !== s.name).join(' · ') || 'Video stream'}
                        </span>
                      </span>
                      <span className="menu-item-tail">
                        {failed && !active ? (
                          <span className="pill pill-danger">failed</span>
                        ) : (
                          <span className="pill pill-mono">{sourceBadge(s)}</span>
                        )}
                        {active && <Check size={16} className="menu-check" />}
                      </span>
                    </button>
                  )
                })}
                {(!links || links.sources.length === 0) && <div className="menu-empty">No sources loaded yet.</div>}
              </div>
            </>
          )}

          {menu === 'episodes' && detail && (
            <>
              <div className="menu-head">
                <div>
                  <div className="menu-title">Episodes</div>
                  <div className="menu-sub">
                    {detail.title} · {detail.episodes.length} episode{detail.episodes.length === 1 ? '' : 's'}
                  </div>
                </div>
                <button className="icon-btn" onClick={() => setMenu(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="menu-list">
                {detail.episodes.map((ep) => {
                  const active = episode?.index === ep.index
                  const prog = progressForEpisode(
                    useApp.getState().profileData.progress,
                    target.providerId,
                    target.mediaUrl,
                    ep.index
                  )
                  const partial =
                    prog && !prog.completed && prog.positionSec > 5 && prog.durationSec > 0 && prog.positionSec < prog.durationSec - 10
                  return (
                    <button
                      key={`${ep.index}-${ep.data}`}
                      className={`menu-item ${active ? 'active' : ''}`}
                      onClick={() => {
                        if (active) {
                          setMenu(null)
                          return
                        }
                        playEpisode(ep, resumeStartFor(ep))
                      }}
                    >
                      <span className="menu-ep-num">{ep.number}</span>
                      <span className="menu-item-main">
                        <span className="menu-item-title">{ep.title}</span>
                        <span className="menu-item-sub">
                          {ep.season ? `Season ${ep.season} · ` : ''}
                          {partial && prog ? `Resume at ${formatTime(prog.positionSec)}` : `Episode ${ep.number}`}
                        </span>
                      </span>
                      <span className="menu-item-tail">
                        {active && <span className="pill pill-accent">Now playing</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {menu === 'subtitles' && (
            <>
              <div className="menu-head">
                <div>
                  <div className="menu-title">Subtitles</div>
                  <div className="menu-sub">
                    {subs.length} track{subs.length === 1 ? '' : 's'} from this source
                  </div>
                </div>
                <button className="icon-btn" onClick={() => setMenu(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="menu-list">
                <button className={`menu-item ${subIndex < 0 ? 'active' : ''}`} onClick={() => selectSubtitle(-1)}>
                  <span className="menu-item-main">
                    <span className="menu-item-title">Off</span>
                    <span className="menu-item-sub">Hide subtitles</span>
                  </span>
                  <span className="menu-item-tail">{subIndex < 0 && <Check size={16} className="menu-check" />}</span>
                </button>
                {subs.map((track, i) => (
                  <button
                    key={`${track.url}-${i}`}
                    className={`menu-item ${subIndex === i ? 'active' : ''}`}
                    onClick={() => selectSubtitle(i)}
                  >
                    <span className="menu-item-main">
                      <span className="menu-item-title">{track.lang || `Subtitle track ${i + 1}`}</span>
                      <span className="menu-item-sub">External subtitle</span>
                    </span>
                    <span className="menu-item-tail">
                      {subIndex === i &&
                        (subLoading ? <Loader2 size={15} className="spin" /> : <Check size={16} className="menu-check" />)}
                    </span>
                  </button>
                ))}
                {subs.length === 0 && (
                  <div className="menu-empty">This source did not return any subtitle tracks.</div>
                )}
              </div>
              {(subError || subLoading || subIndex >= 0) && (
                <div className="menu-foot-note">
                  {subLoading && (
                    <span>
                      <Loader2 size={13} className="spin" /> Loading subtitle…
                    </span>
                  )}
                  {subError && <span className="menu-error">{subError}</span>}
                </div>
              )}
              <div className="menu-delay">
                <span className="menu-delay-label">Subtitle delay</span>
                <div className="stepper stepper-sm">
                  <button className="icon-btn" onClick={() => stepSubDelay(-0.5)} title="Show subtitles earlier">
                    −0.5s
                  </button>
                  <span className="stepper-value">
                    {settings.subtitleDelay > 0 ? '+' : ''}
                    {settings.subtitleDelay.toFixed(1)}s
                  </span>
                  <button className="icon-btn" onClick={() => stepSubDelay(0.5)} title="Show subtitles later">
                    +0.5s
                  </button>
                </div>
              </div>
            </>
          )}

          {menu === 'speed' && (
            <>
              <div className="menu-head">
                <div>
                  <div className="menu-title">Playback speed</div>
                  <div className="menu-sub">Current: {speed}×</div>
                </div>
                <button className="icon-btn" onClick={() => setMenu(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="menu-list menu-list-grid">
                {SPEEDS.map((n) => (
                  <button
                    key={n}
                    className={`menu-speed ${speed === n ? 'active' : ''}`}
                    onClick={() => {
                      setSpeed(n)
                      setMenu(null)
                    }}
                  >
                    {n}×
                    {n === 1 && <em>Normal</em>}
                  </button>
                ))}
              </div>
            </>
          )}

          {menu === 'external' && (
            <>
              <div className="menu-head">
                <div>
                  <div className="menu-title">Open in external player</div>
                  <div className="menu-sub">Uses the original stream URL and headers</div>
                </div>
                <button className="icon-btn" onClick={() => setMenu(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="menu-list">
                {(['vlc', 'mpchc', 'mpv'] as ExternalPlayerId[]).map((id) => {
                  const det = extPlayers.find((p) => p.id === id)
                  const found = Boolean(det?.path)
                  const isDefault = settings.externalPlayer === id
                  return (
                    <button
                      key={id}
                      className={`menu-item ${found ? '' : 'failed'}`}
                      disabled={!found || !source}
                      onClick={() => void launchExternal(id)}
                    >
                      <span className="menu-item-main">
                        <span className="menu-item-title">
                          {PLAYER_NAMES[id]} {isDefault && <span className="pill pill-accent">Default</span>}
                        </span>
                        <span className="menu-item-sub">{found ? det?.path : 'Not detected on this PC'}</span>
                      </span>
                      <span className="menu-item-tail">
                        {found ? <span className="pill pill-success">Ready</span> : <span className="pill">Missing</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="menu-foot-note">
                <span>
                  Pauses the built-in player and hands the stream to the selected app. Change the default in Settings →
                  Playback.
                </span>
              </div>
              {source && (
                <div className="menu-ext-now">
                  Sending: <b>{source.name}</b> <span className="pill pill-mono">{sourceBadge(source)}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
