import type {
  Episode,
  HomeRow,
  MediaDetail,
  MediaItem,
  PlayLinks,
  StreamSource,
  SubtitleTrack
} from '../../shared/types'
import { mediaKey } from '../../shared/util'

export interface ProviderRef {
  id: string
  name: string
}

function asText(v: unknown): string | undefined {
  if (typeof v === 'string') {
    const t = v.trim()
    return t || undefined
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return undefined
}

function asInt(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.trunc(v)
  if (typeof v === 'string') {
    const m = v.match(/-?\d+/)
    if (m) {
      const n = parseInt(m[0], 10)
      if (Number.isFinite(n)) return n
    }
  }
  return undefined
}

function asYear(v: unknown): number | undefined {
  const n = asInt(v)
  if (n != null && n >= 1900 && n <= 2100) return n
  return undefined
}

function qualityFromLabel(label?: string): string | undefined {
  if (!label) return undefined
  const m = label.match(/(\d{3,4}p)/i)
  if (m) return m[1].toLowerCase()
  if (/4k|uhd/i.test(label)) return '2160p'
  return undefined
}

function qualityText(v: unknown): string | undefined {
  if (typeof v === 'number') return `${v}p`
  if (typeof v === 'string') {
    const q = v.trim()
    if (!q) return undefined
    return qualityFromLabel(q) ?? q
  }
  return undefined
}

function pickText(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const t = asText(obj[k])
    if (t) return t
  }
  return undefined
}

function headerValue(headers: Record<string, unknown>, name: string): string | undefined {
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === name.toLowerCase() && v != null) return String(v)
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

function itemFromRaw(raw: unknown, provider: ProviderRef): MediaItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const title = pickText(r, ['title', 'name'])
  const url = pickText(r, ['url', 'link', 'href'])
  if (!title || !url) return null
  return {
    key: mediaKey(provider.id, url),
    providerId: provider.id,
    providerName: provider.name,
    title,
    url,
    cover: pickText(r, ['cover', 'poster', 'posterUrl', 'image', 'thumbnail']),
    type: asText(r['type']),
    quality: qualityText(r['quality']),
    score: asText(r['score']) ?? asText(r['rating'])
  }
}

export function parseSearchResults(decoded: unknown, provider: ProviderRef): MediaItem[] {
  let rows: unknown = decoded
  if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
    const d = decoded as Record<string, unknown>
    rows = d['items'] ?? d['results'] ?? d['data']
  }
  if (!Array.isArray(rows)) return []
  const out: MediaItem[] = []
  for (const raw of rows) {
    const item = itemFromRaw(raw, provider)
    if (item) out.push(item)
  }
  return out
}

export function parseHomeRows(decoded: unknown, provider: ProviderRef, hasNext = false): HomeRow[] {
  let rows: unknown[] = []
  if (Array.isArray(decoded)) rows = decoded
  else if (decoded && typeof decoded === 'object') {
    const d = decoded as Record<string, unknown>
    const raw = d['sections'] ?? d['lists'] ?? d['rows'] ?? d['items']
    if (Array.isArray(raw)) rows = raw
  }
  const out: HomeRow[] = []
  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== 'object') continue
    const r = rawRow as Record<string, unknown>
    const title = pickText(r, ['title', 'name'])
    if (!title) continue
    const rawItems = r['items'] ?? r['entries'] ?? r['results']
    if (!Array.isArray(rawItems)) continue
    const items: MediaItem[] = []
    for (const raw of rawItems) {
      const item = itemFromRaw(raw, provider)
      if (item) items.push(item)
    }
    if (items.length === 0) continue
    const rowId = asText(r['id']) ?? title.toLowerCase().replace(/\s+/g, '-')
    out.push({
      id: `${provider.id}:${rowId}`,
      rowId,
      title,
      providerId: provider.id,
      providerName: provider.name,
      paged: hasNext,
      items
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Detail & episodes
// ---------------------------------------------------------------------------

function episodeFromRaw(raw: unknown, index: number): Episode | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const data = pickText(r, ['url', 'link', 'href', 'data'])
  if (!data) return null
  const numberRaw = r['number'] ?? r['episode']
  const number = asInt(numberRaw) ?? index
  const title = pickText(r, ['title', 'name']) ?? `Episode ${number}`
  const season = asInt(r['season'])
  return {
    index,
    number,
    ...(season != null ? { season } : {}),
    title,
    data
  }
}

export function parseMedia(
  decoded: unknown,
  opts: { provider: ProviderRef; url: string; name?: string; episodesFallback?: unknown }
): MediaDetail {
  const map: Record<string, unknown> =
    decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>)
      : {}
  const fb = opts.episodesFallback
  let rawEpisodes: unknown = Array.isArray(map['episodes']) ? map['episodes'] : undefined
  if (!rawEpisodes) {
    if (fb && typeof fb === 'object' && !Array.isArray(fb) && Array.isArray((fb as Record<string, unknown>)['episodes'])) {
      rawEpisodes = (fb as Record<string, unknown>)['episodes']
    } else {
      rawEpisodes = fb
    }
  }
  const episodes: Episode[] = []
  if (Array.isArray(rawEpisodes)) {
    let i = 0
    for (const raw of rawEpisodes) {
      i += 1
      const ep = episodeFromRaw(raw, i)
      if (ep) episodes.push(ep)
    }
  }
  const detail: MediaDetail = {
    providerId: opts.provider.id,
    providerName: opts.provider.name,
    title: pickText(map, ['title', 'name']) ?? opts.name ?? 'Untitled',
    url: pickText(map, ['url']) ?? opts.url,
    cover: pickText(map, ['cover', 'poster', 'posterUrl', 'image', 'thumbnail']),
    description: pickText(map, ['description', 'plot', 'synopsis', 'overview']),
    year: asYear(map['year'] ?? map['releaseYear'] ?? map['released']),
    type: asText(map['type']),
    episodes
  }
  const sub = map['subCount']
  const dub = map['dubCount']
  if (typeof sub === 'number') detail.subCount = Math.trunc(sub)
  if (typeof dub === 'number') detail.dubCount = Math.trunc(dub)
  return detail
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export function parseLinks(decoded: unknown): PlayLinks {
  let rawSources: unknown = decoded
  let rawSubtitles: unknown
  if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
    const d = decoded as Record<string, unknown>
    rawSources = d['sources'] ?? d['links'] ?? d['streams'] ?? []
    rawSubtitles = d['subtitles'] ?? d['tracks']
  }
  const sources: StreamSource[] = []
  if (Array.isArray(rawSources)) {
    for (const raw of rawSources) {
      if (!raw || typeof raw !== 'object') continue
      const r = raw as Record<string, unknown>
      const url = pickText(r, ['url', 'link', 'file', 'src'])
      if (!url) continue
      const lower = url.toLowerCase()
      if (!(lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('file:') || lower.startsWith('content:'))) {
        continue
      }
      const headers: Record<string, string> = {}
      const rawHeaders = r['headers']
      if (rawHeaders && typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) {
        for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
          if (v != null) headers[k] = String(v)
        }
      }
      const referer = pickText(r, ['referer', 'referrer']) ?? headerValue(headers, 'referer')
      const name = pickText(r, ['name', 'label', 'server'])
      const quality = qualityText(r['quality']) ?? qualityFromLabel(name)
      const path = lower.split('?')[0].split('#')[0]
      const inferredHls = path.endsWith('.m3u8')
      const inferredDash = path.endsWith('.mpd')
      sources.push({
        url,
        name: name ?? pickText(r, ['source', 'server', 'sourceName']) ?? quality ?? 'Video',
        ...(quality ? { quality } : {}),
        isM3u8: r['isM3u8'] === true || r['hls'] === true || inferredHls,
        ...(r['isDash'] === true || r['dash'] === true || inferredDash ? { isDash: true } : {}),
        ...(pickText(r, ['source', 'server', 'sourceName']) ? { source: pickText(r, ['source', 'server', 'sourceName']) } : {}),
        ...(referer ? { referer } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
        ...(asText(r['type']) ? { type: asText(r['type']) } : {})
      })
    }
  }
  const subtitles: SubtitleTrack[] = []
  if (Array.isArray(rawSubtitles)) {
    for (const raw of rawSubtitles) {
      if (!raw || typeof raw !== 'object') continue
      const r = raw as Record<string, unknown>
      const url = pickText(r, ['url', 'src', 'file', 'link'])
      if (!url) continue
      const lang = pickText(r, ['lang', 'label', 'srclang', 'language'])
      subtitles.push({ url, ...(lang ? { lang } : {}) })
    }
  }
  return { sources, subtitles }
}
