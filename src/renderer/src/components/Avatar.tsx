import { profileArts } from '../lib/assets'

const LEGACY_KEYS = ['lynx', 'snow', 'aurora', 'sassy', 'xeia', 'ember', 'frost', 'moon']

export interface AvatarDef {
  key: string
  label: string
}

/** Selectable avatars in the profile editor: the letter avatar first, then artwork 01–46. */
export const AVATARS: AvatarDef[] = [
  { key: 'letter', label: 'Initial' },
  ...Array.from({ length: 46 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0')
    return { key: `art:${n}`, label: `Artwork ${i + 1}` }
  })
]

export function isArtAvatar(avatar: string): boolean {
  return /^art:\d{2}$/.test(avatar)
}

export function artKeyFor(avatar: string): string {
  const n = avatar.slice(4)
  return `profile_${n}`
}

export function isLegacyAvatar(avatar: string): boolean {
  return LEGACY_KEYS.includes(avatar)
}

export function avatarLabel(avatar: string): string {
  if (isArtAvatar(avatar)) return `Artwork ${parseInt(avatar.slice(4), 10)}`
  if (avatar === 'letter' || isLegacyAvatar(avatar)) return 'Initial'
  return avatar
}

interface AvatarProps {
  avatar: string
  name?: string
  size?: number
  className?: string
  glow?: boolean
}

/**
 * Round profile avatar. Artwork values (`art:01`…`art:46`) render the Android
 * `profiles/profile_XX.webp` illustration; everything else falls back to the
 * dark-violet circle with the profile's initial.
 */
export function Avatar({ avatar, name, size = 40, className = '', glow = false }: AvatarProps): React.JSX.Element {
  const url = isArtAvatar(avatar) ? profileArts[artKeyFor(avatar)] : ''
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?'
  return (
    <span
      className={`avatar ${url ? 'avatar-art' : 'avatar-letter'} ${glow ? 'avatar-glow' : ''} ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
      title={name || avatar}
    >
      {url ? <img src={url} alt="" draggable={false} /> : <span aria-hidden="true">{initial}</span>}
    </span>
  )
}
