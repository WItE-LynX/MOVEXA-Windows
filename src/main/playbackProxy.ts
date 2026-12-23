import { randomBytes } from 'node:crypto'
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { netRequestBytes, openUpstream } from './http'
import { b64urlDecode, b64urlEncode } from '../shared/util'
import type { CreateSessionInput, CreateSessionResult } from '../shared/types'

interface PlaybackSessionInternal {
  sid: string
  url: string
  headers: Record<string, string>
  userAgent?: string
  createdAt: number
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': '*'
}

function splitUserAgent(headers: Record<string, string>): {
  headers: Record<string, string>
  userAgent?: string
} {
  const out: Record<string, string> = {}
  let userAgent: string | undefined
  for (const [key, value] of Object.entries(headers || {})) {
    if (value == null) continue
    const lower = key.toLowerCase()
    if (lower === 'user-agent') {
      userAgent = String(value)
      continue
    }
    if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue
    out[key] = String(value)
  }
  return { headers: out, userAgent }
}

function isPlaylistUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (/\.m3u8?$/i.test(u.pathname)) return true
    if (/m3u8/i.test(u.pathname)) return true
    return false
  } catch {
    return false
  }
}

export class PlaybackProxy {
  private server: Server
  private port = 0
  readonly token = randomBytes(12).toString('hex')
  private sessions = new Map<string, PlaybackSessionInternal>()

  constructor() {
    this.server = createServer((req, res) => {
      void this.handleRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          res.writeHead(502, { ...CORS_HEADERS, 'content-type': 'text/plain' })
        }
        try {
          res.end(`Proxy error: ${err instanceof Error ? err.message : String(err)}`)
        } catch {
          /* ignore */
        }
      })
    })
    this.server.on('clientError', (_err, socket) => {
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
    })
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, '127.0.0.1', () => {
        this.server.removeListener('error', reject)
        const addr = this.server.address() as AddressInfo
        this.port = addr.port
        resolve()
      })
    })
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
  }

  get baseWithToken(): string {
    return `http://127.0.0.1:${this.port}/${this.token}`
  }

  get basePublic(): string {
    return `http://127.0.0.1:${this.port}`
  }

  createSession(input: CreateSessionInput): CreateSessionResult {
    const rawHeaders: Record<string, string> = { ...(input.headers || {}) }
    if (input.referer) rawHeaders['Referer'] = input.referer
    if (!Object.keys(rawHeaders).some((k) => k.toLowerCase() === 'user-agent')) {
      rawHeaders['User-Agent'] =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    }
    const { headers, userAgent } = splitUserAgent(rawHeaders)
    const sid = randomBytes(8).toString('hex')
    this.sessions.set(sid, {
      sid,
      url: input.url,
      headers,
      userAgent,
      createdAt: Date.now()
    })
    // Keep the session table small.
    if (this.sessions.size > 40) {
      const oldest = [...this.sessions.values()].sort((a, b) => a.createdAt - b.createdAt)
      for (const s of oldest.slice(0, this.sessions.size - 40)) this.sessions.delete(s.sid)
    }
    const base = this.baseWithToken
    return {
      sid,
      base,
      token: this.token,
      directUrl: `${base}/d/${sid}`,
      hlsUrl: `${base}/h/${sid}/index.m3u8`
    }
  }

  revokeSession(sid: string): void {
    this.sessions.delete(sid)
  }

  subtitleProxyUrl(sid: string, url: string): string {
    return `${this.baseWithToken}/sub/${sid}?u=${b64urlEncode(url)}`
  }

  private cors(res: ServerResponse): void {
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.setHeader(k, v)
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    this.cors(res)
    const method = (req.method || 'GET').toUpperCase()
    if (method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain' })
      res.end('Method not allowed')
      return
    }
    const parsed = new URL(req.url || '/', `http://127.0.0.1:${this.port}`)
    const parts = parsed.pathname.split('/').filter(Boolean)
    // [token, kind, ...rest]
    if (parts[0] !== this.token) {
      res.writeHead(403, { 'content-type': 'text/plain' })
      res.end('Forbidden')
      return
    }
    const kind = parts[1]
    const headerOnly = method === 'HEAD'

    if (kind === 'd' && parts[2]) {
      const session = this.sessions.get(parts[2])
      if (!session) {
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('Unknown playback session')
        return
      }
      this.streamUpstream(req, res, session.url, session, headerOnly)
      return
    }

    if (kind === 'h' && parts[2]) {
      const session = this.sessions.get(parts[2])
      if (!session) {
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('Unknown playback session')
        return
      }
      if (parts[3] === 'index.m3u8') {
        await this.servePlaylist(res, session, session.url, headerOnly)
        return
      }
      if (parts[3] === 'x') {
        const encoded = parsed.searchParams.get('u') || ''
        let target = ''
        try {
          target = b64urlDecode(encoded)
        } catch {
          target = ''
        }
        if (!/^https?:\/\//i.test(target)) {
          res.writeHead(400, { 'content-type': 'text/plain' })
          res.end('Bad target URL')
          return
        }
        const k = parsed.searchParams.get('k') || 'seg'
        if (k === 'pl' || isPlaylistUrl(target)) {
          await this.servePlaylist(res, session, target, headerOnly)
          return
        }
        this.streamUpstream(req, res, target, session, headerOnly)
        return
      }
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('Not found')
      return
    }

    if (kind === 'sub' && parts[2]) {
      const session = this.sessions.get(parts[2])
      if (!session) {
        res.writeHead(404, { 'content-type': 'text/plain' })
        res.end('Unknown session')
        return
      }
      const encoded = parsed.searchParams.get('u') || ''
      let target = ''
      try {
        target = b64urlDecode(encoded)
      } catch {
        target = ''
      }
      if (!/^https?:\/\//i.test(target)) {
        res.writeHead(400, { 'content-type': 'text/plain' })
        res.end('Bad subtitle URL')
        return
      }
      try {
        const subHeaders: Record<string, string> = {
          ...session.headers,
          Referer: session.headers['Referer'] || session.headers['referer'] || session.url
        }
        if (session.userAgent) subHeaders['User-Agent'] = session.userAgent
        const upstream = await netRequestBytes(target, {
          headers: subHeaders,
          timeoutMs: 20000,
          maxBytes: 4 * 1024 * 1024
        })
        res.writeHead(upstream.status, {
          'content-type': upstream.headers['content-type'] || 'text/plain; charset=utf-8',
          'cache-control': 'no-store'
        })
        res.end(headerOnly ? undefined : upstream.bytes)
      } catch (err) {
        res.writeHead(502, { 'content-type': 'text/plain' })
        res.end(headerOnly ? undefined : `Subtitle fetch failed: ${err instanceof Error ? err.message : String(err)}`)
      }
      return
    }

    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('Not found')
  }

  private async servePlaylist(
    res: ServerResponse,
    session: PlaybackSessionInternal,
    targetUrl: string,
    headerOnly: boolean
  ): Promise<void> {
    try {
      const headers: Record<string, string> = { ...session.headers }
      if (session.userAgent) headers['User-Agent'] = session.userAgent
      const upstream = await netRequestBytes(targetUrl, {
        headers,
        timeoutMs: 25000,
        maxBytes: 8 * 1024 * 1024
      })
      if (upstream.status < 200 || upstream.status >= 300) {
        res.writeHead(502, { 'content-type': 'text/plain' })
        res.end(headerOnly ? undefined : `Playlist fetch failed (HTTP ${upstream.status})`)
        return
      }
      const text = new TextDecoder('utf-8').decode(upstream.bytes)
      const base = upstream.url || targetUrl
      const rewritten = this.rewritePlaylist(text, base, session.sid)
      res.writeHead(200, {
        'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'cache-control': 'no-store'
      })
      res.end(headerOnly ? undefined : rewritten)
    } catch (err) {
      res.writeHead(502, { 'content-type': 'text/plain' })
      res.end(headerOnly ? undefined : `Playlist error: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private proxyRef(ref: string, baseUrl: string, sid: string): string {
    let abs: string
    try {
      abs = new URL(ref, baseUrl).toString()
    } catch {
      return ref
    }
    const k = isPlaylistUrl(abs) ? 'pl' : 'seg'
    return `${this.baseWithToken}/h/${sid}/x?u=${b64urlEncode(abs)}&k=${k}`
  }

  private rewritePlaylist(text: string, baseUrl: string, sid: string): string {
    const lines = text.split(/\r?\n/)
    const out: string[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) {
        out.push(line)
        continue
      }
      if (trimmed.startsWith('#')) {
        out.push(
          line.replace(/URI="([^"]+)"/g, (_match, uri: string) => {
            return `URI="${this.proxyRef(uri, baseUrl, sid)}"`
          })
        )
      } else {
        out.push(this.proxyRef(trimmed, baseUrl, sid))
      }
    }
    return out.join('\n')
  }

  private streamUpstream(
    clientReq: IncomingMessage,
    clientRes: ServerResponse,
    targetUrl: string,
    session: PlaybackSessionInternal,
    headerOnly: boolean
  ): void {
    const headers: Record<string, string> = { ...session.headers }
    headers['Accept-Encoding'] = 'identity'
    if (session.userAgent) headers['User-Agent'] = session.userAgent
    const range = clientReq.headers.range
    if (range) headers['Range'] = String(range)
    const ifRange = clientReq.headers['if-range']
    if (ifRange) headers['If-Range'] = String(ifRange)

    const controller = new AbortController()
    let finished = false
    let upstreamStream: IncomingMessage | null = null

    const fail = (message: string): void => {
      if (finished) return
      finished = true
      try {
        controller.abort()
      } catch {
        /* ignore */
      }
      try {
        upstreamStream?.destroy()
      } catch {
        /* ignore */
      }
      if (clientRes.headersSent) {
        try {
          clientRes.destroy()
        } catch {
          /* ignore */
        }
        return
      }
      try {
        clientRes.writeHead(502, { 'content-type': 'text/plain' })
        clientRes.end(message)
      } catch {
        /* ignore */
      }
    }

    clientRes.on('close', () => {
      if (finished) return
      finished = true
      try {
        controller.abort()
      } catch {
        /* ignore */
      }
      try {
        upstreamStream?.destroy()
      } catch {
        /* ignore */
      }
    })

    openUpstream(targetUrl, { headers, timeoutMs: 25000, signal: controller.signal })
      .then((up) => {
        if (process.env.MOVEXA_PROXY_DEBUG) {
          console.log(
            `[proxy] ${headerOnly ? 'HEAD' : 'GET'} range=${String(range || '-')} ${targetUrl.slice(0, 80)} -> ${up.status} ct=${up.headers['content-type'] || '-'} cl=${up.headers['content-length'] || '-'} cr=${up.headers['content-range'] || '-'}`
          )
        }
        if (finished) {
          try {
            up.stream.destroy()
          } catch {
            /* ignore */
          }
          return
        }
        upstreamStream = up.stream
        const passthrough = new Set([
          'content-type',
          'content-length',
          'content-range',
          'accept-ranges',
          'cache-control',
          'etag',
          'last-modified'
        ])
        const outHeaders: Record<string, string> = {}
        for (const [key, value] of Object.entries(up.headers)) {
          const lower = key.toLowerCase()
          if (!passthrough.has(lower)) continue
          outHeaders[lower] = value
        }
        const status = up.status || 200
        if (headerOnly) {
          finished = true
          try {
            ;(up.stream as unknown as { destroy?: () => void }).destroy?.()
          } catch {
            /* ignore */
          }
          try {
            clientRes.writeHead(status, outHeaders)
            clientRes.end()
          } catch {
            /* ignore */
          }
          return
        }
        try {
          clientRes.writeHead(status, outHeaders)
        } catch {
          finished = true
          try {
            up.stream.destroy()
          } catch {
            /* ignore */
          }
          try {
            clientRes.destroy()
          } catch {
            /* ignore */
          }
          return
        }
        up.stream.on('error', (err: Error) => {
          fail(`Upstream stream error: ${err.message}`)
        })
        up.stream.on('aborted', () => {
          if (finished) return
          finished = true
          try {
            clientRes.end()
          } catch {
            /* ignore */
          }
        })
        up.stream.on('end', () => {
          if (finished) return
          finished = true
          try {
            clientRes.end()
          } catch {
            /* ignore */
          }
        })
        up.stream.pipe(clientRes)
        clientRes.on('finish', () => {
          finished = true
        })
      })
      .catch((err: unknown) => {
        if (process.env.MOVEXA_PROXY_DEBUG) {
          console.log(`[proxy] upstream failed ${targetUrl.slice(0, 80)}: ${err instanceof Error ? err.message : String(err)}`)
        }
        fail(`Upstream request failed: ${err instanceof Error ? err.message : String(err)}`)
      })
  }
}
