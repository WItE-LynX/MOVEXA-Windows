import { protocol } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { netRequestBytes } from './http'
import { imageCacheDir } from './paths'
import { b64urlDecode } from '../shared/util'

const TRANSPARENT_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
)

interface Sniffed {
  mime: string
  ext: string
}

function sniffMime(bytes: Buffer, headerType?: string): Sniffed {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }
  if (bytes.length >= 6 && bytes.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
    return { mime: 'image/gif', ext: 'gif' }
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' }
  }
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = bytes.subarray(8, 12).toString('ascii')
    if (brand.startsWith('avif') || brand.startsWith('avis')) return { mime: 'image/avif', ext: 'avif' }
  }
  const head = bytes.subarray(0, 64).toString('utf8').trimStart().toLowerCase()
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return { mime: 'image/svg+xml', ext: 'svg' }
  }
  const header = (headerType || '').split(';')[0].trim().toLowerCase()
  if (header.startsWith('image/')) {
    const ext = header === 'image/jpeg' ? 'jpg' : header.replace('image/', '').replace(/[^a-z0-9]/g, '') || 'img'
    return { mime: header, ext }
  }
  return { mime: 'application/octet-stream', ext: 'bin' }
}

const KNOWN_EXTS = ['png', 'jpg', 'webp', 'avif', 'gif', 'svg', 'bin', 'img']

function findCached(hash: string): { file: string; ext: string } | null {
  for (const ext of KNOWN_EXTS) {
    const file = join(imageCacheDir(), `${hash}.${ext}`)
    if (existsSync(file)) return { file, ext }
  }
  return null
}

function pruneCache(): void {
  try {
    const dir = imageCacheDir()
    const files = readdirSync(dir)
    if (files.length <= 700) return
    const entries = files
      .map((f) => {
        const full = join(dir, f)
        try {
          return { full, mtime: statSync(full).mtimeMs }
        } catch {
          return null
        }
      })
      .filter((e): e is { full: string; mtime: number } => e !== null)
      .sort((a, b) => a.mtime - b.mtime)
    for (const entry of entries.slice(0, entries.length - 450)) {
      try {
        unlinkSync(entry.full)
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}

export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'movexa-img',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

export function setupImageProtocol(): void {
  protocol.handle('movexa-img', async (request) => {
    try {
      const parsed = new URL(request.url)
      const encoded = parsed.searchParams.get('u') || ''
      const encodedRef = parsed.searchParams.get('r') || ''
      let target = ''
      try {
        target = b64urlDecode(encoded)
      } catch {
        target = ''
      }
      if (!/^https?:\/\//i.test(target)) {
        return new Response(TRANSPARENT_PNG, { status: 404, headers: { 'content-type': 'image/png' } })
      }
      let referer = ''
      if (encodedRef) {
        try {
          referer = b64urlDecode(encodedRef)
        } catch {
          referer = ''
        }
      }
      // No default Referer: metadata CDNs (TMDB / AniList) do not need one, and
      // provider-hosted art already passes an explicit `r=` referer from the caller.
      const hash = createHash('sha1').update(target).digest('hex')
      const cached = findCached(hash)
      if (cached) {
        const bytes = readFileSync(cached.file)
        const mime = sniffMime(bytes).mime
        return new Response(new Uint8Array(bytes), {
          status: 200,
          headers: {
            'content-type': mime,
            'cache-control': 'public, max-age=604800'
          }
        })
      }

      const res = await netRequestBytes(target, {
        headers: {
          ...(referer ? { Referer: referer } : {}),
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        },
        timeoutMs: 45000,
        maxBytes: 12 * 1024 * 1024
      })
      if (res.status < 200 || res.status >= 300) {
        return new Response(TRANSPARENT_PNG, { status: 404, headers: { 'content-type': 'image/png' } })
      }
      const sniffed = sniffMime(res.bytes, res.headers['content-type'])
      if (sniffed.mime === 'application/octet-stream') {
        return new Response(TRANSPARENT_PNG, { status: 404, headers: { 'content-type': 'image/png' } })
      }
      try {
        if (!existsSync(imageCacheDir())) mkdirSync(imageCacheDir(), { recursive: true })
        writeFileSync(join(imageCacheDir(), `${hash}.${sniffed.ext}`), res.bytes)
        pruneCache()
      } catch {
        /* cache write failures are non-fatal */
      }
      return new Response(new Uint8Array(res.bytes), {
        status: 200,
        headers: {
          'content-type': sniffed.mime,
          'cache-control': 'public, max-age=604800'
        }
      })
    } catch {
      return new Response(TRANSPARENT_PNG, { status: 404, headers: { 'content-type': 'image/png' } })
    }
  })
}
