import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir } from './paths'
import type { ProviderManager } from './providers/manager'
import type { AppStore } from './store'
import { openUpstream } from './http'

function msg(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

interface ProbeResult {
  ok: boolean
  status?: number
  contentType?: string
  error?: string
}

async function probeStream(
  url: string,
  headers: Record<string, string>,
  referer?: string
): Promise<ProbeResult> {
  const merged: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers || {})) {
    if (value == null) continue
    if (referer && key.toLowerCase() === 'referer') continue
    merged[key] = String(value)
  }
  if (referer) merged['Referer'] = referer
  merged['Accept-Encoding'] = 'identity'
  try {
    const up = await openUpstream(url, { headers: merged, timeoutMs: 25000 })
    const result: ProbeResult = {
      ok: up.status >= 200 && up.status < 400,
      status: up.status,
      contentType: up.headers['content-type'] || ''
    }
    try {
      up.stream.resume()
      up.stream.destroy()
    } catch {
      /* ignore */
    }
    return result
  } catch (err) {
    return { ok: false, error: msg(err) }
  }
}

export async function runSmoke(store: AppStore, manager: ProviderManager): Promise<number> {
  void store
  const report: Record<string, unknown> = {
    startedAt: new Date().toISOString(),
    repo: null,
    providers: [],
    failures: 0
  }
  let failures = 0
  const log = (...args: unknown[]): void => console.log('[smoke]', ...args)

  try {
    const repo = await manager.repo(true)
    ;(report as any).repo = {
      repoUrl: repo.repoUrl,
      ok: !repo.error,
      error: repo.error,
      sources: repo.manifest?.sources.map((s) => s.id) ?? []
    }
    if (repo.error || !repo.manifest) {
      failures++
      log('repo fetch failed:', repo.error)
    } else {
      log(`repo ok: ${repo.manifest.sources.length} providers`)
      const only = (process.env.MOVEXA_SMOKE_ONLY || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const query = process.env.MOVEXA_SMOKE_QUERY || 'one'
      for (const entry of repo.manifest.sources) {
        if (only.length && !only.includes(entry.id)) continue
        const pr: Record<string, unknown> = { id: entry.id, name: entry.name, steps: {} }
        const steps = pr.steps as Record<string, unknown>
        ;(report.providers as unknown[]).push(pr)
        try {
          const installed = await manager.install(entry.id)
          const meta = installed.find((p) => p.id === entry.id)
          steps.install = `ok (as "${meta?.name}", v${meta?.version}, ${meta?.type})`
          log(`${entry.id}: installed`)
        } catch (err) {
          steps.install = `FAIL: ${msg(err)}`
          failures++
          log(`${entry.id}: install FAILED: ${msg(err)}`)
          continue
        }

        let searchItems: { title: string; url: string; type?: string }[] = []
        try {
          const items = await manager.search(entry.id, query)
          searchItems = items
          steps.search = `ok (${items.length} results for "${query}")`
          if (items.length === 0) {
            const more = await manager.search(entry.id, 'a')
            steps.searchA = `ok (${more.length} results for "a")`
            if (more.length > 0) searchItems = more
          }
          if (searchItems.length === 0) {
            steps.search = 'FAIL: zero results for "one" and "a"'
            failures++
          }
        } catch (err) {
          steps.search = `FAIL: ${msg(err)}`
          failures++
        }

        let homeSeed: { title: string; url: string } | null = null
        try {
          const home = await manager.home(entry.id)
          const total = home.rows.reduce((n, r) => n + r.items.length, 0)
          if (home.error) {
            steps.home = `FAIL: ${home.error}`
            failures++
          } else if (home.rows.length === 0) {
            steps.home = 'FAIL: empty home feed'
            failures++
          } else {
            steps.home = `ok (${home.rows.length} rows, ${total} items: ${home.rows.map((r) => `${r.title}[${r.items.length}]`).join(', ')})`
            homeSeed = home.rows[0]?.items[0] ?? null
          }
        } catch (err) {
          steps.home = `FAIL: ${msg(err)}`
          failures++
        }

        const seed = searchItems[0] ?? homeSeed
        if (!seed) {
          steps.detail = 'FAIL: no seed item to open'
          failures++
          continue
        }
        try {
          const detail = await manager.detail(entry.id, seed.url)
          steps.detail = `ok ("${detail.title}", ${detail.episodes.length} episodes${detail.year ? `, ${detail.year}` : ''})`
          if (detail.episodes.length === 0) {
            steps.detail = `FAIL: no episodes for "${detail.title}"`
            failures++
            continue
          }
          const ep = detail.episodes[0]
          try {
            const links = await manager.links(entry.id, ep.data, false)
            const first = links.sources[0]
            steps.links = `ok (${links.sources.length} sources, ${links.subtitles.length} subtitles; first: ${first ? `${first.name}${first.quality ? ` ${first.quality}` : ''} ${first.isM3u8 ? 'HLS' : 'direct'}` : 'none'})`
            if (links.sources.length === 0) {
              steps.links = 'FAIL: zero playable sources'
              failures++
            } else if (first) {
              const probes: Record<string, unknown>[] = []
              for (const source of links.sources.slice(0, 6)) {
                const probe = await probeStream(source.url, source.headers || {}, source.referer)
                probes.push({
                  name: source.name,
                  quality: source.quality,
                  kind: source.isM3u8 ? 'hls' : 'direct',
                  url: source.url,
                  headers: source.headers,
                  referer: source.referer,
                  ...(probe.ok
                    ? { ok: true, status: probe.status, contentType: probe.contentType }
                    : { ok: false, status: probe.status, error: probe.error })
                })
              }
              ;(pr as Record<string, unknown>).streamProbes = probes
              const good = probes.find((p) => p.ok)
              if (good) {
                steps.streamProbe = `ok (HTTP ${String(good.status)}, ${String(good.contentType || 'unknown type')})`
              } else {
                const firstProbe = probes.find((p) => p.url === first.url) ?? probes[0]
                steps.streamProbe = `WARN: ${String(firstProbe?.error || (firstProbe?.status ? `HTTP ${firstProbe.status}` : 'no probe'))}`
              }
            }
          } catch (err) {
            steps.links = `FAIL: ${msg(err)}`
            failures++
          }
        } catch (err) {
          steps.detail = `FAIL: ${msg(err)}`
          failures++
        }
        const providerLogs = manager.runtime.getLogs(entry.id)
        if (providerLogs.length) {
          ;(pr as Record<string, unknown>).logs = providerLogs.map(
            (l) => `[${l.level}] ${l.message}`
          )
        }
      }
    }
  } catch (err) {
    failures++
    ;(report as any).fatal = msg(err)
    log('fatal:', msg(err))
  }

  ;(report as any).failures = failures
  ;(report as any).finishedAt = new Date().toISOString()
  try {
    writeFileSync(join(dataDir(), 'smoke-report.json'), JSON.stringify(report, null, 2), 'utf8')
  } catch {
    /* ignore */
  }
  console.log('SMOKE_REPORT_JSON_START')
  console.log(JSON.stringify(report, null, 2))
  console.log('SMOKE_REPORT_JSON_END')
  return failures === 0 ? 0 : 1
}
