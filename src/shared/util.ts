// Small pure helpers shared between main, preload and renderer.

/** Stable, compact 64-bit-ish hash (two FNV-1a passes) rendered in base36. */
export function hashKey(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= c + i
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)
}

export function mediaKey(providerId: string, url: string): string {
  return `${providerId}:${hashKey(url)}`
}

export function progressKey(providerId: string, url: string, episodeIndex: number): string {
  return `${providerId}:${hashKey(url)}:${episodeIndex}`
}

export function historyKey(providerId: string, url: string, episodeNumber: number): string {
  return `${providerId}:${hashKey(url)}:${episodeNumber}`
}

export function sanitizeProviderId(id: string): string {
  return String(id || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48)
}

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

export function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00'
  const s = Math.floor(totalSeconds % 60)
  const m = Math.floor((totalSeconds / 60) % 60)
  const h = Math.floor(totalSeconds / 3600)
  const ss = String(s).padStart(2, '0')
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let value = bytes
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}

export function timeAgo(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts)
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const hrs = Math.floor(min / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `${days}d ago`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}mo ago`
  return `${Math.floor(months / 12)}y ago`
}

export function parseVersion(v: string): number[] {
  return String(v || '')
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((p) => parseInt(p, 10))
    .map((n) => (Number.isFinite(n) ? n : 0))
}

/** Returns true when `candidate` is strictly newer than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

/** Base64url encode for UTF-8 strings. Works in Node and the browser. */
export function b64urlEncode(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  const b64 =
    typeof btoa === 'function' ? btoa(bin) : (globalThis as any).Buffer.from(bytes).toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function b64urlDecode(input: string): string {
  const norm = input.replace(/-/g, '+').replace(/_/g, '/')
  const pad = norm + '='.repeat((4 - (norm.length % 4)) % 4)
  const bin =
    typeof atob === 'function' ? atob(pad) : (globalThis as any).Buffer.from(pad, 'base64').toString('binary')
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function titleCase(s: string): string {
  if (!s) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function typeLabel(type?: string): string {
  const t = String(type || '').toLowerCase()
  switch (t) {
    case 'anime':
      return 'Anime'
    case 'movie':
    case 'movies':
    case 'film':
      return 'Movie'
    case 'series':
    case 'tv':
    case 'tvshow':
    case 'tvshows':
      return 'Series'
    case 'manga':
      return 'Manga'
    case 'novel':
      return 'Novel'
    case 'drama':
      return 'Drama'
    default:
      return type ? titleCase(type) : ''
  }
}

/** Builds a quality bucket (e.g. "1080p") used for source sorting. */
export function qualityRank(quality?: string, name?: string): number {
  const text = `${quality || ''} ${name || ''}`.toLowerCase()
  if (/2160|4k|uhd/.test(text)) return 2160
  if (/1440/.test(text)) return 1440
  if (/1080|fhd/.test(text)) return 1080
  if (/720|hd/.test(text)) return 720
  if (/480|sd/.test(text)) return 480
  if (/360/.test(text)) return 360
  return 0
}
