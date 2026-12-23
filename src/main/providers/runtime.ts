import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import { netRequestBytes } from '../http'

export interface ProviderLogEntry {
  providerId: string
  level: string
  message: string
  at: number
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
  sourceId: string
  method: string
}

interface PendingLoad {
  resolve: () => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

const MAX_LOGS = 300

export class ProviderRuntime {
  private worker: Worker | null = null
  private seq = 0
  private calls = new Map<number, PendingCall>()
  private loads = new Map<number, PendingLoad>()
  private loaded = new Map<string, string>()
  private queues = new Map<string, Promise<unknown>>()
  private logs: ProviderLogEntry[] = []
  private onLog?: (entry: ProviderLogEntry) => void

  constructor(opts: { onLog?: (entry: ProviderLogEntry) => void } = {}) {
    this.onLog = opts.onLog
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker
    const workerPath = join(__dirname, 'providerWorker.js')
    const worker = new Worker(workerPath, {
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32 }
    })
    worker.on('message', (msg: Record<string, unknown>) => this.handleMessage(msg))
    worker.on('error', (err: Error) => {
      const message = err instanceof Error ? err.message : String(err)
      this.pushLog('runtime', 'error', `Worker error: ${message}`)
      this.failAll(new Error(`Provider runtime error: ${message}`))
      if (this.worker === worker) this.worker = null
      this.loaded.clear()
    })
    worker.on('exit', (code) => {
      if (this.worker === worker) {
        this.worker = null
        this.failAll(new Error(`Provider runtime stopped (code ${code})`))
        this.loaded.clear()
      }
    })
    this.worker = worker
    return worker
  }

  private pushLog(providerId: string, level: string, message: string): void {
    const entry: ProviderLogEntry = { providerId, level, message, at: Date.now() }
    this.logs.push(entry)
    if (this.logs.length > MAX_LOGS) this.logs.splice(0, this.logs.length - MAX_LOGS)
    try {
      this.onLog?.(entry)
    } catch {
      /* ignore listener errors */
    }
  }

  private failAll(error: Error): void {
    for (const [, pending] of this.calls) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.calls.clear()
    for (const [, pending] of this.loads) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.loads.clear()
    this.queues.clear()
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = msg.type
    if (type === 'fetch') {
      void this.handleFetch(msg as never)
      return
    }
    if (type === 'log') {
      this.pushLog(String(msg.sourceId || ''), String(msg.level || 'log'), String(msg.message || ''))
      return
    }
    if (type === 'loadResult') {
      const callId = Number(msg.callId)
      const pending = this.loads.get(callId)
      if (!pending) return
      this.loads.delete(callId)
      clearTimeout(pending.timer)
      if (msg.ok) pending.resolve()
      else pending.reject(new Error(String(msg.error || 'Provider failed to load')))
      return
    }
    if (type === 'callResult') {
      const callId = Number(msg.callId)
      const pending = this.calls.get(callId)
      if (!pending) return
      this.calls.delete(callId)
      clearTimeout(pending.timer)
      if (!msg.ok) {
        pending.reject(new Error(String(msg.error || `${pending.method} failed`)))
        return
      }
      const raw = typeof msg.resultJson === 'string' ? msg.resultJson : 'null'
      try {
        const parsed = JSON.parse(raw)
        pending.resolve(parsed)
      } catch {
        pending.resolve(raw)
      }
    }
  }

  private async handleFetch(msg: {
    reqId: number
    sourceId: string
    payload: {
      __src?: string
      id?: string
      url?: string
      method?: string
      headers?: Record<string, string>
      body?: string | null
      timeoutMs?: number
      followRedirects?: boolean
    } | null
  }): Promise<void> {
    const { reqId, sourceId, payload } = msg
    const worker = this.worker
    const startedAt = Date.now()
    try {
      if (!payload || typeof payload !== 'object' || typeof payload.url !== 'string') {
        throw new Error('Invalid fetch payload')
      }
      const requested = Number(payload.timeoutMs) || 0
      const timeoutMs = Math.max(2000, Math.min(requested > 0 ? requested : 25000, 60000))
      const headers: Record<string, string> = {}
      if (payload.headers && typeof payload.headers === 'object') {
        for (const [k, v] of Object.entries(payload.headers)) {
          if (v != null) headers[k] = String(v)
        }
      }
      const res = await netRequestBytes(payload.url, {
        method: payload.method || 'GET',
        headers,
        body: payload.body == null ? null : String(payload.body),
        timeoutMs,
        maxBytes: 12 * 1024 * 1024,
        followRedirects: payload.followRedirects !== false
      })
      const body = new TextDecoder('utf-8').decode(res.bytes)
      const elapsed = Date.now() - startedAt
      if (elapsed > 8000) {
        this.pushLog(sourceId, 'warn', `slow fetch ${res.status} ${elapsed}ms ${payload.url}`)
      }
      worker?.postMessage({
        type: 'fetchResult',
        reqId,
        ok: true,
        response: {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
          url: res.url,
          body
        }
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const target = payload && typeof payload === 'object' ? String(payload.url || '').slice(0, 160) : ''
      this.pushLog(
        sourceId,
        'warn',
        `fetch failed after ${Date.now() - startedAt}ms: ${message}${target ? ` [${target}]` : ''}`
      )
      worker?.postMessage({ type: 'fetchResult', reqId, ok: false, error: message })
    }
  }

  private enqueue<T>(sourceId: string, task: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(sourceId) ?? Promise.resolve()
    const next = prev.catch(() => undefined).then(task)
    this.queues.set(sourceId, next as Promise<unknown>)
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.queues.get(sourceId) === (next as Promise<unknown>)) this.queues.delete(sourceId)
      })
    return next
  }

  async load(sourceId: string, code: string, hash = ''): Promise<void> {
    return this.enqueue(sourceId, () => this.sendLoad(sourceId, code, hash))
  }

  private sendLoad(sourceId: string, code: string, hash: string): Promise<void> {
    if (hash && this.loaded.get(sourceId) === hash) return Promise.resolve()
    const worker = this.ensureWorker()
    const callId = ++this.seq
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.loads.delete(callId)
        reject(new Error(`Provider load timed out (${sourceId})`))
      }, 30000)
      this.loads.set(callId, { resolve, reject, timer })
      worker.postMessage({ type: 'load', callId, sourceId, code })
      // Mark as loaded once the load succeeds; hash lets us skip reloads.
      const pending = this.loads.get(callId)
      if (pending) {
        const origResolve = pending.resolve
        pending.resolve = () => {
          this.loaded.set(sourceId, hash)
          origResolve()
        }
      }
    })
  }

  unload(sourceId: string): void {
    this.loaded.delete(sourceId)
    try {
      this.worker?.postMessage({ type: 'unload', sourceId })
    } catch {
      /* ignore */
    }
  }

  call(
    sourceId: string,
    method: string,
    args: unknown[] = [],
    timeoutMs = 30000
  ): Promise<unknown> {
    return this.enqueue(sourceId, () => this.sendCall(sourceId, method, args, timeoutMs))
  }

  private sendCall(
    sourceId: string,
    method: string,
    args: unknown[],
    timeoutMs: number
  ): Promise<unknown> {
    const worker = this.ensureWorker()
    const callId = ++this.seq
    const guardMs = Math.max(timeoutMs, 1000) + 6000
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.calls.delete(callId)
        reject(new Error(`${method} timed out after ${Math.round(timeoutMs / 1000)}s`))
      }, guardMs)
      this.calls.set(callId, { resolve, reject, timer, sourceId, method })
      worker.postMessage({ type: 'call', callId, sourceId, method, args, timeoutMs })
    })
  }

  getLogs(providerId?: string): ProviderLogEntry[] {
    if (!providerId) return [...this.logs]
    return this.logs.filter((l) => l.providerId === providerId)
  }

  dispose(): void {
    this.failAll(new Error('Provider runtime disposed'))
    try {
      void this.worker?.terminate()
    } catch {
      /* ignore */
    }
    this.worker = null
    this.loaded.clear()
  }
}
