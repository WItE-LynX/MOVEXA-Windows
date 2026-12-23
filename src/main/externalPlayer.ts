import type { DetectedPlayer, ExternalPlayerId } from '../shared/types'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

interface PlayerDef {
  id: ExternalPlayerId
  name: string
  candidates: string[]
}

function playerDefs(): PlayerDef[] {
  const pf = process.env['ProgramFiles'] || 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const local = process.env['LOCALAPPDATA'] || ''
  return [
    {
      id: 'vlc',
      name: 'VLC media player',
      candidates: [join(pf, 'VideoLAN', 'VLC', 'vlc.exe'), join(pf86, 'VideoLAN', 'VLC', 'vlc.exe')]
    },
    {
      id: 'mpchc',
      name: 'MPC-HC',
      candidates: [
        join(pf, 'MPC-HC', 'mpc-hc64.exe'),
        join(pf86, 'MPC-HC', 'mpc-hc64.exe'),
        join(pf, 'MPC-HC', 'mpc-hc.exe'),
        join(pf86, 'MPC-HC', 'mpc-hc.exe')
      ]
    },
    {
      id: 'mpv',
      name: 'mpv',
      candidates: [
        join(pf, 'mpv', 'mpv.exe'),
        join(pf86, 'mpv', 'mpv.exe'),
        local ? join(local, 'Programs', 'mpv', 'mpv.exe') : '',
        'C:\\mpv\\mpv.exe'
      ].filter(Boolean)
    }
  ]
}

function findPlayer(id: ExternalPlayerId): { name: string; path: string | null } | null {
  if (id === 'off') return null
  const def = playerDefs().find((d) => d.id === id)
  if (!def) return null
  for (const candidate of def.candidates) {
    if (candidate && existsSync(candidate)) return { name: def.name, path: candidate }
  }
  return { name: def.name, path: null }
}

export function detectPlayers(): DetectedPlayer[] {
  return playerDefs().map((def) => {
    const found = def.candidates.find((c) => c && existsSync(c)) ?? null
    return { id: def.id, name: def.name, path: found }
  })
}

export function openInPlayer(
  player: ExternalPlayerId,
  url: string,
  headers: Record<string, string> = {},
  referer?: string
): { ok: boolean; error?: string } {
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Unsupported URL for external player.' }
  const found = findPlayer(player)
  if (!found) return { ok: false, error: 'Choose an external player in Settings first.' }
  if (!found.path) return { ok: false, error: `${found.name} was not found on this PC.` }

  let userAgent = ''
  const extra: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers || {})) {
    const lower = k.toLowerCase()
    if (lower === 'user-agent') userAgent = String(v)
    else if (lower !== 'referer' && lower !== 'referrer') extra[k] = String(v)
  }
  const ref = referer || headers['Referer'] || headers['referer'] || ''

  let args: string[] = [url]
  if (player === 'vlc') {
    args = [url]
    if (ref) args.push(`--http-referrer=${ref}`)
    if (userAgent) args.push(`--http-user-agent=${userAgent}`)
  } else if (player === 'mpv') {
    args = [url, '--force-window=yes']
    if (ref) args.push(`--referrer=${ref}`)
    if (userAgent) args.push(`--user-agent=${userAgent}`)
    const fields = Object.entries(extra).map(([k, v]) => `${k}: ${v}`)
    if (fields.length) args.push(`--http-header-fields=${fields.join(',')}`)
  } else if (player === 'mpchc') {
    args = [url]
  }

  try {
    const child = spawn(found.path, args, { detached: true, stdio: 'ignore' })
    child.on('error', () => {
      /* handled by caller UI via the return below in typical cases */
    })
    child.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
