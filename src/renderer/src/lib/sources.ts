import type { Settings, StreamSource } from '@shared/types'
import { qualityRank } from '@shared/util'

/** Preferred quality bucket in pixels (0 = auto). */
export function preferencePixels(pref: Settings['preferredQuality']): number {
  switch (pref) {
    case '1080p':
      return 1080
    case '720p':
      return 720
    case '480p':
      return 480
    default:
      return 0
  }
}

/** Chooses the best initial source index for the user's preferred quality. */
export function chooseSourceIndex(
  sources: StreamSource[],
  pref: Settings['preferredQuality']
): number {
  if (sources.length === 0) return -1
  const target = preferencePixels(pref)
  const ranked = sources.map((s, i) => ({
    i,
    q: qualityRank(s.quality, s.name),
    hls: s.isM3u8 ? 1 : 0,
    dash: s.isDash ? 1 : 0
  }))

  if (target > 0) {
    // Exact bucket first, then nearest bucket, then anything.
    const exact = ranked.find((r) => r.q === target && !r.dash)
    if (exact) return exact.i
    const nearest = [...ranked]
      .filter((r) => !r.dash && r.q > 0)
      .sort((a, b) => Math.abs(a.q - target) - Math.abs(b.q - target) || b.q - a.q || a.i - b.i)[0]
    if (nearest) return nearest.i
    return ranked.find((r) => !r.dash)?.i ?? 0
  }

  // Auto: highest known quality wins, then non-DASH, then HLS, then provider order.
  const sorted = [...ranked].sort(
    (a, b) => b.q - a.q || a.dash - b.dash || b.hls - a.hls || a.i - b.i
  )
  return sorted[0]?.i ?? 0
}

export function sourceLabel(s: StreamSource): string {
  const parts: string[] = []
  parts.push(s.name || 'Video')
  if (s.quality && !/quality/i.test(s.quality) && !s.name.toLowerCase().includes(s.quality.toLowerCase())) {
    parts.push(s.quality)
  }
  return parts.join(' · ')
}

export function sourceBadge(s: StreamSource): string {
  if (s.isDash) return 'DASH'
  if (s.isM3u8) return 'HLS'
  return 'MP4'
}

export function mergeHeaders(
  source: StreamSource | null | undefined,
  referer?: string
): Record<string, string> {
  const headers: Record<string, string> = { ...(source?.headers || {}) }
  const ref = source?.referer || referer
  if (ref && !Object.keys(headers).some((k) => k.toLowerCase() === 'referer' || k.toLowerCase() === 'referrer')) {
    headers['Referer'] = ref
  }
  return headers
}
