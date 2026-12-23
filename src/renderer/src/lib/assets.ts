// Static asset manifest for the renderer. Every file here is copied from the
// Android MOVEXA app assets (read-only source) and bundled with the Windows app.
import logo from '../../assets/branding/logo.png'
import guestAvatar from '../../assets/branding/guest_avatar.png'
import leadDev from '../../assets/branding/lead_developer.png'
import { PROFILE_ARTS } from '@shared/types'

const profileGlob = import.meta.glob('../../assets/profiles/*.webp', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>
const streamingGlob = import.meta.glob('../../assets/streaming/*.png', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>
const iconGlob = import.meta.glob('../../assets/icons/*.png', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

function stem(path: string): string {
  const file = path.split('/').pop() || path
  return file.replace(/\.(webp|png|jpe?g)$/i, '')
}

function mapGlob(glob: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, url] of Object.entries(glob)) out[stem(key)] = url
  return out
}

export const profileArts = mapGlob(profileGlob)
export const streamingLogos = mapGlob(streamingGlob)
export const icons = mapGlob(iconGlob)

export { logo as brandLogo, guestAvatar, leadDev }

/** All 46 profile backdrops in order: `{ name: 'profile_01.webp', url }`. */
export const PROFILE_ART_LIST = PROFILE_ARTS.map((name) => ({
  name,
  url: profileArts[stem(name)] || ''
})).filter((a) => Boolean(a.url))

export function profileArtUrl(name?: string): string {
  if (!name) return PROFILE_ART_LIST[0]?.url || ''
  return profileArts[stem(name)] || PROFILE_ART_LIST[0]?.url || ''
}

/** `profile_07.webp` → `profile_07` (the glob key). */
export function profileArtKey(name?: string): string {
  return name ? stem(name) : ''
}

export interface StreamingService {
  slug: string
  name: string
  logoUrl: string
  tone: 'light' | 'dark'
}

const FEATURED_SERVICES: { slug: string; name: string; tone: 'light' | 'dark' }[] = [
  { slug: 'crunchyroll', name: 'Crunchyroll', tone: 'light' },
  { slug: 'netflix', name: 'Netflix', tone: 'dark' },
  { slug: 'prime', name: 'Prime Video', tone: 'dark' },
  { slug: 'disney', name: 'Disney+', tone: 'light' },
  { slug: 'hbo', name: 'HBO Max', tone: 'light' },
  { slug: 'apple', name: 'Apple TV+', tone: 'light' },
  { slug: 'paramount', name: 'Paramount+', tone: 'light' },
  { slug: 'mubi', name: 'MUBI', tone: 'light' },
  { slug: 'plex', name: 'Plex', tone: 'light' },
  { slug: 'tubi-tv', name: 'Tubi TV', tone: 'light' },
  { slug: 'pluto-tv', name: 'Pluto TV', tone: 'dark' },
  { slug: 'youtube-premium', name: 'YouTube Premium', tone: 'light' }
]

export const STREAMING_SERVICES: StreamingService[] = FEATURED_SERVICES.map((s) => ({
  ...s,
  logoUrl: streamingLogos[s.slug] || ''
})).filter((s) => Boolean(s.logoUrl))
