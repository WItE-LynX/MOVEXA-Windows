/// <reference types="node" />
/**
 * Provider worker: one worker thread hosts every installed provider inside its
 * own VM context. The worker never touches the network directly — provider
 * `fetch` calls are relayed to the main process (Chromium net stack) and back.
 */
import { parentPort } from 'node:worker_threads'
import vm from 'node:vm'
import { createDecipheriv, createHash } from 'node:crypto'
import { CONSOLE_SHIM, SANDBOX_BOOTSTRAP, wrapProviderSource } from './bootstrapCode'

if (!parentPort) throw new Error('providerWorker must run inside a worker thread')
const port = parentPort

interface LoadedProvider {
  ctx: vm.Context
  loadedAt: number
}

const providers = new Map<string, LoadedProvider>()
let reqSeq = 0
const pendingReqs = new Map<number, { sourceId: string; fetchId: string }>()

function errorMessage(err: unknown): string {
  if (!err) return 'unknown error'
  if (typeof err === 'string') return err
  if (err instanceof Error) return err.message || String(err)
  if (typeof err === 'object' && err && 'message' in err) return String((err as { message: unknown }).message)
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function aesCtrDecrypt(keyHex: string, counterHex: string, dataB64: string): string {
  const key = Buffer.from(String(keyHex).trim(), 'hex')
  const iv = Buffer.from(String(counterHex).trim(), 'hex')
  const data = Buffer.from(String(dataB64), 'base64')
  const algo =
    key.length === 32
      ? 'aes-256-ctr'
      : key.length === 16
        ? 'aes-128-ctr'
        : key.length === 24
          ? 'aes-192-ctr'
          : ''
  if (!algo) throw new Error(`Unsupported AES key length: ${key.length}`)
  const decipher = createDecipheriv(algo, key, iv)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

function handleLoad(msg: { callId: number; sourceId: string; code: string }): void {
  try {
    const sourceId = msg.sourceId
    providers.delete(sourceId)

    const sandbox: Record<string, unknown> = {
      __hostFetch: (_sid: string, fetchId: string, payloadJson: string) => {
        let payload: unknown = null
        try {
          payload = JSON.parse(payloadJson)
        } catch {
          payload = null
        }
        const reqId = ++reqSeq
        pendingReqs.set(reqId, { sourceId, fetchId: String(fetchId) })
        port.postMessage({ type: 'fetch', reqId, sourceId, payload })
      },
      __hostLog: (_sid: string, level: string, message: string) => {
        port.postMessage({
          type: 'log',
          sourceId,
          level: String(level || 'log'),
          message: String(message ?? '').slice(0, 4000)
        })
      },
      __hostSha256: (message: string) =>
        createHash('sha256').update(String(message), 'utf8').digest('hex'),
      __hostAesCtrDecrypt: (keyHex: string, counterHex: string, dataB64: string) =>
        aesCtrDecrypt(keyHex, counterHex, dataB64),
      URL,
      URLSearchParams,
      TextEncoder,
      TextDecoder,
      atob: (input: string) => Buffer.from(String(input), 'base64').toString('binary'),
      btoa: (input: string) => Buffer.from(String(input), 'binary').toString('base64'),
      setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
        setTimeout(fn, ms, ...args),
      clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
      setInterval: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
        const t = setInterval(fn, ms, ...args)
        // Do not keep the worker alive purely because a provider leaked an interval.
        t.unref?.()
        return t
      },
      clearInterval: (id: ReturnType<typeof setInterval>) => clearInterval(id)
    }

    const ctx = vm.createContext(sandbox, {
      name: `provider:${sourceId}`,
      codeGeneration: { strings: false, wasm: false }
    })

    vm.runInContext(CONSOLE_SHIM, ctx, { filename: 'console-shim.js' })
    vm.runInContext(SANDBOX_BOOTSTRAP, ctx, { filename: 'movexa-bootstrap.js' })
    const wrapper = wrapProviderSource(sourceId, msg.code)
    vm.runInContext(wrapper, ctx, { timeout: 20000, filename: `${sourceId}.js` })

    providers.set(sourceId, { ctx, loadedAt: Date.now() })
    port.postMessage({ type: 'loadResult', callId: msg.callId, ok: true })
  } catch (err) {
    port.postMessage({ type: 'loadResult', callId: msg.callId, ok: false, error: errorMessage(err) })
  }
}

async function handleCall(msg: {
  callId: number
  sourceId: string
  method: string
  args: unknown[]
  timeoutMs: number
}): Promise<void> {
  const { callId, sourceId, method, timeoutMs } = msg
  const loaded = providers.get(sourceId)
  if (!loaded) {
    port.postMessage({
      type: 'callResult',
      callId,
      ok: false,
      error: `Provider not loaded: ${sourceId}`
    })
    return
  }
  try {
    const argsJson = JSON.stringify(msg.args ?? [])
    const ms = Math.max(1000, Math.round(timeoutMs || 30000))
    const expr =
      `__callProviderT(${JSON.stringify(sourceId)}, ${JSON.stringify(method)}, ` +
      `${JSON.stringify(argsJson)}, ${ms})`
    const rawPromise = vm.runInContext(expr, loaded.ctx, { timeout: 15000 })
    const value = await Promise.resolve(rawPromise)
    const resultJson = typeof value === 'string' ? value : JSON.stringify(value ?? null)
    port.postMessage({ type: 'callResult', callId, ok: true, resultJson })
  } catch (err) {
    port.postMessage({ type: 'callResult', callId, ok: false, error: errorMessage(err) })
  }
}

function handleFetchResult(msg: {
  reqId: number
  ok: boolean
  response?: unknown
  error?: string
}): void {
  const pending = pendingReqs.get(msg.reqId)
  if (!pending) return
  pendingReqs.delete(msg.reqId)
  const loaded = providers.get(pending.sourceId)
  if (!loaded) return
  try {
    if (msg.ok) {
      const responseJson = JSON.stringify(msg.response ?? {})
      const expr = `__resolveFetch(${JSON.stringify(pending.fetchId)}, ${JSON.stringify(responseJson)})`
      vm.runInContext(expr, loaded.ctx, { timeout: 5000 })
    } else {
      const expr = `__rejectFetch(${JSON.stringify(pending.fetchId)}, ${JSON.stringify(String(msg.error || 'Request failed'))})`
      vm.runInContext(expr, loaded.ctx, { timeout: 5000 })
    }
  } catch (err) {
    port.postMessage({
      type: 'log',
      sourceId: pending.sourceId,
      level: 'error',
      message: `Failed to deliver fetch result: ${errorMessage(err)}`
    })
  }
}

function handleUnload(sourceId: string): void {
  providers.delete(sourceId)
  for (const [reqId, pending] of pendingReqs) {
    if (pending.sourceId === sourceId) pendingReqs.delete(reqId)
  }
}

port.on('message', (msg: Record<string, unknown>) => {
  const type = msg?.type
  if (type === 'load') {
    handleLoad(msg as never)
  } else if (type === 'call') {
    void handleCall(msg as never)
  } else if (type === 'fetchResult') {
    handleFetchResult(msg as never)
  } else if (type === 'unload') {
    handleUnload(String(msg.sourceId || ''))
  } else if (type === 'ping') {
    port.postMessage({ type: 'pong', id: msg.id })
  }
})
