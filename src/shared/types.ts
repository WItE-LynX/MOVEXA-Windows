// Shared types for MOVEXA for Windows. Used by main, preload and renderer.

export const OFFICIAL_REPO_URL =
  'https://raw.githubusercontent.com/WItE-LynX/movexa-providers/main/index.json'

export const APP_REPO = 'https://github.com/WItE-LynX/MOVEXA-Windows'
export const APP_HOMEPAGE = 'https://wite-lynx.github.io/MOVEXA/'

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

export interface ProviderManifestEntry {
  id: string
  name: string
  lang?: string
  type?: string
  version?: string
  description?: string
  domain?: string
  icon?: string
  url: string
  sha256?: string
  nsfw?: boolean
}

export interface ProviderManifest {
  schema?: string
  providerRuntime?: string
  name?: string
  author?: string
  version?: string
  updatedAt?: string
  homepage?: string
  sources: ProviderManifestEntry[]
}

export interface RepoState {
  repoUrl: string
  fetchedAt: number | null
  manifest: ProviderManifest | null
  error: string | null
}

export interface InstalledProvider {
  id: string
  name: string
  version: string
  type: string
  lang: string
  description: string
  domain: string
  sourceUrl: string
  iconUrl: string
  nsfw: boolean
  repoUrl: string
  sha256: string
  installedAt: number
  updatedAt: number
  enabled: boolean
  info?: Record<string, unknown>
}

export interface MediaItem {
  key: string
  providerId: string
  providerName: string
  title: string
  url: string
  cover?: string
  type?: string
  quality?: string
  score?: string
}

export interface HomeRow {
  /** Local unique key: `${providerId}:${rowId}` */
  id: string
  /** Provider-side row id passed back to getHomePage(rowId, page). */
  rowId: string
  title: string
  providerId: string
  providerName: string
  paged: boolean
  items: MediaItem[]
}

export interface Episode {
  index: number
  number: number
  season?: number
  title: string
  data: string
}

export interface MediaDetail {
  providerId: string
  providerName: string
  title: string
  url: string
  cover?: string
  description?: string
  year?: number
  type?: string
  episodes: Episode[]
  subCount?: number
  dubCount?: number
}

export interface StreamSource {
  url: string
  name: string
  quality?: string
  isM3u8: boolean
  isDash?: boolean
  source?: string
  referer?: string
  headers?: Record<string, string>
}

export interface SubtitleTrack {
  url: string
  lang?: string
}

export interface PlayLinks {
  sources: StreamSource[]
  subtitles: SubtitleTrack[]
}

export interface ProviderTestResult {
  providerId: string
  ok: boolean
  ms: number
  message: string
  results?: number
}

export interface HomePageResult {
  providerId: string
  rows: HomeRow[]
  error?: string
}

// ---------------------------------------------------------------------------
// Library / progress / history / profiles
// ---------------------------------------------------------------------------

export interface LibraryEntry {
  id: string
  providerId: string
  providerName: string
  title: string
  url: string
  cover?: string
  type?: string
  year?: number
  description?: string
  addedAt: number
}

export interface ProgressEntry {
  id: string
  providerId: string
  providerName: string
  title: string
  url: string
  cover?: string
  type?: string
  episodeIndex: number
  episodeNumber: number
  episodeTitle: string
  season?: number
  positionSec: number
  durationSec: number
  updatedAt: number
  completed: boolean
}

export interface HistoryEntry {
  id: string
  providerId: string
  providerName: string
  title: string
  url: string
  cover?: string
  type?: string
  episodeNumber: number
  episodeTitle: string
  watchedAt: number
  positionSec: number
  durationSec: number
  completed: boolean
}

export interface ProfileData {
  library: LibraryEntry[]
  progress: ProgressEntry[]
  history: HistoryEntry[]
}

export interface Profile {
  id: string
  name: string
  /** 'letter' | 'art:01'..'art:46' | legacy keys ('lynx', 'snow', …). */
  avatar: string
  /** Optional profile backdrop (`profile_01.webp`..`profile_46.webp`). */
  background?: string
  kids: boolean
  createdAt: number
}

export interface BackupFile {
  app: 'MOVEXA'
  version: 1
  exportedAt: number
  settings?: Partial<Settings>
  profiles: Profile[]
  data: Record<string, ProfileData>
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** The 24 Android MOVEXA accent presets (Violet is the default, index 2). */
export const ACCENTS = [
  { id: 'coral', name: 'Coral', color: '#FF4D57' },
  { id: 'blue', name: 'Blue', color: '#4D8DFF' },
  { id: 'violet', name: 'Violet', color: '#9B6DFF' },
  { id: 'emerald', name: 'Emerald', color: '#32D583' },
  { id: 'amber', name: 'Amber', color: '#FFB020' },
  { id: 'rose', name: 'Rose', color: '#FF5FA2' },
  { id: 'cyan', name: 'Cyan', color: '#3DD6D0' },
  { id: 'crimson', name: 'Crimson', color: '#F04438' },
  { id: 'ocean', name: 'Ocean', color: '#2E7DD1' },
  { id: 'teal', name: 'Teal', color: '#14B8A6' },
  { id: 'mint', name: 'Mint', color: '#5EE0A0' },
  { id: 'lime', name: 'Lime', color: '#A3D93C' },
  { id: 'olive', name: 'Olive', color: '#8A9A3B' },
  { id: 'sand', name: 'Sand', color: '#D8B978' },
  { id: 'peach', name: 'Peach', color: '#FF9A6B' },
  { id: 'orange', name: 'Orange', color: '#FF7A1A' },
  { id: 'rust', name: 'Rust', color: '#C25A34' },
  { id: 'magenta', name: 'Magenta', color: '#E04FC4' },
  { id: 'fuchsia', name: 'Fuchsia', color: '#B84DFF' },
  { id: 'lavender', name: 'Lavender', color: '#B8A6FF' },
  { id: 'indigo', name: 'Indigo', color: '#5C6BFF' },
  { id: 'steel', name: 'Steel', color: '#7C8FA6' },
  { id: 'graphite', name: 'Graphite', color: '#9AA0A8' },
  { id: 'gold', name: 'Gold', color: '#E8C45A' }
] as const

export type AccentId = (typeof ACCENTS)[number]['id']
export const DEFAULT_ACCENT: AccentId = 'violet'
/** Old Windows-build accent ids migrate onto Android presets. */
export const LEGACY_ACCENTS: Record<string, AccentId> = {
  amethyst: 'violet',
  frost: 'lavender'
}
export const ACCENT_IDS: string[] = ACCENTS.map((a) => a.id)
export function resolveAccent(value: unknown, fallback: AccentId = DEFAULT_ACCENT): AccentId {
  if (typeof value !== 'string') return fallback
  if (ACCENT_IDS.includes(value)) return value as AccentId
  return LEGACY_ACCENTS[value] ?? fallback
}
export function accentColor(id: AccentId): string {
  return ACCENTS.find((a) => a.id === id)?.color ?? '#9B6DFF'
}
export function accentName(id: AccentId): string {
  return ACCENTS.find((a) => a.id === id)?.name ?? 'Violet'
}

export const PROFILE_ARTS = Array.from(
  { length: 46 },
  (_, i) => `profile_${String(i + 1).padStart(2, '0')}.webp`
)
/** Accepted profile.background values. */
export function sanitizeProfileBackground(value: unknown): string | undefined {
  return typeof value === 'string' && PROFILE_ARTS.includes(value) ? value : undefined
}
const AVATAR_RE = /^(art:(0[1-9]|[1-3]\d|4[0-6])|letter|lynx|snow|aurora|sassy|xeia|ember|frost|moon)$/
/** Accepted profile.avatar values: 'letter', 'art:01'..'art:46' or legacy keys. */
export function sanitizeProfileAvatar(value: unknown, fallback = 'letter'): string {
  return typeof value === 'string' && AVATAR_RE.test(value) ? value : fallback
}

export type PosterSize = 'compact' | 'comfortable' | 'large'
export type SubtitleSize = 'sm' | 'md' | 'lg' | 'xl'
export type ExternalPlayerId = 'off' | 'vlc' | 'mpchc' | 'mpv'

export interface WindowBounds {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

export interface Settings {
  accent: AccentId
  reduceMotion: boolean
  posterSize: PosterSize
  sidebarCollapsed: boolean
  autoplayNext: boolean
  defaultSpeed: number
  defaultVolume: number
  resumeOnPlay: boolean
  seekStep: number
  subtitleSize: SubtitleSize
  subtitleOutline: boolean
  subtitleBackground: boolean
  subtitleDelay: number
  preferredQuality: 'auto' | '1080p' | '720p' | '480p'
  externalPlayer: ExternalPlayerId
  showNsfw: boolean
  incognito: boolean
  onboardingDone: boolean
  activeProfileId: string
  providersRepoUrl: string
  windowBounds?: WindowBounds
  checkUpdates: boolean
  dismissedUpdateVersion?: string
}

export const DEFAULT_SETTINGS: Settings = {
  accent: DEFAULT_ACCENT,
  reduceMotion: false,
  posterSize: 'comfortable',
  sidebarCollapsed: false,
  autoplayNext: true,
  defaultSpeed: 1,
  defaultVolume: 1,
  resumeOnPlay: true,
  seekStep: 10,
  subtitleSize: 'md',
  subtitleOutline: true,
  subtitleBackground: true,
  subtitleDelay: 0,
  preferredQuality: 'auto',
  externalPlayer: 'off',
  showNsfw: false,
  incognito: false,
  onboardingDone: false,
  activeProfileId: '',
  providersRepoUrl: OFFICIAL_REPO_URL,
  checkUpdates: true
}

// ---------------------------------------------------------------------------
// App info / playback / misc
// ---------------------------------------------------------------------------

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  platform: string
  dataDir: string
  proxyBase: string
  isDev: boolean
}

// ---------------------------------------------------------------------------
// Metadata enrichment (TMDB for movies & series, AniList for anime)
// ---------------------------------------------------------------------------

export interface TitleMetadata {
  source: 'tmdb' | 'anilist'
  /** Stable id, e.g. `tmdb-tv-1399` or `anilist-21`. */
  id: string
  title: string
  originalTitle?: string
  overview?: string
  tagline?: string
  year?: number
  /** Rating on a 0–10 scale (TMDB vote average or AniList average score / 10). */
  score?: number
  votes?: number
  genres: string[]
  poster?: string
  backdrop?: string
  logo?: string
  /** Minutes: movie runtime or average episode length. */
  runtime?: number
  status?: string
  format?: string
  country?: string
  seasons?: number
  episodes?: number
  homepage?: string
}

export interface MetadataEnrichInput {
  providerId: string
  providerName?: string
  type?: string
  title: string
  year?: number
  url?: string
}

export interface MetadataStatus {
  tmdb: boolean
  anilist: boolean
  tmdbRegion: string
  tmdbLanguage: string
  cacheEntries: number
}

export interface PlaybackSession {
  sid: string
  /** URL for direct video playback through the proxy. */
  directUrl: string
  /** URL for HLS playback through the proxy (playlist gets rewritten). */
  hlsUrl: string
  /** Public proxy base (with token) so subtitles can be fetched. */
  subtitleUrl: (url: string) => string
}

export interface CreateSessionInput {
  url: string
  headers?: Record<string, string>
  referer?: string
  isM3u8?: boolean
}

export interface CreateSessionResult {
  sid: string
  directUrl: string
  hlsUrl: string
  base: string
  token: string
}

export interface DetectedPlayer {
  id: ExternalPlayerId
  name: string
  path: string | null
}

export interface UpdateInfo {
  version: string
  tag: string
  url: string
  notes: string
  publishedAt: string
  downloadUrl?: string
}

export interface ExportResult {
  ok: boolean
  path?: string
  canceled?: boolean
  error?: string
}

export type ImportResult =
  | { ok: true; backup: BackupFile; path: string }
  | { ok: false; canceled?: boolean; error?: string }

export interface StorageStats {
  cacheBytes: number
  providersBytes: number
  dataDir: string
}

export interface DesktopApi {
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
    openDataDir(): Promise<void>
    detectPlayers(): Promise<DetectedPlayer[]>
    openInPlayer(
      player: ExternalPlayerId,
      url: string,
      headers?: Record<string, string>,
      referer?: string
    ): Promise<{ ok: boolean; error?: string }>
    checkUpdate(): Promise<UpdateInfo | null>
  }
  window: {
    minimize(): void
    toggleMaximize(): void
    close(): void
    isMaximized(): Promise<boolean>
    onMaximizeChange(cb: (maximized: boolean) => void): () => void
  }
  settings: {
    get(): Promise<Settings>
    update(patch: Partial<Settings>): Promise<Settings>
  }
  profiles: {
    list(): Promise<Profile[]>
    create(input: { name: string; avatar?: string; background?: string; kids?: boolean }): Promise<Profile>
    update(
      id: string,
      patch: Partial<Pick<Profile, 'name' | 'avatar' | 'background' | 'kids'>>
    ): Promise<Profile[]>
    remove(id: string): Promise<Profile[]>
  }
  library: {
    get(profileId: string): Promise<ProfileData>
    toggle(profileId: string, entry: Omit<LibraryEntry, 'addedAt'>): Promise<ProfileData>
    remove(profileId: string, id: string): Promise<ProfileData>
    clear(profileId: string): Promise<ProfileData>
  }
  progress: {
    save(
      profileId: string,
      entry: Omit<ProgressEntry, 'updatedAt' | 'id'> & { id?: string }
    ): Promise<ProfileData>
    remove(profileId: string, id: string): Promise<ProfileData>
    markCompleted(profileId: string, id: string): Promise<ProfileData>
    clear(profileId: string): Promise<ProfileData>
  }
  history: {
    add(
      profileId: string,
      entry: Omit<HistoryEntry, 'watchedAt' | 'id'> & { id?: string }
    ): Promise<ProfileData>
    remove(profileId: string, id: string): Promise<ProfileData>
    clear(profileId: string): Promise<ProfileData>
  }
  sources: {
    repo(refresh?: boolean): Promise<RepoState>
    savedRepoUrl(): Promise<string>
    setRepoUrl(url: string): Promise<RepoState>
    installed(): Promise<InstalledProvider[]>
    install(providerId: string): Promise<InstalledProvider[]>
    uninstall(providerId: string): Promise<InstalledProvider[]>
    setEnabled(providerId: string, enabled: boolean): Promise<InstalledProvider[]>
    home(providerId: string): Promise<HomePageResult>
    homePage(providerId: string, rowId: string, page: number): Promise<MediaItem[]>
    search(providerId: string, query: string): Promise<MediaItem[]>
    detail(providerId: string, url: string): Promise<MediaDetail>
    links(providerId: string, episodeData: string, fast?: boolean): Promise<PlayLinks>
    test(providerId: string): Promise<ProviderTestResult>
  }
  playback: {
    createSession(input: CreateSessionInput): Promise<CreateSessionResult>
    revokeSession(sid: string): Promise<void>
    subtitleProxyUrl(sid: string, url: string): Promise<string>
  }
  backup: {
    export(): Promise<ExportResult>
    import(): Promise<ImportResult>
  }
  system: {
    cacheStats(): Promise<StorageStats>
    clearCache(): Promise<StorageStats>
  }
  metadata: {
    status(): Promise<MetadataStatus>
    enrich(input: MetadataEnrichInput): Promise<TitleMetadata | null>
    clearCache(): Promise<MetadataStatus>
  }
}

export type ProgressSaveInput = Omit<ProgressEntry, 'updatedAt' | 'id'> & { id?: string }

declare global {
  interface Window {
    movexa: DesktopApi
  }
}
