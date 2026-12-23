import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Captions,
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  Loader2,
  Minus,
  Palette,
  Play,
  Plug,
  Plus,
  Puzzle,
  Radio,
  RefreshCw,
  Search as SearchIcon,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Volume2
} from 'lucide-react'
import {
  ACCENTS,
  APP_HOMEPAGE,
  APP_REPO,
  OFFICIAL_REPO_URL,
  accentName,
  type DetectedPlayer,
  type ExternalPlayerId,
  type PosterSize,
  type SubtitleSize
} from '@shared/types'
import { clamp, formatBytes } from '@shared/util'
import { useApp } from '../store/app'
import { Segmented, Select, Toggle } from '../components/controls'
import { Modal } from '../components/Modal'

type Page =
  | 'main'
  | 'appearance'
  | 'playback'
  | 'subtitles'
  | 'providers'
  | 'storage'
  | 'backup'
  | 'about'
  | 'privacy'

const PAGES: Page[] = [
  'main',
  'appearance',
  'playback',
  'subtitles',
  'providers',
  'storage',
  'backup',
  'about',
  'privacy'
]

function parsePage(value: string | null): Page {
  return value && (PAGES as string[]).includes(value) ? (value as Page) : 'main'
}

const PLAYER_NAMES: Record<ExternalPlayerId, string> = {
  off: 'Built-in player',
  vlc: 'VLC media player',
  mpchc: 'MPC-HC',
  mpv: 'mpv'
}

function Row({
  icon,
  title,
  description,
  children,
  stacked = false
}: {
  icon?: ReactNode
  title: string
  description?: ReactNode
  children?: ReactNode
  stacked?: boolean
}): React.JSX.Element {
  return (
    <div className={`setting-row ${stacked ? 'stacked' : ''}`}>
      <div className="setting-text">
        <div className="setting-title">
          {icon && <span className="setting-inline-icon">{icon}</span>}
          {title}
        </div>
        {description && <div className="setting-desc">{description}</div>}
      </div>
      {children && <div className="setting-control">{children}</div>}
    </div>
  )
}

interface SettingsEntry {
  id: Page | 'profiles' | 'sources'
  title: string
  description: string
  icon: ReactNode
  value?: string
  keywords: string
  route?: string
}

interface SettingsGroupDef {
  title: string
  icon: ReactNode
  entries: SettingsEntry[]
}

export function Settings(): React.JSX.Element {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const page = parsePage(params.get('page'))

  const settings = useApp((s) => s.settings)
  const appInfo = useApp((s) => s.appInfo)
  const storage = useApp((s) => s.storage)
  const installed = useApp((s) => s.installed)
  const updateInfo = useApp((s) => s.updateInfo)
  const updateSettings = useApp((s) => s.updateSettings)
  const refreshStorage = useApp((s) => s.refreshStorage)
  const reloadFromDisk = useApp((s) => s.reloadFromDisk)
  const setUpdateInfo = useApp((s) => s.setUpdateInfo)
  const toast = useApp((s) => s.toast)

  const [query, setQuery] = useState('')
  const [players, setPlayers] = useState<DetectedPlayer[]>([])
  const [checking, setChecking] = useState(false)
  const [checkMsg, setCheckMsg] = useState<string | null>(null)
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const volumeTimer = useRef<number | null>(null)

  useEffect(() => {
    void window.movexa.app.detectPlayers().then(setPlayers)
    void refreshStorage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // `?update=1` opens the About page directly (update banner CTA).
  useEffect(() => {
    if (params.get('update') === '1') {
      setParams({ page: 'about' }, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  const go = (next: Page): void => {
    setQuery('')
    if (next === 'main') setParams({}, { replace: false })
    else setParams({ page: next })
    const content = document.querySelector('.content')
    if (content) content.scrollTo({ top: 0, behavior: 'instant' })
  }

  const detectedPath = (id: ExternalPlayerId): string | null => players.find((p) => p.id === id)?.path ?? null

  const extOptions: { value: ExternalPlayerId; label: string }[] = (['off', 'vlc', 'mpchc', 'mpv'] as ExternalPlayerId[]).map(
    (id) => {
      if (id === 'off') return { value: id, label: 'Off — use the built-in player' }
      const found = detectedPath(id)
      return { value: id, label: `${PLAYER_NAMES[id]}${found ? '' : ' (not detected)'}` }
    }
  )

  const commitVolume = (value: number): void => {
    if (volumeTimer.current) window.clearTimeout(volumeTimer.current)
    volumeTimer.current = window.setTimeout(() => {
      void updateSettings({ defaultVolume: clamp(value, 0, 1) })
    }, 220)
  }

  const checkUpdates = async (): Promise<void> => {
    setChecking(true)
    setCheckMsg(null)
    try {
      const info = await window.movexa.app.checkUpdate()
      if (info) {
        setUpdateInfo(info)
        setCheckMsg(`Version ${info.version} is available.`)
      } else {
        setCheckMsg(`You're up to date on v${appInfo?.version ?? '0.1.0'}.`)
      }
    } catch (err) {
      setCheckMsg(err instanceof Error ? err.message : 'Update check failed.')
    } finally {
      setChecking(false)
    }
  }

  const exportBackup = async (): Promise<void> => {
    setBackupBusy('export')
    try {
      const res = await window.movexa.backup.export()
      if (res.ok) toast(`Backup saved to ${res.path}`, 'success')
      else if (!res.canceled) toast(res.error || 'Export failed', 'error')
    } finally {
      setBackupBusy(null)
    }
  }

  const importBackup = async (): Promise<void> => {
    setBackupBusy('import')
    setImportOpen(false)
    try {
      const res = await window.movexa.backup.import()
      if (res.ok) {
        await reloadFromDisk()
        toast(
          `Backup restored — ${res.backup.profiles.length} profile${res.backup.profiles.length === 1 ? '' : 's'}`,
          'success'
        )
      } else if (!res.canceled) {
        toast(res.error || 'Import failed', 'error')
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Import failed', 'error')
    } finally {
      setBackupBusy(null)
    }
  }

  const clearCache = async (): Promise<void> => {
    setClearOpen(false)
    try {
      await window.movexa.system.clearCache()
      await refreshStorage()
      toast('Image cache cleared', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not clear cache', 'error')
    }
  }

  const openLink = (url: string): void => {
    void window.movexa.app.openExternal(url)
  }

  const stepDelay = (delta: number): void => {
    const next = Math.round(clamp(settings.subtitleDelay + delta, -30, 30) * 10) / 10
    void updateSettings({ subtitleDelay: next })
  }

  const showBanner = Boolean(updateInfo && settings.dismissedUpdateVersion !== updateInfo.version)

  const groups = useMemo<SettingsGroupDef[]>(() => {
    const cacheValue = storage ? formatBytes(storage.cacheBytes) : '…'
    return [
      {
        title: 'Personalise',
        icon: <Palette size={15} />,
        entries: [
          {
            id: 'appearance',
            title: 'Appearance',
            description: 'Accent colour, poster size and motion',
            icon: <Palette size={19} />,
            value: accentName(settings.accent),
            keywords: 'accent colour color theme poster size motion animation violet amoled'
          },
          {
            id: 'playback',
            title: 'Playback',
            description: 'Autoplay, resume, quality, speed and external players',
            icon: <Play size={19} />,
            value: `${settings.defaultSpeed}×`,
            keywords: 'autoplay resume quality speed volume vlc mpv mpc skip seek player'
          },
          {
            id: 'subtitles',
            title: 'Subtitles',
            description: 'Text size, outline, background and delay',
            icon: <Captions size={19} />,
            value: settings.subtitleSize.toUpperCase(),
            keywords: 'captions subtitle size outline background delay sync'
          }
        ]
      },
      {
        title: 'Library',
        icon: <Users size={15} />,
        entries: [
          {
            id: 'profiles',
            title: 'Profiles',
            description: 'Manage who is watching on this PC',
            icon: <Users size={19} />,
            keywords: 'profiles users avatars kids switch account',
            route: '/profiles'
          },
          {
            id: 'providers',
            title: 'Providers',
            description: 'Installed sources, manifest and NSFW visibility',
            icon: <Puzzle size={19} />,
            value: `${installed.length} installed`,
            keywords: 'providers sources manifest repository install nsfw plugins extensions'
          }
        ]
      },
      {
        title: 'Data',
        icon: <HardDrive size={15} />,
        entries: [
          {
            id: 'storage',
            title: 'Storage',
            description: 'Image cache, provider scripts and data folder',
            icon: <HardDrive size={19} />,
            value: cacheValue,
            keywords: 'storage cache clear images data folder disk space'
          },
          {
            id: 'backup',
            title: 'Backup & restore',
            description: 'Export or import profiles, list, progress and history',
            icon: <Download size={19} />,
            keywords: 'backup restore export import json'
          },
          {
            id: 'privacy',
            title: 'Privacy & content',
            description: 'Incognito, NSFW providers and what leaves this PC',
            icon: <Shield size={19} />,
            keywords: 'privacy incognito nsfw telemetry data content'
          }
        ]
      },
      {
        title: 'App',
        icon: <Info size={15} />,
        entries: [
          {
            id: 'about',
            title: 'About MOVEXA',
            description: 'Version, updates, links and license',
            icon: <Info size={19} />,
            value: `v${appInfo?.version ?? '0.1.0'}`,
            keywords: 'about version update check links github license credits movexa'
          }
        ]
      }
    ]
  }, [settings.accent, settings.defaultSpeed, settings.subtitleSize, installed.length, storage, appInfo?.version])

  const needle = query.trim().toLowerCase()
  const filteredGroups = useMemo(() => {
    if (!needle) return groups
    return groups
      .map((g) => ({
        ...g,
        entries: g.entries.filter(
          (e) => e.title.toLowerCase().includes(needle) || e.keywords.includes(needle) || e.description.toLowerCase().includes(needle)
        )
      }))
      .filter((g) => g.entries.length > 0)
  }, [groups, needle])

  const openEntry = (entry: SettingsEntry): void => {
    if (entry.route) navigate(entry.route)
    else go(entry.id as Page)
  }

  const updateBanner = showBanner && updateInfo && (
    <div className="update-banner">
      <span className="update-banner-icon">
        <Sparkles size={18} />
      </span>
      <div className="update-banner-text">
        <strong>MOVEXA {updateInfo.version} is available</strong>
        <span>
          You&apos;re on v{appInfo?.version}.{' '}
          {updateInfo.publishedAt ? `Published ${updateInfo.publishedAt.slice(0, 10)}.` : ''}
        </span>
      </div>
      <div className="update-banner-actions">
        {updateInfo.downloadUrl && (
          <button className="btn btn-primary btn-sm" onClick={() => openLink(updateInfo.downloadUrl!)}>
            <Download size={14} /> Download
          </button>
        )}
        <button className="btn btn-glass btn-sm" onClick={() => openLink(updateInfo.url)}>
          <ExternalLink size={14} /> Release notes
        </button>
        <button
          className="icon-btn"
          title="Dismiss"
          onClick={() => {
            void updateSettings({ dismissedUpdateVersion: updateInfo.version })
            setUpdateInfo(null)
          }}
        >
          ×
        </button>
      </div>
    </div>
  )

  /* ------------------------------------------------------------------ */
  /* Main list                                                          */
  /* ------------------------------------------------------------------ */

  if (page === 'main') {
    return (
      <div className="screen settings-screen">
        <div className="settings-top">
          <button className="search-back" onClick={() => navigate(-1)} title="Back" aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <div className="settings-top-text">
            <h1 className="settings-title">Settings</h1>
            <p className="settings-sub">Tune how MOVEXA looks, plays and keeps your data. Saved on this PC.</p>
          </div>
        </div>

        {updateBanner}

        <div className="settings-search">
          <SearchIcon size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search settings… (accent, subtitles, cache, updates)"
            spellCheck={false}
          />
          {query && (
            <button className="icon-btn" style={{ width: 30, height: 30 }} onClick={() => setQuery('')} title="Clear">
              ×
            </button>
          )}
        </div>

        {filteredGroups.length === 0 ? (
          <div className="src-empty-hint">No settings match “{query}”. Try “theme”, “cache”, “updates” or “subtitles”.</div>
        ) : (
          <div className="settings-groups">
            {filteredGroups.map((g) => (
              <section className="settings-group" key={g.title}>
                <div className="settings-group-head">
                  {g.icon}
                  <h2>{g.title}</h2>
                </div>
                <div className="settings-card">
                  {g.entries.map((e) => (
                    <button key={e.id} className="settings-link-row" onClick={() => openEntry(e)}>
                      <span className="setting-icon-tile">{e.icon}</span>
                      <span className="settings-link-text">
                        <span className="settings-link-title">{e.title}</span>
                        <span className="settings-link-desc">{e.description}</span>
                      </span>
                      {e.value && <span className="settings-link-value">{e.value}</span>}
                      <ChevronRight size={17} className="settings-link-chevron" />
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    )
  }

  /* ------------------------------------------------------------------ */
  /* Subpages                                                           */
  /* ------------------------------------------------------------------ */

  const SUB_TITLES: Record<Exclude<Page, 'main'>, { title: string; sub: string }> = {
    appearance: { title: 'Appearance', sub: 'Pick one of 24 MOVEXA accents, poster scale and motion.' },
    playback: { title: 'Playback', sub: 'Control how episodes start, resolve and play.' },
    subtitles: { title: 'Subtitles', sub: 'Style the built-in subtitle overlay.' },
    providers: { title: 'Providers', sub: 'Sources come from manifests and run sandboxed.' },
    storage: { title: 'Storage', sub: 'Everything MOVEXA keeps on this PC.' },
    backup: { title: 'Backup & restore', sub: 'One JSON file for profiles, lists, progress and settings.' },
    about: { title: 'About MOVEXA', sub: 'Windows Edition — built from scratch, GPL-3.0-or-later.' },
    privacy: { title: 'Privacy & content', sub: 'What is saved, what is hidden and what leaves this PC.' }
  }

  const meta = SUB_TITLES[page]

  return (
    <div className="screen settings-screen">
      <div className="settings-top">
        <button className="search-back" onClick={() => go('main')} title="Back to Settings" aria-label="Back to Settings">
          <ArrowLeft size={20} />
        </button>
        <div className="settings-top-text">
          <h1 className="settings-title">{meta.title}</h1>
          <p className="settings-sub">{meta.sub}</p>
        </div>
      </div>

      <div className="settings-subpage">
        {page === 'appearance' && (
          <>
            <div className="settings-card pad">
              <Row
                title="Accent colour"
                description="Used for highlights, buttons, progress bars and focus rings. 24 presets — Violet is the default."
                stacked
              >
                <div className="accent-grid">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.id}
                      className={`accent-swatch ${settings.accent === a.id ? 'active' : ''}`}
                      onClick={() => void updateSettings({ accent: a.id })}
                      title={a.name}
                    >
                      <span className="accent-dot" style={{ background: a.color }} />
                      <span className="accent-label">{a.name}</span>
                      {settings.accent === a.id && <Check size={14} className="accent-check" />}
                    </button>
                  ))}
                </div>
              </Row>
              <Row title="Poster size" description="Scales poster cards across Home, Search and Library rails.">
                <Segmented<PosterSize>
                  value={settings.posterSize}
                  onChange={(v) => void updateSettings({ posterSize: v })}
                  options={[
                    { value: 'compact', label: 'Compact' },
                    { value: 'comfortable', label: 'Cozy' },
                    { value: 'large', label: 'Large' }
                  ]}
                />
              </Row>
              <Row title="Reduce motion" description="Skip carousel auto-advance, hover lifts and most transitions.">
                <Toggle
                  checked={settings.reduceMotion}
                  onChange={(v) => void updateSettings({ reduceMotion: v })}
                  label="Reduce motion"
                />
              </Row>
            </div>
            <div className="settings-subpage-foot">
              <span className="kbd-hint">
                <kbd>Esc</kbd> dialogs close · <kbd>Ctrl</kbd> + <kbd>K</kbd> search
              </span>
            </div>
          </>
        )}

        {page === 'playback' && (
          <div className="settings-card pad">
            <Row title="Autoplay next episode" description="Start the next episode automatically when one finishes.">
              <Toggle
                checked={settings.autoplayNext}
                onChange={(v) => void updateSettings({ autoplayNext: v })}
                label="Autoplay next episode"
              />
            </Row>
            <Row title="Resume where you left off" description="Continue unfinished episodes from the saved position.">
              <Toggle
                checked={settings.resumeOnPlay}
                onChange={(v) => void updateSettings({ resumeOnPlay: v })}
                label="Resume playback"
              />
            </Row>
            <Row
              title="Preferred quality"
              description="Picks the closest matching source when a provider returns several."
            >
              <Select
                value={settings.preferredQuality}
                onChange={(v) => void updateSettings({ preferredQuality: v })}
                options={[
                  { value: 'auto', label: 'Auto (best available)' },
                  { value: '1080p', label: '1080p Full HD' },
                  { value: '720p', label: '720p HD' },
                  { value: '480p', label: '480p SD' }
                ]}
              />
            </Row>
            <Row title="Default speed" description="Playback rate applied when a new episode starts.">
              <Select
                value={String(settings.defaultSpeed)}
                onChange={(v) => void updateSettings({ defaultSpeed: parseFloat(v) })}
                options={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => ({
                  value: String(n),
                  label: `${n}×${n === 1 ? ' (normal)' : ''}`
                }))}
              />
            </Row>
            <Row title="Skip step" description="How far the arrow keys and skip buttons jump.">
              <Select
                value={String(settings.seekStep)}
                onChange={(v) => void updateSettings({ seekStep: parseInt(v, 10) })}
                options={[5, 10, 15, 30].map((n) => ({ value: String(n), label: `${n} seconds` }))}
              />
            </Row>
            <Row
              icon={<Volume2 size={15} />}
              title="Default volume"
              description={`${Math.round(settings.defaultVolume * 100)}% — applied when the player opens.`}
            >
              <div className="slider-wrap">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={settings.defaultVolume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    // Update the UI immediately and persist shortly after.
                    useApp.setState({ settings: { ...useApp.getState().settings, defaultVolume: v } })
                    commitVolume(v)
                  }}
                  aria-label="Default volume"
                />
                <span className="slider-value">{Math.round(settings.defaultVolume * 100)}%</span>
              </div>
            </Row>
            <Row
              title="External player"
              description={
                settings.externalPlayer === 'off'
                  ? 'Play inside MOVEXA with the built-in player.'
                  : detectedPath(settings.externalPlayer)
                    ? `${PLAYER_NAMES[settings.externalPlayer]} detected at ${detectedPath(settings.externalPlayer)}`
                    : `${PLAYER_NAMES[settings.externalPlayer]} was not found in the usual install locations.`
              }
            >
              <Select
                value={settings.externalPlayer}
                onChange={(v) => void updateSettings({ externalPlayer: v })}
                options={extOptions}
              />
            </Row>
          </div>
        )}

        {page === 'subtitles' && (
          <>
            <div className="settings-card pad">
              <Row title="Subtitle size" description="Applies to the built-in subtitle renderer.">
                <Segmented<SubtitleSize>
                  value={settings.subtitleSize}
                  size="sm"
                  onChange={(v) => void updateSettings({ subtitleSize: v })}
                  options={[
                    { value: 'sm', label: 'S' },
                    { value: 'md', label: 'M' },
                    { value: 'lg', label: 'L' },
                    { value: 'xl', label: 'XL' }
                  ]}
                />
              </Row>
              <Row
                title="Text outline"
                description="Adds a crisp dark outline so subtitles stay readable on bright scenes."
              >
                <Toggle
                  checked={settings.subtitleOutline}
                  onChange={(v) => void updateSettings({ subtitleOutline: v })}
                  label="Subtitle outline"
                />
              </Row>
              <Row title="Text background" description="Draws a soft translucent box behind each subtitle line.">
                <Toggle
                  checked={settings.subtitleBackground}
                  onChange={(v) => void updateSettings({ subtitleBackground: v })}
                  label="Subtitle background"
                />
              </Row>
              <Row
                title="Subtitle delay"
                description="Positive values show subtitles later, negative values earlier. Adjustable in the player too."
              >
                <div className="stepper">
                  <button className="icon-btn" onClick={() => stepDelay(-0.5)} title="Subtitles earlier">
                    <Minus size={15} />
                  </button>
                  <span className="stepper-value">
                    {settings.subtitleDelay > 0 ? '+' : ''}
                    {settings.subtitleDelay.toFixed(1)}s
                  </span>
                  <button className="icon-btn" onClick={() => stepDelay(0.5)} title="Subtitles later">
                    <Plus size={15} />
                  </button>
                  {settings.subtitleDelay !== 0 && (
                    <button className="link-btn" onClick={() => void updateSettings({ subtitleDelay: 0 })}>
                      Reset
                    </button>
                  )}
                </div>
              </Row>
            </div>
            <div
              className={`sub-preview sub-size-${settings.subtitleSize} ${settings.subtitleOutline ? 'outline' : ''} ${
                settings.subtitleBackground ? 'bg' : ''
              }`}
            >
              <span>Subtitles look like this while you watch.</span>
            </div>
          </>
        )}

        {page === 'providers' && (
          <div className="settings-card pad">
            <Row
              icon={<Plug size={15} />}
              title="Installed sources"
              description={
                installed.length === 0
                  ? 'No providers installed yet. Install sources from the official manifest to start browsing.'
                  : `${installed.length} provider${installed.length === 1 ? '' : 's'} installed: ${installed
                      .map((p) => p.name)
                      .join(', ')}`
              }
            >
              <button className="btn btn-primary btn-sm" onClick={() => navigate('/sources')}>
                <Puzzle size={14} /> Open Sources
              </button>
            </Row>
            <Row
              title="Show NSFW providers"
              description="Reveal providers marked as NSFW in the manifest. Hidden in Sources and Search when off."
            >
              <Toggle
                checked={settings.showNsfw}
                onChange={(v) => void updateSettings({ showNsfw: v })}
                label="Show NSFW providers"
              />
            </Row>
            <Row
              icon={<Radio size={15} />}
              title="Official manifest"
              description={<span className="mono-break">{OFFICIAL_REPO_URL}</span>}
            >
              <button className="btn btn-glass btn-sm" onClick={() => navigate('/sources')}>
                Manage repository
              </button>
            </Row>
            <Row
              title="How providers run"
              description="Every script is pinned by SHA-256, loaded in a sandboxed worker with no Node access, and only reaches the network through MOVEXA's host bridge."
            />
          </div>
        )}

        {page === 'storage' && (
          <div className="settings-card pad">
            <Row
              title="Local cache"
              description={
                <>
                  Images: <strong>{storage ? formatBytes(storage.cacheBytes) : '…'}</strong> · Provider scripts:{' '}
                  <strong>{storage ? formatBytes(storage.providersBytes) : '…'}</strong>
                </>
              }
            >
              <div className="btn-row">
                <button className="btn btn-glass btn-sm btn-danger-ghost" onClick={() => setClearOpen(true)}>
                  <Trash2 size={14} /> Clear image cache
                </button>
              </div>
            </Row>
            <Row
              icon={<FolderOpen size={15} />}
              title="Data folder"
              description={<span className="mono-break">{appInfo?.dataDir || '…'}</span>}
            >
              <button className="btn btn-glass btn-sm" onClick={() => void window.movexa.app.openDataDir()}>
                <FolderOpen size={14} /> Open folder
              </button>
            </Row>
            <Row
              title="Runtime"
              description={`Electron ${appInfo?.electron ?? '—'} · Chromium ${appInfo?.chrome ?? '—'} · ${appInfo?.platform ?? 'win32'}`}
            />
          </div>
        )}

        {page === 'backup' && (
          <div className="settings-card pad">
            <Row
              icon={<Download size={15} />}
              title="Export backup"
              description="Write profiles, My List, Continue Watching, history, settings and installed provider list into one JSON file."
            >
              <button className="btn btn-primary btn-sm" onClick={() => void exportBackup()} disabled={backupBusy !== null}>
                {backupBusy === 'export' ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
                Export backup
              </button>
            </Row>
            <Row
              icon={<Upload size={15} />}
              title="Import backup"
              description="Restore a MOVEXA backup file. Existing profiles and data are replaced by the file's contents."
            >
              <button
                className="btn btn-glass btn-sm"
                onClick={() => setImportOpen(true)}
                disabled={backupBusy !== null}
              >
                {backupBusy === 'import' ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                Import backup…
              </button>
            </Row>
          </div>
        )}

        {page === 'about' && (
          <>
            {updateBanner}
            <div className="settings-card pad">
              <div className="about-head" style={{ padding: '14px 0' }}>
                <div className="about-brand">
                  <div className="about-word">MOVEXA</div>
                  <div className="about-version">
                    Windows Edition · v{appInfo?.version ?? '0.1.0'} · GPL-3.0-or-later
                  </div>
                  <div className="about-runtime">
                    Electron {appInfo?.electron ?? '—'} · Chromium {appInfo?.chrome ?? '—'} · {appInfo?.platform ?? 'win32'}
                  </div>
                </div>
                <div className="about-check">
                  <button className="btn btn-primary btn-sm" onClick={() => void checkUpdates()} disabled={checking}>
                    {checking ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                    {checking ? 'Checking…' : 'Check for updates'}
                  </button>
                  {checkMsg && (
                    <span className={`about-check-msg ${updateInfo ? 'ok' : ''}`}>
                      {updateInfo ? <Check size={13} /> : <CircleAlert size={13} />} {checkMsg}
                    </span>
                  )}
                </div>
              </div>
              <Row
                title="Links"
                description="MOVEXA is open source. Providers are pulled from a separate community manifest."
              >
                <div className="btn-row">
                  <button className="btn btn-glass btn-sm" onClick={() => openLink(APP_REPO)}>
                    <ExternalLink size={14} /> MOVEXA-Windows
                  </button>
                  <button
                    className="btn btn-glass btn-sm"
                    onClick={() => openLink(OFFICIAL_REPO_URL.replace('/main/index.json', ''))}
                  >
                    <Globe size={14} /> MOVEXA-PROVIDERS
                  </button>
                  <button className="btn btn-glass btn-sm" onClick={() => openLink(APP_HOMEPAGE)}>
                    <ExternalLink size={14} /> Website
                  </button>
                </div>
              </Row>
              <Row
                title="License"
                description="GNU General Public License v3.0 or later. MOVEXA is free software — you can redistribute and modify it under the same license."
              />
            </div>
          </>
        )}

        {page === 'privacy' && (
          <div className="settings-card pad">
            <Row
              title="Incognito mode"
              description="Pause saving progress and watch history. Anything saved earlier stays as it is."
            >
              <Toggle
                checked={settings.incognito}
                onChange={(v) => void updateSettings({ incognito: v })}
                label="Incognito mode"
              />
            </Row>
            <Row
              title="Show NSFW providers"
              description="Reveal providers marked as NSFW in the manifest. Up to you — nothing is filtered for you otherwise."
            >
              <Toggle
                checked={settings.showNsfw}
                onChange={(v) => void updateSettings({ showNsfw: v })}
                label="Show NSFW providers"
              />
            </Row>
            <div className="privacy-note">
              <Shield size={16} />
              <div>
                <strong>Private by design.</strong> No accounts, no analytics, no telemetry. MOVEXA talks only to the
                provider repository you configure, the providers you install, their media/image hosts, and — if enabled
                — GitHub&apos;s release API to check for updates. Your profiles, library and preferences never leave
                this PC.
              </div>
            </div>
          </div>
        )}
      </div>

      {clearOpen && (
        <Modal
          title="Clear image cache?"
          onClose={() => setClearOpen(false)}
          footer={
            <>
              <button className="btn btn-glass" onClick={() => setClearOpen(false)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={() => void clearCache()}>
                <Trash2 size={15} /> Clear cache
              </button>
            </>
          }
        >
          <p className="modal-text">
            Cached posters and backdrops ({storage ? formatBytes(storage.cacheBytes) : '…'}) will be deleted. They are
            downloaded again automatically the next time you browse.
          </p>
        </Modal>
      )}

      {importOpen && (
        <Modal
          title="Import backup?"
          onClose={() => setImportOpen(false)}
          footer={
            <>
              <button className="btn btn-glass" onClick={() => setImportOpen(false)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={() => void importBackup()}>
                <Upload size={15} /> Choose file &amp; restore
              </button>
            </>
          }
        >
          <p className="modal-text">
            Restoring a backup replaces <strong>all current profiles, lists, progress, history, settings</strong> and the
            installed provider list with the contents of the backup file.
          </p>
        </Modal>
      )}
    </div>
  )
}
