import http, {
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage
} from 'node:http'
import https from 'node:https'
import * as zlib from 'node:zlib'
import type { Readable, Transform } from 'node:stream'

export interface NetFetchOptions {
  method?: string
  headers?: Record<string, string>
  body?: string | null
  timeoutMs?: number
  maxBytes?: number
  followRedirects?: boolean
  signal?: AbortSignal
}

export interface NetResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  url: string
  body: string
}

export interface NetBytesResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  url: string
  bytes: Buffer
}

export interface UpstreamOptions {
  method?: string
  headers?: Record<string, string>
  body?: string | Buffer | null
  timeoutMs?: number
  followRedirects?: boolean
  signal?: AbortSignal
}

export interface UpstreamResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  url: string
  stream: IncomingMessage
  destroy: () => void
}

/**
 * Node-native HTTP client for every network request MOVEXA makes.
 *
 * Chromium's network stack (Electron `net.request` / `fetch`) rejects raw
 * `Referer` headers on recent versions (net::ERR_BLOCKED_BY_CLIENT), and the
 * providers rely on Referer/Origin headers for every AJAX and stream call.
 * Node's http/https modules give us full header control, a tiny cookie jar,
 * manual redirect handling and real streaming for the playback proxy.
 */
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const MAX_REDIRECTS = 10
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 48, maxFreeSockets: 12 })
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 48, maxFreeSockets: 12 })

// --- tiny in-memory cookie jar -------------------------------------------------

const cookieJar = new Map<string, Map<string, string>>()

function jarDomains(hostname: string): string[] {
  const host = hostname.toLowerCase()
  if (/^[0-9.]+$/.test(host) || host.includes(':') || !host.includes('.')) return [host]
  const parts = host.split('.')
  const out: string[] = []
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join('.'))
  return out
}

function jarSet(url: URL, setCookie: string[] | undefined): void {
  if (!setCookie || setCookie.length === 0) return
  const host = url.hostname.toLowerCase()
  for (const raw of setCookie) {
    const parts = String(raw).split(';')
    const pair = parts[0] || ''
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    if (!name) continue
    let domain = host
    let expired = false
    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i].trim()
      const ai = attr.indexOf('=')
      const key = (ai === -1 ? attr : attr.slice(0, ai)).trim().toLowerCase()
      const val = ai === -1 ? '' : attr.slice(ai + 1).trim()
      if (key === 'domain' && val) {
        const cand = val.replace(/^\./, '').toLowerCase()
        if (host === cand || host.endsWith('.' + cand)) domain = cand
      } else if (key === 'max-age') {
        const n = Number(val)
        if (Number.isFinite(n) && n <= 0) expired = true
      } else if (key === 'expires') {
        const t = Date.parse(val)
        if (Number.isFinite(t) && t <= Date.now()) expired = true
      }
    }
    const existing = cookieJar.get(domain)
    if (expired) {
      existing?.delete(name)
      continue
    }
    let bucket = existing
    if (!bucket) {
      bucket = new Map()
      cookieJar.set(domain, bucket)
    }
    if (bucket.size > 60 && !bucket.has(name)) continue
    bucket.set(name, value)
  }
  while (cookieJar.size > 300) {
    const first = cookieJar.keys().next().value as string | undefined
    if (!first) break
    cookieJar.delete(first)
  }
}

function jarGet(url: URL): string | undefined {
  const host = url.hostname.toLowerCase()
  const parts: string[] = []
  const seen = new Set<string>()
  for (const domain of jarDomains(host)) {
    const bucket = cookieJar.get(domain)
    if (!bucket) continue
    for (const [name, value] of bucket) {
      if (seen.has(name)) continue
      seen.add(name)
      parts.push(`${name}=${value}`)
    }
  }
  return parts.length ? parts.join('; ') : undefined
}

// --- header helpers -------------------------------------------------------------

function lowerHeaders(input?: Record<string, string> | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!input) return out
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue
    out[String(key).toLowerCase()] = String(value)
  }
  return out
}

function prepareHeaders(
  url: URL,
  headers: Record<string, string>,
  bodyLength: number
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (
      key === 'host' ||
      key === 'content-length' ||
      key === 'connection' ||
      key === 'transfer-encoding'
    ) {
      continue
    }
    out[key] = value
  }
  if (!out['user-agent']) out['user-agent'] = DEFAULT_USER_AGENT
  if (!out['accept']) out['accept'] = '*/*'
  if (!out['accept-language']) out['accept-language'] = 'en-US,en;q=0.9'
  if (!out['cookie']) {
    const jar = jarGet(url)
    if (jar) out['cookie'] = jar
  }
  if (bodyLength >= 0) out['content-length'] = String(bodyLength)
  return out
}

function collectHeaders(raw: IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw || {})) {
    if (value === undefined || value === null) continue
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value)
  }
  return out
}

function abortReason(signal?: AbortSignal): Error | null {
  if (!signal || !signal.aborted) return null
  const reason = (signal as AbortSignal & { reason?: unknown }).reason
  if (reason instanceof Error) return reason
  const err = new Error(typeof reason === 'string' && reason ? reason : 'Request aborted')
  err.name = 'AbortError'
  return err
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

function toBodyBuffer(body: string | Buffer | null | undefined): Buffer | null {
  if (body === undefined || body === null) return null
  return Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8')
}

// --- single request -------------------------------------------------------------

interface SendResult {
  req: ClientRequest
  res: IncomingMessage
}

function sendOnce(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: Buffer | null,
  signal?: AbortSignal
): Promise<SendResult> {
  return new Promise((resolve, reject) => {
    const pre = abortReason(signal)
    if (pre) {
      reject(pre)
      return
    }
    const isHttps = url.protocol === 'https:'
    const prepared = prepareHeaders(url, headers, body ? body.length : -1)
    let req: ClientRequest
    try {
      req = (isHttps ? https : http).request(
        url,
        {
          method,
          headers: prepared,
          agent: isHttps ? httpsAgent : httpAgent,
          ...(signal ? { signal } : {})
        },
        (res) => {
          resolve({ req, res })
        }
      )
    } catch (err) {
      reject(toError(err))
      return
    }
    req.on('error', (err) => reject(toError(err)))
    req.end(body ?? undefined)
  })
}

// --- public streaming API -------------------------------------------------------

/**
 * Opens an upstream HTTP(S) request, following redirects manually.
 * Resolves with the final response headers + raw (not decompressed) stream.
 * `timeoutMs` only covers connect + redirects + response headers.
 */
export async function openUpstream(
  rawUrl: string,
  opts: UpstreamOptions = {}
): Promise<UpstreamResponse> {
  let current: URL
  try {
    current = new URL(rawUrl)
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`)
  }
  if (current.protocol !== 'http:' && current.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme: ${current.protocol}`)
  }
  let method = (opts.method || 'GET').toUpperCase()
  let headers = lowerHeaders(opts.headers)
  let body = toBodyBuffer(opts.body)
  const follow = opts.followRedirects !== false
  const signal = opts.signal
  let redirects = 0

  for (;;) {
    const { res } = await sendOnce(current, method, headers, body, signal)
    jarSet(current, res.headers['set-cookie'])
    const status = res.statusCode || 0
    const location = res.headers.location
    if (follow && REDIRECT_STATUS.has(status) && typeof location === 'string' && location) {
      let next: URL
      try {
        next = new URL(location, current)
      } catch {
        res.destroy()
        throw new Error(`Invalid redirect from ${current.host}`)
      }
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        res.destroy()
        throw new Error(`Unsupported redirect scheme: ${next.protocol}`)
      }
      redirects++
      if (redirects > MAX_REDIRECTS) {
        res.destroy()
        throw new Error('Too many redirects')
      }
      res.resume()
      if (
        status === 303 ||
        ((status === 301 || status === 302) && method !== 'GET' && method !== 'HEAD')
      ) {
        method = 'GET'
        body = null
        delete headers['content-type']
        delete headers['content-length']
      }
      delete headers['host']
      delete headers['cookie']
      current = next
      continue
    }
    return {
      status,
      statusText: res.statusMessage || '',
      headers: collectHeaders(res.headers),
      url: current.toString(),
      stream: res,
      destroy: () => {
        try {
          res.destroy()
        } catch {
          /* ignore */
        }
      }
    }
  }
}

// --- buffered API ---------------------------------------------------------------

function decoderFor(stream: IncomingMessage): Readable {
  const encoding = String(stream.headers['content-encoding'] || '')
    .trim()
    .toLowerCase()
  if (!encoding || encoding === 'identity') return stream
  let decoder: Transform | null = null
  if (encoding === 'gzip' || encoding === 'x-gzip' || encoding === 'deflate') {
    decoder = zlib.createUnzip()
  } else if (encoding === 'br') {
    decoder = zlib.createBrotliDecompress()
  } else if (encoding === 'zstd') {
    const zstd = (zlib as unknown as { createZstdDecompress?: () => Transform })
      .createZstdDecompress
    if (zstd) decoder = zstd()
  }
  if (!decoder) return stream
  const dec = decoder
  stream.on('error', (err) => dec.destroy(err))
  stream.pipe(dec)
  return dec
}

function readAll(stream: Readable, maxBytes: number, source: Readable): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    let done = false
    const cleanup = (): void => {
      stream.removeListener('data', onData)
      stream.removeListener('end', onEnd)
      stream.removeListener('error', onError)
      stream.removeListener('aborted', onAborted)
      if (source !== stream) source.removeListener('error', onError)
    }
    const fail = (err: Error): void => {
      if (done) return
      done = true
      cleanup()
      try {
        stream.destroy()
      } catch {
        /* ignore */
      }
      if (source !== stream) {
        try {
          source.destroy()
        } catch {
          /* ignore */
        }
      }
      reject(err)
    }
    const onData = (chunk: Buffer | string): void => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buf.length
      if (total > maxBytes) {
        fail(new Error(`Response is too large (> ${maxBytes} bytes)`))
        return
      }
      chunks.push(buf)
    }
    const onEnd = (): void => {
      if (done) return
      done = true
      cleanup()
      resolve(Buffer.concat(chunks, total))
    }
    const onError = (err: Error): void => fail(toError(err))
    const onAborted = (): void => fail(new Error('Request aborted'))
    stream.on('data', onData)
    stream.on('end', onEnd)
    stream.on('error', onError)
    stream.on('aborted', onAborted)
    if (source !== stream) source.on('error', onError)
  })
}

export async function netRequestBytes(
  url: string,
  opts: NetFetchOptions = {}
): Promise<NetBytesResponse> {
  const timeoutMs = Math.max(1000, Math.min(opts.timeoutMs ?? 30000, 120000))
  const maxBytes = opts.maxBytes ?? 12 * 1024 * 1024
  let host = ''
  try {
    host = new URL(url).host
  } catch {
    /* invalid URL handled inside openUpstream */
  }
  const timeoutError = (): Error =>
    new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s${host ? ` (${host})` : ''}`)

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(timeoutError())
  }, timeoutMs)

  const external = opts.signal
  const onExternalAbort = (): void => controller.abort()
  if (external) {
    if (external.aborted) controller.abort()
    else external.addEventListener('abort', onExternalAbort, { once: true })
  }

  let upstream: UpstreamResponse | null = null
  let finished = false
  try {
    const baseHeaders = { ...(opts.headers || {}) }
    const hasEncoding = Object.keys(baseHeaders).some((k) => k.toLowerCase() === 'accept-encoding')
    if (!hasEncoding) baseHeaders['Accept-Encoding'] = 'gzip, deflate, br'

    upstream = await openUpstream(url, {
      method: opts.method,
      headers: baseHeaders,
      body: opts.body == null ? null : String(opts.body),
      followRedirects: opts.followRedirects,
      signal: controller.signal
    })
    const source = upstream.stream
    const reader = decoderFor(source)
    const bytes = await readAll(reader, maxBytes, source)
    finished = true
    return {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: upstream.headers,
      url: upstream.url,
      bytes
    }
  } catch (err) {
    if (timedOut) throw timeoutError()
    throw toError(err)
  } finally {
    clearTimeout(timer)
    if (external) external.removeEventListener('abort', onExternalAbort)
    if (upstream && !finished) {
      try {
        upstream.stream.destroy()
      } catch {
        /* ignore */
      }
    }
  }
}

export async function netFetch(url: string, opts: NetFetchOptions = {}): Promise<NetResponse> {
  const res = await netRequestBytes(url, opts)
  return {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
    url: res.url,
    body: new TextDecoder('utf-8').decode(res.bytes)
  }
}

export async function netFetchText(url: string, opts: NetFetchOptions = {}): Promise<string> {
  const res = await netFetch(url, opts)
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`HTTP ${res.status} for ${new URL(url).host}`)
  }
  return res.body
}

export async function netFetchJson<T = unknown>(url: string, opts: NetFetchOptions = {}): Promise<T> {
  const text = await netFetchText(url, {
    ...opts,
    headers: { Accept: 'application/json', ...(opts.headers || {}) }
  })
  try {
    return JSON.parse(text) as T
  } catch (err) {
    throw new Error(`Invalid JSON from ${new URL(url).host}: ${(err as Error).message}`)
  }
}
