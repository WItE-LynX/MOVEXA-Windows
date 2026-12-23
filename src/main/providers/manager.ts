import {
  OFFICIAL_REPO_URL,
  type HomePageResult,
  type InstalledProvider,
  type MediaDetail,
  type MediaItem,
  type PlayLinks,
  type ProviderManifest,
  type ProviderManifestEntry,
  type ProviderTestResult,
  type RepoState
} from '../../shared/types'
import { sanitizeProviderId } from '../../shared/util'
import { netFetchJson, netRequestBytes } from '../http'
import { providerDir, providersDir, repoCacheFile } from '../paths'
import type { AppStore } from '../store'
import { parseHomeRows, parseLinks, parseMedia, parseSearchResults } from './normalize'
import { ProviderRuntime } from './runtime'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface InstalledMeta {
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
  scriptUrl: string
  installedAt: number
  updatedAt: number
  enabled: boolean
  info?: Record<string, unknown>
}

interface RepoCacheFile {
  repoUrl: string
  fetchedAt: number
  manifest: ProviderManifest
}

function errMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function normalizeManifest(raw: unknown): ProviderManifest {
  if (!raw || typeof raw !== 'object') throw new Error('Provider repository returned an invalid manifest.')
  const obj = raw as Record<string, unknown>
  const rawSources = obj.sources ?? obj.providers
  if (!Array.isArray(rawSources)) throw new Error('Manifest is missing a "sources" list.')
  const sources: ProviderManifestEntry[] = []
  for (const item of rawSources) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = sanitizeProviderId(asString(r.id) || asString(r.name))
    const name = asString(r.name) || id
    const url = asString(r.url)
    if (!id || !url) continue
    sources.push({
      id,
      name,
      lang: asString(r.lang, 'en') || 'en',
      type: asString(r.type, 'anime') || 'anime',
      version: asString(r.version, '1.0.0') || '1.0.0',
      description: asString(r.description),
      domain: asString(r.domain),
      icon: asString(r.icon) || undefined,
      url,
      sha256: asString(r.sha256) || undefined,
      nsfw: Boolean(r.nsfw)
    })
  }
  return {
    schema: asString(obj.schema) || undefined,
    providerRuntime: asString(obj.providerRuntime) || undefined,
    name: asString(obj.name) || 'Provider repository',
    author: asString(obj.author) || undefined,
    version: asString(obj.version) || undefined,
    updatedAt: asString(obj.updatedAt) || undefined,
    homepage: asString(obj.homepage) || undefined,
    sources
  }
}

export class ProviderManager {
  readonly runtime: ProviderRuntime
  private store: AppStore
  private repoCache: RepoCacheFile | null = null
  private memManifest: { repoUrl: string; manifest: ProviderManifest; fetchedAt: number } | null = null
  private onChanged?: () => void

  constructor(store: AppStore, opts: { onChanged?: () => void } = {}) {
    this.store = store
    this.onChanged = opts.onChanged
    this.runtime = new ProviderRuntime()
    this.repoCache = this.readRepoCache()
  }

  private readRepoCache(): RepoCacheFile | null {
    try {
      if (!existsSync(repoCacheFile())) return null
      const parsed = JSON.parse(readFileSync(repoCacheFile(), 'utf8')) as RepoCacheFile
      if (!parsed || typeof parsed.repoUrl !== 'string' || !parsed.manifest) return null
      return parsed
    } catch {
      return null
    }
  }

  private writeRepoCache(file: RepoCacheFile): void {
    try {
      const tmp = `${repoCacheFile()}.tmp`
      writeFileSync(tmp, JSON.stringify(file, null, 2), 'utf8')
      renameSync(tmp, repoCacheFile())
    } catch {
      /* cache write failures are non-fatal */
    }
  }

  // ---- repository ---------------------------------------------------------

  repoUrl(): string {
    return this.store.getSettings().providersRepoUrl || OFFICIAL_REPO_URL
  }

  async setRepoUrl(url: string): Promise<RepoState> {
    const clean = String(url || '').trim()
    if (!/^https?:\/\//i.test(clean)) throw new Error('Repository URL must start with http:// or https://')
    this.store.updateSettings({ providersRepoUrl: clean })
    this.memManifest = null
    return this.repo(true)
  }

  async repo(refresh = false, timeoutMs = 20000): Promise<RepoState> {
    const repoUrl = this.repoUrl()
    const cached = this.repoCache && this.repoCache.repoUrl === repoUrl ? this.repoCache : null
    if (!refresh && this.memManifest && this.memManifest.repoUrl === repoUrl) {
      return { repoUrl, fetchedAt: this.memManifest.fetchedAt, manifest: this.memManifest.manifest, error: null }
    }
    if (!refresh && cached) {
      this.memManifest = { repoUrl, manifest: cached.manifest, fetchedAt: cached.fetchedAt }
      return { repoUrl, fetchedAt: cached.fetchedAt, manifest: cached.manifest, error: null }
    }
    try {
      const raw = await netFetchJson<unknown>(repoUrl, {
        timeoutMs,
        maxBytes: 2 * 1024 * 1024,
        headers: { 'User-Agent': 'MOVEXA-Windows/0.1' }
      })
      const manifest = normalizeManifest(raw)
      const fetchedAt = Date.now()
      const file: RepoCacheFile = { repoUrl, fetchedAt, manifest }
      this.repoCache = file
      this.memManifest = { repoUrl, manifest, fetchedAt }
      this.writeRepoCache(file)
      return { repoUrl, fetchedAt, manifest, error: null }
    } catch (err) {
      return {
        repoUrl,
        fetchedAt: cached?.fetchedAt ?? null,
        manifest: cached?.manifest ?? null,
        error: errMessage(err)
      }
    }
  }

  private async findEntry(providerId: string): Promise<{ entry: ProviderManifestEntry; manifestUrl: string }> {
    let state = await this.repo(false)
    if (state.error && !state.manifest) state = await this.repo(true)
    let entry = state.manifest?.sources.find((s) => s.id === providerId)
    if (!entry) {
      state = await this.repo(true)
      entry = state.manifest?.sources.find((s) => s.id === providerId)
    }
    if (!entry) throw new Error(`Provider "${providerId}" was not found in the repository manifest.`)
    return { entry, manifestUrl: state.repoUrl }
  }

  // ---- installed providers ------------------------------------------------

  private metaPath(id: string): string {
    return join(providerDir(id), 'meta.json')
  }

  private readMeta(id: string): InstalledMeta | null {
    try {
      const file = this.metaPath(id)
      if (!existsSync(file)) return null
      const meta = JSON.parse(readFileSync(file, 'utf8')) as InstalledMeta
      if (!meta || typeof meta.id !== 'string') return null
      return meta
    } catch {
      return null
    }
  }

  private writeMeta(meta: InstalledMeta): void {
    const dir = providerDir(meta.id)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const tmp = `${this.metaPath(meta.id)}.tmp`
    writeFileSync(tmp, JSON.stringify(meta, null, 2), 'utf8')
    renameSync(tmp, this.metaPath(meta.id))
  }

  private toPublic(meta: InstalledMeta): InstalledProvider {
    return {
      id: meta.id,
      name: meta.name,
      version: meta.version,
      type: meta.type,
      lang: meta.lang,
      description: meta.description,
      domain: meta.domain,
      sourceUrl: meta.scriptUrl,
      iconUrl: meta.iconUrl,
      nsfw: meta.nsfw,
      repoUrl: meta.repoUrl,
      sha256: meta.sha256,
      installedAt: meta.installedAt,
      updatedAt: meta.updatedAt,
      enabled: meta.enabled !== false,
      info: meta.info
    }
  }

  installed(): InstalledProvider[] {
    if (!existsSync(providersDir())) return []
    const out: InstalledProvider[] = []
    for (const dirent of readdirSync(providersDir(), { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue
      const meta = this.readMeta(dirent.name)
      if (meta) out.push(this.toPublic(meta))
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  installedMeta(providerId: string): InstalledMeta {
    const meta = this.readMeta(providerId)
    if (!meta) throw new Error(`Provider "${providerId}" is not installed.`)
    return meta
  }

  async install(providerId: string, onStep?: (step: string) => void): Promise<InstalledProvider[]> {
    const { entry, manifestUrl } = await this.findEntry(providerId)
    const scriptUrl = new URL(entry.url, manifestUrl).toString()
    const iconUrl = entry.icon ? new URL(entry.icon, manifestUrl).toString() : ''

    onStep?.('Downloading provider…')
    const res = await netRequestBytes(scriptUrl, {
      timeoutMs: 45000,
      maxBytes: 5 * 1024 * 1024,
      headers: { 'User-Agent': 'MOVEXA-Windows/0.1' }
    })
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`Download failed (HTTP ${res.status}) for ${entry.name}`)
    }
    const scriptBytes = res.bytes
    const scriptText = new TextDecoder('utf-8').decode(scriptBytes)
    const actualSha = createHash('sha256').update(scriptBytes).digest('hex')
    const expected = (entry.sha256 || '').trim().toLowerCase()
    if (!expected) {
      throw new Error(`Manifest entry "${entry.id}" is missing a sha256 checksum; refusing to install.`)
    }
    if (actualSha !== expected) {
      throw new Error(
        `Checksum mismatch for ${entry.name}. Expected ${expected.slice(0, 12)}…, got ${actualSha.slice(0, 12)}….`
      )
    }

    let iconBytes: Buffer | null = null
    if (iconUrl) {
      try {
        const iconRes = await netRequestBytes(iconUrl, {
          timeoutMs: 20000,
          maxBytes: 2 * 1024 * 1024,
          headers: { 'User-Agent': 'MOVEXA-Windows/0.1' }
        })
        if (iconRes.status >= 200 && iconRes.status < 300 && iconRes.bytes.length > 0) {
          iconBytes = iconRes.bytes
        }
      } catch {
        iconBytes = null
      }
    }

    const previous = this.readMeta(entry.id)
    const dir = providerDir(entry.id)
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'provider.js'), scriptText, 'utf8')
    if (iconBytes) {
      writeFileSync(join(dir, 'icon.png'), iconBytes)
    } else if (existsSync(join(dir, 'icon.png'))) {
      try {
        rmSync(join(dir, 'icon.png'))
      } catch {
        /* ignore */
      }
    }

    onStep?.('Verifying provider…')
    this.runtime.unload(entry.id)
    try {
      await this.runtime.load(entry.id, scriptText, `install:${actualSha}:${randomBytes(4).toString('hex')}`)
    } catch (loadErr) {
      // Roll back the broken install.
      this.runtime.unload(entry.id)
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
      if (previous) {
        // Previous install directory was overwritten; make the user retry.
      }
      throw new Error(`${entry.name} failed to load: ${errMessage(loadErr)}`)
    }

    let info: Record<string, unknown> | undefined
    try {
      const rawInfo = await this.runtime.call(entry.id, 'getInfo', [], 10000)
      if (rawInfo && typeof rawInfo === 'object' && !Array.isArray(rawInfo)) {
        info = rawInfo as Record<string, unknown>
      }
    } catch {
      info = undefined
    }

    const now = Date.now()
    const meta: InstalledMeta = {
      id: entry.id,
      name: asString(info?.name, entry.name) || entry.name,
      version: asString(info?.version, entry.version || '1.0.0') || '1.0.0',
      type: asString(info?.type, entry.type || 'anime') || 'anime',
      lang: asString(info?.lang, entry.lang || 'en') || 'en',
      description: entry.description || '',
      domain: entry.domain || asString(info?.baseUrl) || '',
      sourceUrl: scriptUrl,
      iconUrl,
      nsfw: Boolean(entry.nsfw),
      repoUrl: manifestUrl,
      sha256: actualSha,
      scriptUrl,
      installedAt: previous?.installedAt ?? now,
      updatedAt: now,
      enabled: previous ? previous.enabled !== false : true,
      info
    }
    this.writeMeta(meta)
    this.onChanged?.()
    return this.installed()
  }

  uninstall(providerId: string): InstalledProvider[] {
    this.runtime.unload(providerId)
    const dir = providerDir(providerId)
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
    this.onChanged?.()
    return this.installed()
  }

  setEnabled(providerId: string, enabled: boolean): InstalledProvider[] {
    const meta = this.installedMeta(providerId)
    meta.enabled = Boolean(enabled)
    this.writeMeta(meta)
    if (!enabled) this.runtime.unload(providerId)
    this.onChanged?.()
    return this.installed()
  }

  private async ensureLoaded(providerId: string): Promise<{ meta: InstalledMeta; ref: { id: string; name: string } }> {
    const meta = this.installedMeta(providerId)
    if (meta.enabled === false) throw new Error(`${meta.name} is disabled. Enable it in Sources.`)
    const scriptFile = join(providerDir(providerId), 'provider.js')
    if (!existsSync(scriptFile)) throw new Error(`${meta.name} is missing its provider script. Reinstall it.`)
    const code = readFileSync(scriptFile, 'utf8')
    await this.runtime.load(providerId, code, `installed:${meta.sha256}:${meta.updatedAt}`)
    return { meta, ref: { id: meta.id, name: meta.name } }
  }

  // ---- normalized calls ---------------------------------------------------

  async home(providerId: string): Promise<HomePageResult> {
    let ref: { id: string; name: string } | null = null
    try {
      const loaded = await this.ensureLoaded(providerId)
      ref = loaded.ref
      let rows: HomePageResult['rows'] = []
      let homeError: string | null = null
      try {
        const raw = await this.runtime.call(providerId, 'getHome', [{ category: 'sub' }], 45000)
        rows = parseHomeRows(raw, ref, false)
      } catch (err) {
        homeError = errMessage(err)
      }
      if (rows.length === 0) {
        try {
          const raw = await this.runtime.call(
            providerId,
            'popular',
            [{ page: 1, category: 'sub' }],
            25000
          )
          let decoded: unknown = raw
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const m = raw as Record<string, unknown>
            decoded = m['items'] ?? m['results'] ?? raw
          }
          const items = parseSearchResults(decoded, ref)
          if (items.length > 0) {
            rows = [
              {
                id: `${providerId}:popular`,
                rowId: 'popular',
                title: 'Popular',
                providerId,
                providerName: ref.name,
                paged: false,
                items
              }
            ]
            homeError = null
          }
        } catch (err) {
          if (!homeError) homeError = errMessage(err)
        }
      }
      if (rows.length === 0 && homeError) {
        return { providerId, rows: [], error: homeError }
      }
      return { providerId, rows }
    } catch (err) {
      return {
        providerId,
        rows: [],
        error: errMessage(err)
      }
    }
  }

  async homePage(providerId: string, rowId: string, page: number): Promise<MediaItem[]> {
    const { ref } = await this.ensureLoaded(providerId)
    const raw = await this.runtime.call(
      providerId,
      'getHomePage',
      [rowId, Math.max(1, page), { category: 'sub' }],
      20000
    )
    let decoded: unknown = raw
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const m = raw as Record<string, unknown>
      decoded = m['items'] ?? m['results'] ?? raw
    }
    return parseSearchResults(decoded, ref)
  }

  async search(providerId: string, query: string): Promise<MediaItem[]> {
    const { ref } = await this.ensureLoaded(providerId)
    const q = String(query || '').trim()
    if (!q) return []
    const raw = await this.runtime.call(providerId, 'search', [q, 1, { category: '' }], 30000)
    return parseSearchResults(raw, ref)
  }

  async detail(providerId: string, url: string): Promise<MediaDetail> {
    const { ref } = await this.ensureLoaded(providerId)
    let detail: unknown
    let detailError: unknown
    try {
      detail = await this.runtime.call(providerId, 'getDetail', [url, { category: 'sub' }], 30000)
    } catch (err) {
      detailError = err
    }
    const detailObj = detail && typeof detail === 'object' && !Array.isArray(detail) ? (detail as Record<string, unknown>) : null
    const hasEpisodes = Boolean(detailObj && Array.isArray(detailObj['episodes']) && (detailObj['episodes'] as unknown[]).length > 0)
    let episodesFallback: unknown
    if (!hasEpisodes) {
      try {
        episodesFallback = await this.runtime.call(providerId, 'getEpisodes', [url, { category: 'sub' }], 20000)
      } catch (err) {
        if (!detailObj) throw detailError ?? err
      }
    }
    if (!detailObj && episodesFallback == null) {
      throw detailError instanceof Error ? detailError : new Error(`No details returned for ${url}`)
    }
    return parseMedia(detail, { provider: ref, url, episodesFallback })
  }

  async links(providerId: string, episodeData: string, fast = false): Promise<PlayLinks> {
    await this.ensureLoaded(providerId)
    const raw = await this.runtime.call(providerId, 'getVideoSources', [episodeData, Boolean(fast)], 60000)
    return parseLinks(raw)
  }

  async test(providerId: string): Promise<ProviderTestResult> {
    const started = Date.now()
    try {
      const { meta, ref } = await this.ensureLoaded(providerId)
      let infoName = meta.name
      try {
        const info = await this.runtime.call(providerId, 'getInfo', [], 10000)
        if (info && typeof info === 'object' && !Array.isArray(info)) {
          const n = (info as Record<string, unknown>)['name']
          if (typeof n === 'string' && n.trim()) infoName = n.trim()
        }
      } catch {
        /* older providers may omit getInfo */
      }
      const results = await this.search(providerId, 'one')
      const ms = Date.now() - started
      return {
        providerId,
        ok: true,
        ms,
        results: results.length,
        message: `${ref.name} responded as "${infoName}" — search returned ${results.length} title${results.length === 1 ? '' : 's'}`
      }
    } catch (err) {
      return { providerId, ok: false, ms: Date.now() - started, message: errMessage(err) }
    }
  }
}
