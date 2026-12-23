import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { MetadataEnrichInput, MetadataStatus, TitleMetadata } from '../shared/types'
import { netFetch } from './http'
import { cacheDir, dataDir } from './paths'

// ---------------------------------------------------------------------------
// Constants (ported from Android TmdbConfig / AniListClient)
// ---------------------------------------------------------------------------

const TMDB_HOSTS = ['api.tmdb.org', 'api.themoviedb.org'] as const
const TMDB_LANGUAGE = 'en-US'
const TMDB_REGION = 'IN'
const TMDB_RATE_LIMIT_PER_SECOND = 20
const TMDB_MAX_RETRIES = 3
const TMDB_MAX_PARALLEL = 4
const ANILIST_RATE_LIMIT_PER_MINUTE = 30
const ANILIST_MAX_RETRIES = 2
const REQUEST_TIMEOUT_MS = 15_000

const SEARCH_TTL_MS = 12 * 60 * 60 * 1000
const DETAILS_TTL_MS = 24 * 60 * 60 * 1000
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 600
const CACHE_TRIM_TO = 500
const SESSION_MEMO_LIMIT = 500
const MATCH_THRESHOLD = 0.6
const ANILIST_MATCH_THRESHOLD = 0.55

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/'

const ANILIST_QUERY =
  'query ($search: String) { Page(page: 1, perPage: 8) { media(search: $search, type: ANIME, isAdult: false, sort: SEARCH_MATCH) { ' +
  'id title { romaji english native } description(asHtml: false) coverImage { extraLarge large } bannerImage ' +
  'format status seasonYear startDate { year } episodes duration countryOfOrigin averageScore popularity genres siteUrl ' +
  '} } }'

const COUNTRY_NAMES: Record<string, string> = {
  JP: 'Japan',
  KR: 'South Korea',
  CN: 'China',
  TW: 'Taiwan',
  HK: 'Hong Kong',
  US: 'United States',
  GB: 'United Kingdom',
  IN: 'India',
  CA: 'Canada',
  AU: 'Australia',
  FR: 'France',
  DE: 'Germany',
  ES: 'Spain',
  IT: 'Italy',
  MX: 'Mexico',
  BR: 'Brazil',
  RU: 'Russia',
  TH: 'Thailand',
  PH: 'Philippines',
  VN: 'Vietnam',
  ID: 'Indonesia',
  NL: 'Netherlands',
  SE: 'Sweden',
  PL: 'Poland',
  TR: 'Turkey',
  SA: 'Saudi Arabia'
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function clampText(value: unknown, max = 4000): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function parseYear(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 1850 && value < 2200) {
    return Math.trunc(value)
  }
  if (typeof value === 'string') {
    const m = /(19|20)\d{2}/.exec(value)
    if (m) {
      const y = Number(m[0])
      if (y > 1850 && y < 2200) return y
    }
  }
  return undefined
}

function validHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const v = value.trim()
  return /^https?:\/\//i.test(v) ? v : undefined
}

function normalizeTitle(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['\u2019`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function tokenDice(a: string, b: string): number {
  const A = a.split(' ').filter(Boolean)
  const B = b.split(' ').filter(Boolean)
  if (A.length === 0 || B.length === 0) return 0
  const counts = new Map<string, number>()
  for (const t of A) counts.set(t, (counts.get(t) ?? 0) + 1)
  let inter = 0
  for (const t of B) {
    const c = counts.get(t) ?? 0
    if (c > 0) {
      inter += 1
      counts.set(t, c - 1)
    }
  }
  return (2 * inter) / (A.length + B.length)
}

function bigramDice(a: string, b: string): number {
  const A = a.replace(/ /g, '')
  const B = b.replace(/ /g, '')
  if (A === B) return 1
  if (A.length < 2 || B.length < 2) return 0
  const gramCounts = (s: string): Map<string, number> => {
    const m = new Map<string, number>()
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2)
      m.set(g, (m.get(g) ?? 0) + 1)
    }
    return m
  }
  const ga = gramCounts(A)
  const gb = gramCounts(B)
  let inter = 0
  for (const [g, c] of ga) {
    const d = gb.get(g) ?? 0
    if (d > 0) inter += Math.min(c, d)
  }
  return (2 * inter) / (A.length - 1 + (B.length - 1))
}

function titleSimilarity(query: string, candidate: string): number {
  const a = normalizeTitle(query)
  const b = normalizeTitle(candidate)
  if (!a || !b) return 0
  if (a === b) return 1
  // Whole-word containment only: "pushpa" is contained in "pushpa the rise",
  // but never inside "pushpadhanu", and a non-Latin original title can never
  // collapse to a Latin fragment that accidentally equals the query.
  const aWords = a.split(' ')
  const bWords = b.split(' ')
  const aInB = aWords.length <= bWords.length && aWords.every((w) => bWords.includes(w))
  const bInA = bWords.length <= aWords.length && bWords.every((w) => aWords.includes(w))
  if ((aInB || bInA) && Math.min(a.length, b.length) >= 4) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length)
    return Math.min(0.94, 0.84 + 0.1 * ratio)
  }
  return Math.max(tokenDice(a, b) * 0.97, bigramDice(a, b) * 0.94)
}

/** Best similarity across a candidate's titles, adjusted by release-year distance. */
function candidateScore(queryTitle: string, queryYear: number | undefined, candTitles: string[], candYear?: number): number {
  let best = 0
  for (const t of candTitles) {
    if (!t) continue
    const s = titleSimilarity(queryTitle, t)
    if (s > best) best = s
    // Providers often append "(2024)" or "Season 2" to titles; also test a stripped form.
    const stripped = t
      .replace(/\(\s*(19|20)\d{2}\s*\)/g, ' ')
      .replace(/\b(?:season|part|cour)\s*\d+\b/gi, ' ')
      .trim()
    if (stripped && stripped !== t) {
      const s2 = titleSimilarity(queryTitle, stripped)
      if (s2 > best) best = s2
    }
  }
  if (best <= 0) return 0
  if (queryYear && candYear) {
    const diff = Math.abs(queryYear - candYear)
    if (diff === 0) best += 0.08
    else if (diff === 1) best += 0.03
    else if (diff >= 2) best -= 0.1
  }
  return Math.max(0, Math.min(1, best))
}

function cleanAniListDescription(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/~!|!~/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000)
}

function mapAniListStatus(status: unknown): string | undefined {
  switch (String(status || '').toUpperCase()) {
    case 'FINISHED':
      return 'Finished'
    case 'RELEASING':
      return 'Releasing'
    case 'NOT_YET_RELEASED':
      return 'Upcoming'
    case 'CANCELLED':
      return 'Cancelled'
    case 'HIATUS':
      return 'Hiatus'
    default:
      return undefined
  }
}

function mapAniListFormat(format: unknown): string | undefined {
  switch (String(format || '').toUpperCase()) {
    case 'TV':
      return 'TV'
    case 'TV_SHORT':
      return 'TV Short'
    case 'MOVIE':
      return 'Movie'
    case 'SPECIAL':
      return 'Special'
    case 'OVA':
      return 'OVA'
    case 'ONA':
      return 'ONA'
    case 'MUSIC':
      return 'Music'
    default:
      return undefined
  }
}

// ---------------------------------------------------------------------------
// Token bucket + parallel slot gate
// ---------------------------------------------------------------------------

class TokenBucket {
  private tokens: number
  private last = 0

  constructor(
    private readonly capacity: number,
    private readonly refillPerMinute: number
  ) {
    this.tokens = capacity
  }

  delayFor(): number {
    this.refill()
    if (this.tokens >= 1) return 0
    const missing = 1 - this.tokens
    const perMs = this.refillPerMinute / 60_000
    return Math.ceil(missing / perMs)
  }

  take(): void {
    this.refill()
    if (this.tokens >= 1) {
      this.tokens -= 1
    } else {
      this.tokens = 0
    }
  }

  private refill(): void {
    const now = Date.now()
    if (this.last === 0) {
      this.tokens = this.capacity
      this.last = now
      return
    }
    const elapsed = now - this.last
    if (elapsed <= 0) return
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * (this.refillPerMinute / 60_000))
    this.last = now
  }
}

class SlotGate {
  private active = 0
  private waiters: (() => void)[] = []

  constructor(private readonly limit: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1
      return
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
  }

  release(): void {
    const next = this.waiters.shift()
    if (next) {
      next()
      return
    }
    if (this.active > 0) this.active -= 1
  }
}

// ---------------------------------------------------------------------------
// Cache entries
// ---------------------------------------------------------------------------

interface CacheEntry {
  savedAt: number
  ttlMs: number
  payload: unknown
}

interface MetadataConfig {
  tmdbReadToken: string
  language: string
  region: string
}

class HttpStatusError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(message)
    this.name = 'HttpStatusError'
  }
}

function parseRetryAfter(headers: Record<string, string> | undefined): number | undefined {
  const raw = headers?.['retry-after']
  if (!raw) return undefined
  const seconds = Number.parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(seconds)) return undefined
  return Math.min(60, Math.max(1, seconds)) * 1000
}

function backoffMs(attempt: number): number {
  const base = 500 * 2 ** Math.max(0, Math.min(5, attempt - 1))
  return base + Math.floor(Math.random() * 250)
}

// ---------------------------------------------------------------------------
// TMDB candidate shapes
// ---------------------------------------------------------------------------

interface TmdbCandidate {
  id: number
  mediaType: 'movie' | 'tv'
  titles: string[]
  year?: number
  popularity: number
}

interface TmdbSearchResult {
  id?: unknown
  media_type?: unknown
  title?: unknown
  name?: unknown
  original_title?: unknown
  original_name?: unknown
  release_date?: unknown
  first_air_date?: unknown
  popularity?: unknown
}

interface TmdbImageEntry {
  file_path?: unknown
  iso_639_1?: unknown
  vote_average?: unknown
}

interface TmdbDetailsJson {
  id?: unknown
  title?: unknown
  name?: unknown
  original_title?: unknown
  original_name?: unknown
  overview?: unknown
  tagline?: unknown
  release_date?: unknown
  first_air_date?: unknown
  runtime?: unknown
  episode_run_time?: unknown
  vote_average?: unknown
  vote_count?: unknown
  genres?: unknown
  poster_path?: unknown
  backdrop_path?: unknown
  status?: unknown
  homepage?: unknown
  number_of_seasons?: unknown
  number_of_episodes?: unknown
  origin_country?: unknown
  last_episode_to_air?: { runtime?: unknown } | null
  images?: {
    logos?: unknown
    backdrops?: unknown
    posters?: unknown
  } | null
}

function tmdbImage(path: unknown, size: string): string | undefined {
  if (typeof path !== 'string' || !path.startsWith('/')) return undefined
  return `${TMDB_IMAGE_BASE}${size}${path}`
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function pickLogoPath(images: TmdbDetailsJson['images']): string | undefined {
  const logos = asArray<TmdbImageEntry>(images?.logos).filter((l) => typeof l?.file_path === 'string')
  if (logos.length === 0) return undefined
  const english = logos.find((l) => l.iso_639_1 === 'en')
  return (english ?? logos[0]).file_path as string
}

function pickBackdropPath(images: TmdbDetailsJson['images']): string | undefined {
  const backdrops = asArray<TmdbImageEntry>(images?.backdrops).filter((b) => typeof b?.file_path === 'string')
  if (backdrops.length === 0) return undefined
  // Prefer text-free artwork, then the best-voted backdrop.
  const textFree = backdrops.filter((b) => b.iso_639_1 == null || b.iso_639_1 === '')
  if (textFree.length > 0) return textFree[0].file_path as string
  const sorted = [...backdrops].sort((a, b) => Number(b.vote_average ?? 0) - Number(a.vote_average ?? 0))
  return sorted[0]?.file_path as string
}

function pickPosterPath(images: TmdbDetailsJson['images'], fallback: unknown): string | undefined {
  if (typeof fallback === 'string' && fallback.startsWith('/')) return fallback
  const posters = asArray<TmdbImageEntry>(images?.posters).filter((p) => typeof p?.file_path === 'string')
  if (posters.length === 0) return undefined
  const english = posters.find((p) => p.iso_639_1 === 'en')
  return (english ?? posters[0]).file_path as string
}

// ---------------------------------------------------------------------------
// MetadataService
// ---------------------------------------------------------------------------

export interface MetadataServiceOptions {
  configFile?: string
  cacheFile?: string
  readToken?: string
}

interface NormalizedEnrichInput {
  providerId: string
  providerName: string
  type: string
  title: string
  year?: number
  url: string
}

export class MetadataService {
  private configFile: string
  private cacheFile: string
  private injectedToken = ''
  private config: MetadataConfig = { tmdbReadToken: '', language: TMDB_LANGUAGE, region: TMDB_REGION }
  private entries: Record<string, CacheEntry> = {}
  private cacheLoaded = false

  private readonly tmdbBucket = new TokenBucket(TMDB_RATE_LIMIT_PER_SECOND, TMDB_RATE_LIMIT_PER_SECOND * 60)
  private readonly anilistBucket = new TokenBucket(30, ANILIST_RATE_LIMIT_PER_MINUTE)
  private readonly gate = new SlotGate(TMDB_MAX_PARALLEL)
  private readonly inFlight = new Map<string, Promise<unknown>>()
  private readonly badHosts = new Set<string>()
  private readonly sessionMemo = new Map<string, TitleMetadata | null>()

  constructor(opts: MetadataServiceOptions = {}) {
    this.configFile = opts.configFile ?? join(dataDir(), 'metadata.json')
    this.cacheFile = opts.cacheFile ?? join(cacheDir(), 'metadata.json')
    this.injectedToken = (opts.readToken ?? '').trim()
    this.refreshConfig()
    this.loadCache()
  }

  // ---- config ------------------------------------------------------------

  private refreshConfig(): void {
    let token = this.injectedToken
    let language = TMDB_LANGUAGE
    let region = TMDB_REGION
    try {
      if (existsSync(this.configFile)) {
        const raw = JSON.parse(readFileSync(this.configFile, 'utf8')) as Record<string, unknown>
        const fileToken = typeof raw?.['tmdbReadToken'] === 'string' ? raw['tmdbReadToken'].trim() : ''
        if (!token && fileToken) token = fileToken
        if (typeof raw?.['language'] === 'string' && raw['language'].trim()) language = raw['language'].trim()
        const reg = typeof raw?.['region'] === 'string' ? raw['region'].trim().toUpperCase() : ''
        if (/^[A-Z]{2}$/.test(reg)) region = reg
      }
    } catch {
      /* unreadable config behaves like unconfigured TMDB */
    }
    this.config = { tmdbReadToken: token, language, region }
  }

  private isTmdbConfigured(): boolean {
    const token = this.config.tmdbReadToken.trim()
    return token.length > 0 && token.toUpperCase() !== 'REPLACE_ME'
  }

  private redact(message: string): string {
    const token = this.config.tmdbReadToken.trim()
    if (!token) return message
    return message.split(token).join('<redacted>')
  }

  // ---- cache -------------------------------------------------------------

  private loadCache(): void {
    if (this.cacheLoaded) return
    this.cacheLoaded = true
    try {
      if (!existsSync(this.cacheFile)) {
        this.entries = {}
        return
      }
      const raw = JSON.parse(readFileSync(this.cacheFile, 'utf8')) as { entries?: Record<string, CacheEntry> }
      const out: Record<string, CacheEntry> = {}
      if (raw && raw.entries && typeof raw.entries === 'object') {
        for (const [key, entry] of Object.entries(raw.entries)) {
          if (
            entry &&
            typeof entry.savedAt === 'number' &&
            typeof entry.ttlMs === 'number' &&
            entry.payload !== undefined
          ) {
            out[key] = { savedAt: entry.savedAt, ttlMs: entry.ttlMs, payload: entry.payload }
          }
        }
      }
      this.entries = out
    } catch {
      this.entries = {}
    }
  }

  private saveCache(): void {
    try {
      mkdirSync(dirname(this.cacheFile), { recursive: true })
      const tmp = `${this.cacheFile}.tmp`
      writeFileSync(tmp, JSON.stringify({ entries: this.entries }), 'utf8')
      renameSync(tmp, this.cacheFile)
    } catch {
      /* cache persistence is best-effort */
    }
  }

  private readCache(key: string, ttlOverrideMs?: number): { payload: unknown; fresh: boolean; staleOk: boolean } | null {
    const entry = this.entries[key]
    if (!entry) return null
    const age = Date.now() - entry.savedAt
    const ttl = ttlOverrideMs ?? entry.ttlMs
    return { payload: entry.payload, fresh: age <= ttl, staleOk: age <= MAX_CACHE_AGE_MS }
  }

  private writeCache(key: string, ttlMs: number, payload: unknown): void {
    this.entries[key] = { savedAt: Date.now(), ttlMs, payload }
    const keys = Object.keys(this.entries)
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys.sort((a, b) => this.entries[a].savedAt - this.entries[b].savedAt)
      for (const k of keys.slice(0, keys.length - CACHE_TRIM_TO)) delete this.entries[k]
    }
    this.saveCache()
  }

  // ---- public API --------------------------------------------------------

  status(): MetadataStatus {
    this.refreshConfig()
    this.loadCache()
    return {
      tmdb: this.isTmdbConfigured(),
      anilist: true,
      tmdbRegion: this.config.region,
      tmdbLanguage: this.config.language,
      cacheEntries: Object.keys(this.entries).length
    }
  }

  clearCache(): MetadataStatus {
    this.entries = {}
    this.sessionMemo.clear()
    this.saveCache()
    return this.status()
  }

  async enrich(rawInput: MetadataEnrichInput): Promise<TitleMetadata | null> {
    if (!rawInput || typeof rawInput.title !== 'string') return null
    const input: NormalizedEnrichInput = {
      providerId: clampText(rawInput.providerId, 80),
      providerName: clampText(rawInput.providerName, 120),
      type: clampText(rawInput.type, 60),
      title: clampText(rawInput.title, 200),
      year: parseYear(rawInput.year),
      url: clampText(rawInput.url, 800)
    }
    if (!input.title) return null
    this.refreshConfig()

    const memoKey = [
      input.providerId.toLowerCase(),
      input.type.toLowerCase(),
      input.title.toLowerCase(),
      input.year || ''
    ].join('|')
    if (this.sessionMemo.has(memoKey)) return this.sessionMemo.get(memoKey) ?? null

    const pid = input.providerId.toLowerCase()
    const pname = input.providerName.toLowerCase()
    const type = input.type.toLowerCase()
    const url = input.url.toLowerCase()

    const animeHint =
      /anikoto|hianime|anime|gogo|9anime|aniwave|zoro/.test(pid) ||
      /anikoto|hianime|anime/.test(pname) ||
      /anikoto|hianime/.test(url) ||
      type === 'anime' ||
      type === 'ona' ||
      type === 'ova'

    const prefer: 'movie' | 'tv' | 'unknown' =
      /\bmovie\b|\bfilm\b/.test(type)
        ? 'movie'
        : /\btv\b|series|show|season|\bova\b|\bona\b|\bspecial\b/.test(type)
          ? 'tv'
          : 'unknown'

    let meta: TitleMetadata | null = null
    try {
      if (animeHint) {
        meta = await this.anilistLookup(input).catch(() => null)
        if (!meta) {
          meta = await this.tmdbLookup(input, prefer === 'movie' ? 'movie' : 'tv').catch(() => null)
        }
      } else {
        meta = await this.tmdbLookup(input, prefer).catch(() => null)
      }
    } catch {
      meta = null
    }

    if (this.sessionMemo.size >= SESSION_MEMO_LIMIT) {
      const first = this.sessionMemo.keys().next().value
      if (first) this.sessionMemo.delete(first)
    }
    this.sessionMemo.set(memoKey, meta)
    return meta
  }

  // ---- TMDB --------------------------------------------------------------

  private pickTmdbHost(): string {
    for (const host of TMDB_HOSTS) {
      if (!this.badHosts.has(host)) return host
    }
    return TMDB_HOSTS[TMDB_HOSTS.length - 1]
  }

  private failOverTmdbHost(host: string): boolean {
    const alternative = TMDB_HOSTS.find((candidate) => candidate !== host && !this.badHosts.has(candidate))
    if (!alternative) {
      this.badHosts.clear()
      return false
    }
    this.badHosts.add(host)
    return true
  }

  private async tmdbRequestJson(
    path: string,
    query: Record<string, string>,
    cacheKey: string,
    ttlMs: number
  ): Promise<unknown> {
    const cfg = this.config
    const cleanPath = path.replace(/^\/+/, '')
    const key = `tmdb:${cacheKey}|${cfg.language}|${cfg.region}`
    const cached = this.readCache(key, ttlMs)
    if (cached?.fresh) return cached.payload
    if (cached?.staleOk) {
      // Stale-while-revalidate: serve cached data now and refresh behind the UI.
      void this.tmdbFetchFresh(cleanPath, query, key, ttlMs).catch(() => {})
      return cached.payload
    }
    return this.tmdbFetchFresh(cleanPath, query, key, ttlMs)
  }

  private tmdbFetchFresh(
    path: string,
    query: Record<string, string>,
    key: string,
    ttlMs: number
  ): Promise<unknown> {
    const existing = this.inFlight.get(key)
    if (existing) return existing
    const task = this.doTmdbFetch(path, query, key, ttlMs).finally(() => {
      this.inFlight.delete(key)
    })
    this.inFlight.set(key, task)
    return task
  }

  private async doTmdbFetch(
    path: string,
    query: Record<string, string>,
    key: string,
    ttlMs: number
  ): Promise<unknown> {
    this.refreshConfig()
    if (!this.isTmdbConfigured()) throw new Error('TMDB is not configured')
    const params: Record<string, string> = {
      ...query,
      language: this.config.language,
      region: this.config.region
    }
    if (path.startsWith('discover/') || path.startsWith('search/')) {
      params['include_adult'] = 'false'
    }

    await this.gate.acquire()
    try {
      const wait = this.tmdbBucket.delayFor()
      if (wait > 0) await sleep(wait)
      this.tmdbBucket.take()

      let attempt = 0
      for (;;) {
        const host = this.pickTmdbHost()
        const url = new URL(`https://${host}/3/${path}`)
        for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
        try {
          const res = await netFetch(url.toString(), {
            headers: {
              Authorization: `Bearer ${this.config.tmdbReadToken}`,
              Accept: 'application/json'
            },
            timeoutMs: REQUEST_TIMEOUT_MS,
            maxBytes: 4 * 1024 * 1024
          })
          if (res.status === 429 || res.status >= 500) {
            const retryAfter = parseRetryAfter(res.headers)
            if (attempt < TMDB_MAX_RETRIES) {
              attempt += 1
              await sleep(res.status === 429 ? (retryAfter ?? backoffMs(attempt)) : backoffMs(attempt))
              continue
            }
            throw new HttpStatusError(`TMDB request failed (${res.status})`, res.status, retryAfter)
          }
          if (res.status >= 300) {
            throw new HttpStatusError(`TMDB request failed (${res.status})`, res.status)
          }
          let json: unknown
          try {
            json = JSON.parse(res.body)
          } catch {
            throw new Error('TMDB returned malformed metadata')
          }
          this.writeCache(key, ttlMs, json)
          return json
        } catch (err) {
          if (err instanceof HttpStatusError) {
            throw new Error(this.redact(err.message))
          }
          // Transport-level failure (timeout, DNS, socket reset, TLS). Try the
          // other official TMDB host once before spending retry backoff.
          if (this.failOverTmdbHost(host)) continue
          if (attempt < TMDB_MAX_RETRIES) {
            attempt += 1
            await sleep(backoffMs(attempt))
            continue
          }
          const msg = err instanceof Error ? err.message : 'network error'
          throw new Error(this.redact(`TMDB request failed: ${msg}`))
        }
      }
    } finally {
      this.gate.release()
    }
  }

  private async tmdbSearch(
    kind: 'movie' | 'tv' | 'multi',
    title: string,
    year?: number
  ): Promise<TmdbCandidate[]> {
    const q = title.trim().slice(0, 180)
    if (!q) return []
    const json = (await this.tmdbRequestJson(
      `search/${kind}`,
      { query: q, page: '1' },
      `search:${kind}:${q.toLowerCase()}:${year || ''}`,
      SEARCH_TTL_MS
    )) as { results?: unknown }
    const out: TmdbCandidate[] = []
    for (const raw of asArray<TmdbSearchResult>(json?.results)) {
      if (!raw || typeof raw.id !== 'number') continue
      let mediaType: 'movie' | 'tv' | null = null
      if (kind === 'movie') mediaType = 'movie'
      else if (kind === 'tv') mediaType = 'tv'
      else if (raw.media_type === 'movie' || raw.media_type === 'tv') mediaType = raw.media_type
      if (!mediaType) continue
      const primary = mediaType === 'movie' ? raw.title : raw.name
      const original = mediaType === 'movie' ? raw.original_title : raw.original_name
      const date = mediaType === 'movie' ? raw.release_date : raw.first_air_date
      const titles: string[] = []
      if (typeof primary === 'string' && primary.trim()) titles.push(primary)
      if (typeof original === 'string' && original.trim() && original !== primary) titles.push(original)
      if (titles.length === 0) continue
      out.push({
        id: raw.id,
        mediaType,
        titles,
        year: parseYear(date),
        popularity: Number(raw.popularity ?? 0) || 0
      })
    }
    return out
  }

  private bestTmdbCandidate(
    candidates: TmdbCandidate[],
    input: MetadataEnrichInput,
    preferType?: 'movie' | 'tv'
  ): { candidate: TmdbCandidate; score: number } | null {
    let best: { candidate: TmdbCandidate; score: number } | null = null
    for (const c of candidates) {
      let score = candidateScore(input.title, input.year, c.titles, c.year)
      if (preferType && c.mediaType === preferType) score += 0.02
      score = Math.min(1, score)
      if (score <= 0) continue
      if (
        !best ||
        score > best.score + 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 && c.popularity > best.candidate.popularity)
      ) {
        best = { candidate: c, score }
      }
    }
    return best
  }

  private async tmdbLookup(
    input: MetadataEnrichInput,
    prefer: 'movie' | 'tv' | 'unknown'
  ): Promise<TitleMetadata | null> {
    if (!this.isTmdbConfigured()) return null
    let match: { candidate: TmdbCandidate; score: number } | null = null

    if (prefer === 'unknown') {
      const multi = await this.tmdbSearch('multi', input.title, input.year)
      match = this.bestTmdbCandidate(multi, input)
    } else {
      const first = await this.tmdbSearch(prefer, input.title, input.year)
      match = this.bestTmdbCandidate(first, input, prefer)
      if (!match || match.score < MATCH_THRESHOLD) {
        const other: 'movie' | 'tv' = prefer === 'movie' ? 'tv' : 'movie'
        const second = await this.tmdbSearch(other, input.title, input.year)
        const alt = this.bestTmdbCandidate(second, input, other)
        if (alt && (!match || alt.score > match.score)) match = alt
      }
    }
    if (!match || match.score < MATCH_THRESHOLD) return null
    return this.tmdbDetails(match.candidate.mediaType, match.candidate.id)
  }

  private async tmdbDetails(mediaType: 'movie' | 'tv', id: number): Promise<TitleMetadata | null> {
    const json = (await this.tmdbRequestJson(
      `${mediaType}/${id}`,
      { append_to_response: 'images', include_image_language: 'en,null' },
      `details:${mediaType}:${id}`,
      DETAILS_TTL_MS
    )) as TmdbDetailsJson
    if (!json || typeof json !== 'object') return null
    const isMovie = mediaType === 'movie'
    const title = clampText(isMovie ? json.title : json.name, 200)
    if (!title) return null
    const originalTitle = clampText(isMovie ? json.original_title : json.original_name, 200)
    const overview = clampText(json.overview)
    const tagline = clampText(json.tagline, 240)
    const year = parseYear(isMovie ? json.release_date : json.first_air_date)

    const voteAverage = typeof json.vote_average === 'number' ? json.vote_average : 0
    const voteCount = typeof json.vote_count === 'number' ? json.vote_count : 0
    const score = voteAverage > 0 ? Math.round(voteAverage * 10) / 10 : undefined

    const genres = asArray<{ name?: unknown }>(json.genres)
      .map((g) => (typeof g?.name === 'string' ? g.name.trim() : ''))
      .filter(Boolean)

    const posterPath = pickPosterPath(json.images, json.poster_path)
    const backdropPath =
      pickBackdropPath(json.images) ?? (typeof json.backdrop_path === 'string' ? json.backdrop_path : undefined)
    const logoPath = pickLogoPath(json.images)

    let runtime: number | undefined
    if (isMovie) {
      if (typeof json.runtime === 'number' && json.runtime > 0) runtime = json.runtime
    } else if (Array.isArray(json.episode_run_time) && typeof json.episode_run_time[0] === 'number') {
      runtime = json.episode_run_time[0]
    } else if (json.last_episode_to_air && typeof json.last_episode_to_air.runtime === 'number') {
      runtime = json.last_episode_to_air.runtime
    }

    const origin = asArray<string>(json.origin_country).find((c) => typeof c === 'string' && c)
    const meta: TitleMetadata = {
      source: 'tmdb',
      id: `tmdb-${mediaType}-${id}`,
      title,
      originalTitle: originalTitle && originalTitle !== title ? originalTitle : undefined,
      overview: overview || undefined,
      tagline: tagline || undefined,
      year,
      score,
      votes: voteCount > 0 ? voteCount : undefined,
      genres,
      poster: tmdbImage(posterPath, 'w500'),
      backdrop: tmdbImage(backdropPath ?? posterPath, 'w1280'),
      logo: tmdbImage(logoPath, 'w500'),
      runtime: runtime && runtime > 0 ? Math.round(runtime) : undefined,
      status: clampText(json.status, 60) || undefined,
      format: isMovie ? 'Movie' : 'Series',
      country: origin ? (COUNTRY_NAMES[origin] ?? origin) : undefined,
      seasons: !isMovie && typeof json.number_of_seasons === 'number' ? json.number_of_seasons : undefined,
      episodes: !isMovie && typeof json.number_of_episodes === 'number' ? json.number_of_episodes : undefined,
      homepage: validHttpUrl(json.homepage)
    }
    return meta
  }

  // ---- AniList -----------------------------------------------------------

  private anilistRequest(json: Record<string, unknown>): Promise<unknown> {
    const key = `anilist:search:${String(json?.search ?? '').toLowerCase()}`
    const cached = this.readCache(key, SEARCH_TTL_MS)
    const existing = this.inFlight.get(key)
    if (existing) return existing
    const task = this.doAnilistQuery(key, json, cached).finally(() => {
      this.inFlight.delete(key)
    })
    this.inFlight.set(key, task)
    return task
  }

  private async doAnilistQuery(
    key: string,
    variables: Record<string, unknown>,
    cached: { payload: unknown; fresh: boolean; staleOk: boolean } | null
  ): Promise<unknown> {
    if (cached?.fresh) return cached.payload

    const wait = this.anilistBucket.delayFor()
    if (wait > 0) await sleep(wait)
    this.anilistBucket.take()

    let attempt = 0
    for (;;) {
      try {
        const res = await netFetch('https://graphql.anilist.co/', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify({ query: ANILIST_QUERY, variables }),
          timeoutMs: REQUEST_TIMEOUT_MS,
          maxBytes: 4 * 1024 * 1024
        })
        if (res.status === 429 && attempt < ANILIST_MAX_RETRIES) {
          attempt += 1
          const retryAfter = parseRetryAfter(res.headers)
          await sleep(retryAfter ?? attempt * 1000)
          continue
        }
        if (res.status < 200 || res.status >= 300) {
          if (cached?.staleOk) return cached.payload
          throw new Error(`AniList request failed (${res.status})`)
        }
        let parsed: { data?: unknown; errors?: unknown }
        try {
          parsed = JSON.parse(res.body) as { data?: unknown; errors?: unknown }
        } catch {
          if (cached?.staleOk) return cached.payload
          throw new Error('AniList returned malformed metadata')
        }
        if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
          if (cached?.staleOk) return cached.payload
          throw new Error('AniList GraphQL error')
        }
        if (!parsed.data || typeof parsed.data !== 'object') {
          if (cached?.staleOk) return cached.payload
          throw new Error('AniList returned no data')
        }
        this.writeCache(key, SEARCH_TTL_MS, parsed.data)
        return parsed.data
      } catch (err) {
        if (cached?.staleOk) return cached.payload
        if (attempt < ANILIST_MAX_RETRIES && !(err instanceof Error && /request failed \(4/.test(err.message))) {
          attempt += 1
          await sleep(backoffMs(attempt))
          continue
        }
        throw err
      }
    }
  }

  private async anilistLookup(input: MetadataEnrichInput): Promise<TitleMetadata | null> {
    const q = input.title.trim().slice(0, 180)
    if (!q) return null
    const data = (await this.anilistRequest({ search: q })) as {
      Page?: { media?: unknown }
    }
    const media = asArray<Record<string, unknown>>(data?.Page?.media)
    let best: { item: Record<string, unknown>; score: number; popularity: number } | null = null
    for (const item of media) {
      if (!item || typeof item.id !== 'number') continue
      const titleObj = (item.title && typeof item.title === 'object' ? item.title : {}) as Record<string, unknown>
      const titles = [titleObj.english, titleObj.romaji, titleObj.native]
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      if (titles.length === 0) continue
      const startDate = (item.startDate && typeof item.startDate === 'object' ? item.startDate : {}) as Record<
        string,
        unknown
      >
      const year = parseYear(item.seasonYear) ?? parseYear(startDate.year)
      const score = candidateScore(input.title, input.year, titles, year)
      const popularity = Number(item.popularity ?? 0) || 0
      if (
        !best ||
        score > best.score + 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 && popularity > best.popularity)
      ) {
        best = { item, score, popularity }
      }
    }
    if (!best || best.score < ANILIST_MATCH_THRESHOLD) return null
    const item = best.item
    const titleObj = (item.title && typeof item.title === 'object' ? item.title : {}) as Record<string, unknown>
    const english = clampText(titleObj.english, 200)
    const romaji = clampText(titleObj.romaji, 200)
    const native = clampText(titleObj.native, 200)
    const title = english || romaji || native
    if (!title) return null
    const cover = (item.coverImage && typeof item.coverImage === 'object' ? item.coverImage : {}) as Record<
      string,
      unknown
    >
    const poster = validHttpUrl(cover.extraLarge) ?? validHttpUrl(cover.large)
    const backdrop = validHttpUrl(item.bannerImage)
    const startDate = (item.startDate && typeof item.startDate === 'object' ? item.startDate : {}) as Record<
      string,
      unknown
    >
    const averageScore = typeof item.averageScore === 'number' ? item.averageScore : 0
    const episodes = typeof item.episodes === 'number' ? item.episodes : 0
    const duration = typeof item.duration === 'number' ? item.duration : 0
    const country = clampText(item.countryOfOrigin, 4)
    const genres = asArray<unknown>(item.genres)
      .map((g) => (typeof g === 'string' ? g.trim() : ''))
      .filter(Boolean)
    const meta: TitleMetadata = {
      source: 'anilist',
      id: `anilist-${item.id}`,
      title,
      originalTitle: romaji && romaji !== title ? romaji : native && native !== title ? native : undefined,
      overview: cleanAniListDescription(item.description) || undefined,
      year: parseYear(item.seasonYear) ?? parseYear(startDate.year),
      score: averageScore > 0 ? Math.round((averageScore / 10) * 10) / 10 : undefined,
      genres,
      poster,
      backdrop,
      runtime: duration > 0 ? duration : undefined,
      status: mapAniListStatus(item.status),
      format: mapAniListFormat(item.format),
      country: country ? (COUNTRY_NAMES[country] ?? country) : undefined,
      episodes: episodes > 0 ? episodes : undefined,
      homepage: validHttpUrl(item.siteUrl)
    }
    return meta
  }
}
