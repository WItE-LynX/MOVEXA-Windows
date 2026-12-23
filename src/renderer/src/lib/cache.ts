import type { HomePageResult, MediaDetail, ProgressEntry } from '@shared/types'

// ---- detail cache ---------------------------------------------------------

const DETAIL_TTL = 10 * 60_000
const detailMap = new Map<string, { at: number; detail: MediaDetail }>()

export function detailCacheKey(providerId: string, url: string): string {
  return `${providerId}::${url}`
}

export function getCachedDetail(providerId: string, url: string): MediaDetail | null {
  const hit = detailMap.get(detailCacheKey(providerId, url))
  if (!hit) return null
  if (Date.now() - hit.at > DETAIL_TTL) {
    detailMap.delete(detailCacheKey(providerId, url))
    return null
  }
  return hit.detail
}

export function putCachedDetail(detail: MediaDetail): void {
  if (!detail || !detail.url) return
  detailMap.set(detailCacheKey(detail.providerId, detail.url), { at: Date.now(), detail })
  if (detailMap.size > 160) {
    const first = detailMap.keys().next().value
    if (first) detailMap.delete(first)
  }
}

// ---- home feed cache ------------------------------------------------------

const HOME_TTL = 4 * 60_000

export interface HomeCacheEntry {
  key: string
  at: number
  data: Record<string, HomePageResult>
}

let homeCache: HomeCacheEntry | null = null

export function getHomeCache(key: string): Record<string, HomePageResult> | null {
  if (!homeCache) return null
  if (homeCache.key !== key) return null
  if (Date.now() - homeCache.at > HOME_TTL) return null
  return homeCache.data
}

export function setHomeCache(key: string, data: Record<string, HomePageResult>): void {
  homeCache = { key, at: Date.now(), data }
}

export function invalidateHomeCache(): void {
  homeCache = null
}

// ---- progress helpers -----------------------------------------------------

/** Latest progress entry for a title across all episodes. */
export function latestProgressFor(
  progress: ProgressEntry[],
  providerId: string,
  url: string
): ProgressEntry | null {
  let best: ProgressEntry | null = null
  for (const p of progress) {
    if (p.providerId !== providerId || p.url !== url) continue
    if (!best || p.updatedAt > best.updatedAt) best = p
  }
  return best
}

/** Progress entry for one specific episode (non-completed, with a real position). */
export function progressForEpisode(
  progress: ProgressEntry[],
  providerId: string,
  url: string,
  episodeIndex: number
): ProgressEntry | null {
  for (const p of progress) {
    if (p.providerId === providerId && p.url === url && p.episodeIndex === episodeIndex) return p
  }
  return null
}
