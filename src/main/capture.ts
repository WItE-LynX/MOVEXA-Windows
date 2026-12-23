import type { BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCENTS, type MediaItem } from '../shared/types'
import { mediaKey } from '../shared/util'
import type { ProviderManager } from './providers/manager'
import type { PlaybackProxy } from './playbackProxy'
import type { AppStore } from './store'

interface CaptureContext {
  store: AppStore
  manager: ProviderManager
  proxy: PlaybackProxy
  window: BrowserWindow
  outDir: string
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function log(...args: unknown[]): void {
  try {
    console.log('[capture]', ...args)
  } catch {
    /* stdout pipe may be closed when the harness is launched detached */
  }
}

async function waitForLoad(win: BrowserWindow): Promise<void> {
  if (!win.webContents.isLoading()) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 15000)
    win.webContents.once('did-finish-load', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function settle(win: BrowserWindow, ms: number): Promise<void> {
  await sleep(ms)
  try {
    await win.webContents.executeJavaScript(
      `(async () => {
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          const imgs = Array.from(document.images || []);
          const pending = imgs.filter((i) => !i.complete);
          if (pending.length === 0) break;
          await new Promise((r) => setTimeout(r, 200));
        }
        if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (_) {} }
      })()`,
      true
    )
  } catch {
    /* ignore */
  }
  await sleep(350)
}

async function route(win: BrowserWindow, hash: string): Promise<void> {
  try {
    await win.webContents.executeJavaScript(
      `(() => { const el = document.querySelector('.content'); if (el) el.scrollTo({ top: 0, behavior: 'instant' }); location.hash = ${JSON.stringify(hash)}; return true; })()`,
      true
    )
  } catch {
    /* ignore */
  }
}

async function shot(win: BrowserWindow, outDir: string, name: string): Promise<void> {
  try {
    const image = await win.webContents.capturePage()
    const file = join(outDir, `${name}.png`)
    writeFileSync(file, image.toPNG())
    log(`saved ${name}.png (${image.getSize().width}x${image.getSize().height})`)
  } catch (err) {
    log(`capture ${name} failed:`, err instanceof Error ? err.message : String(err))
  }
}

export async function runCapture(ctx: CaptureContext): Promise<void> {
  const { store, manager, window: win, outDir } = ctx
  const args = process.argv.slice(1)
  const noNetwork = args.includes('--capture-offline')
  const wantPlayer = args.includes('--capture-player') || args.includes('--capture-player-only')
  const accentArg = args.find((a) => a.startsWith('--capture-accent='))
  const accent = accentArg ? accentArg.slice('--capture-accent='.length) : ''
  mkdirSync(outDir, { recursive: true })
  log('outDir:', outDir)

  // Surface renderer diagnostics in the capture log.
  try {
    win.webContents.on('console-message', (...args: unknown[]) => {
      const second = args[1]
      if (second && typeof second === 'object') {
        const d = second as { level?: string | number; message?: string; lineNumber?: number; sourceId?: string }
        log(`[renderer:${String(d.level ?? '')}] ${String(d.message ?? '').slice(0, 400)}`)
      } else {
        log(`[renderer:${String(second ?? '')}] ${String(args[2] ?? '').slice(0, 400)}`)
      }
    })
    win.webContents.on('render-process-gone', (_e, details) => {
      log('renderer gone:', JSON.stringify(details))
    })
    win.webContents.on('unresponsive', () => log('renderer unresponsive'))
    win.webContents.on('did-fail-load', (_e, code, desc, url) => {
      log('did-fail-load:', code, desc, url)
    })
  } catch {
    /* ignore */
  }

  try {
    await waitForLoad(win)
    if (!win.isVisible()) win.show()
  } catch {
    /* ignore */
  }

  const settings = store.getSettings()
  const accentMatch = ACCENTS.find((a) => a.id === accent)
  if (accentMatch) {
    store.updateSettings({ accent: accentMatch.id })
  }
  const profile = store.listProfiles()[0]
  const profileId = profile?.id || settings.activeProfileId

  try {
    const metaStatus = await win.webContents.executeJavaScript(
      'window.movexa && window.movexa.metadata ? window.movexa.metadata.status() : null',
      true
    )
    log('metadata status:', JSON.stringify(metaStatus))
  } catch {
    /* ignore */
  }

  // ---- live provider seeding (best effort) --------------------------------
  const installed: { id: string; name: string }[] = []
  const itemsByProvider: Record<string, MediaItem[]> = {}
  if (!noNetwork) {
    try {
      const repo = await manager.repo(true, 12000)
      log('repo:', repo.error ? `error ${repo.error}` : `${repo.manifest?.sources.length} sources`)
      if (repo.manifest) {
        const only = (process.env.MOVEXA_CAPTURE_ONLY || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
        for (const entry of repo.manifest.sources.slice(0, 4)) {
          if (only.length && !only.includes(entry.id)) continue
          try {
            await manager.install(entry.id)
            installed.push({ id: entry.id, name: entry.name })
            log('installed', entry.id)
          } catch (err) {
            log('install failed', entry.id, err instanceof Error ? err.message : String(err))
          }
        }
      }
    } catch (err) {
      log('repo step failed:', err instanceof Error ? err.message : String(err))
    }
    for (const p of installed) {
      try {
        const home = await manager.home(p.id)
        const items = home.rows.flatMap((r) => r.items)
        itemsByProvider[p.id] = items.slice(0, 24)
        if (items.length) log(`home ${p.id}: ${home.rows.length} rows, ${items.length} items`)
      } catch (err) {
        log(`home ${p.id} failed:`, err instanceof Error ? err.message : String(err))
      }
    }
  } else {
    // Offline capture (no provider seeding): reuse the providers already installed in --data-dir.
    for (const p of manager.installed()) installed.push({ id: p.id, name: p.name })
    log(
      'offline capture, installed:',
      installed.map((p) => p.id).join(', ') || '(none)'
    )
  }

  // ---- seed library / progress / history ----------------------------------
  if (profileId) {
    const all: MediaItem[] = Object.values(itemsByProvider).flat()
    if (all.length > 0) {
      for (let i = 0; i < Math.min(6, all.length); i++) {
        const m = all[(i * 3) % all.length]
        store.toggleLibrary(profileId, {
          id: mediaKey(m.providerId, m.url),
          providerId: m.providerId,
          providerName: m.providerName,
          title: m.title,
          url: m.url,
          cover: m.cover,
          type: m.type ?? 'anime',
          description: undefined
        })
      }
      // Continue-watching cards need artwork + titles from different providers.
      const seen = new Set<string>()
      const picks = all.filter((m) => {
        if (seen.has(m.title)) return false
        seen.add(m.title)
        return true
      })
      const sample = picks.slice(0, 6)
      const progressIdx = [0, 2, 4].filter((i) => i < sample.length)
      for (let k = 0; k < progressIdx.length; k++) {
        const m = sample[progressIdx[k]]
        store.saveProgress(profileId, {
          providerId: m.providerId,
          providerName: m.providerName,
          title: m.title,
          url: m.url,
          cover: m.cover,
          type: m.type ?? 'anime',
          episodeIndex: 1,
          episodeNumber: 1,
          episodeTitle: 'Episode 1',
          positionSec: [754, 322, 1180][k] ?? 600,
          durationSec: [1440, 1440, 1420][k] ?? 1440,
          completed: false
        })
      }
      const historySample = picks.slice(3, 9)
      for (let k = 0; k < historySample.length; k++) {
        const m = historySample[k]
        store.addHistory(profileId, {
          providerId: m.providerId,
          providerName: m.providerName,
          title: m.title,
          url: m.url,
          cover: m.cover,
          type: m.type ?? 'anime',
          episodeNumber: 1 + (k % 5),
          episodeTitle: `Episode ${1 + (k % 5)}`,
          positionSec: k % 3 === 0 ? [1440, 1440, 1440, 1440, 1440, 1440][k] : 400 + k * 87,
          durationSec: 1440,
          completed: k % 3 === 0
        })
      }
      log('seeded library/progress/history')
    }
  }

  const playerOnly = args.includes('--capture-player-only')
  const doneOnboarding = async (): Promise<void> => {
    store.updateSettings({ onboardingDone: true })
    // The renderer keeps its own copy of settings, so reload once onboarding is done.
    await new Promise<void>((resolve) => {
      let done = false
      const finish = (): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, 12000)
      win.webContents.once('did-finish-load', finish)
      win.webContents.reload()
    })
  }

  let detailProvider = ''
  let detailUrl = ''
  let detailTitle = ''

  // ---- screenshots --------------------------------------------------------
  if (!playerOnly) {
    await route(win, '#/onboarding')
    await settle(win, 1600)
    await shot(win, outDir, '01-onboarding-welcome')

    await route(win, '#/onboarding?step=1')
    await settle(win, 900)
    await shot(win, outDir, '02-onboarding-profile')

    await route(win, '#/onboarding?step=2')
    await settle(win, 900)
    await shot(win, outDir, '03-onboarding-sources')

    await doneOnboarding()

    await route(win, '#/home')
    await settle(win, 5600)
    await shot(win, outDir, '04-home')
    try {
      const heroInfo = await win.webContents.executeJavaScript(
        `(() => { const bg = document.querySelector('.hero-bg'); return { logo: !!document.querySelector('.hero-logo'), title: (document.querySelector('.hero-title') || {}).textContent || '', kicker: (document.querySelector('.hero-kicker') || {}).textContent || '', meta: (document.querySelector('.hero-meta') || {}).textContent || '', synopsis: ((document.querySelector('.hero-synopsis') || {}).textContent || '').slice(0, 90), bg: bg ? getComputedStyle(bg).backgroundImage.slice(0, 80) : '' }; })()`,
        true
      )
      log('hero DOM:', JSON.stringify(heroInfo))
    } catch {
      /* ignore */
    }

    // Scroll down a bit to capture the rails.
    try {
      await win.webContents.executeJavaScript(
        `(() => { const el = document.querySelector('.content'); if (el) el.scrollTo({ top: 520, behavior: 'instant' }); return true; })()`,
        true
      )
    } catch {
      /* ignore */
    }
    await settle(win, 1400)
    await shot(win, outDir, '05-home-rails')

    await route(win, '#/search?q=one')
    await settle(win, 4500)
    await shot(win, outDir, '06-search')

    // Pick a detail target from the seeded data (first item with real provider).
    detailProvider = installed[0]?.id || ''
    const wantDetailProvider = process.env.MOVEXA_CAPTURE_DETAIL_PROVIDER || ''
    if (wantDetailProvider && installed.some((p) => p.id === wantDetailProvider)) {
      detailProvider = wantDetailProvider
    }
    const firstItems = detailProvider ? itemsByProvider[detailProvider] || [] : []
    const forcedDetailUrl = process.env.MOVEXA_CAPTURE_DETAIL_URL || ''
    if (forcedDetailUrl && detailProvider) {
      detailUrl = forcedDetailUrl
      detailTitle = process.env.MOVEXA_CAPTURE_DETAIL_TITLE || ''
      if (!detailTitle) {
        try {
          detailTitle = (await manager.detail(detailProvider, detailUrl)).title
        } catch {
          detailTitle = 'Title'
        }
      }
    }
    if (!detailUrl && firstItems.length > 0) {
      // Try a few items until one returns episodes.
      for (const candidate of firstItems.slice(0, 4)) {
        try {
          const d = await manager.detail(detailProvider, candidate.url)
          if (d.episodes.length > 0) {
            detailUrl = candidate.url
            detailTitle = d.title
            break
          }
        } catch {
          /* try next */
        }
      }
      if (!detailUrl) {
        detailUrl = firstItems[0].url
        detailTitle = firstItems[0].title
      }
    }
    writeFileSync(
      join(outDir, 'capture-seed.json'),
      JSON.stringify({ installed, detailProvider, detailUrl, detailTitle, progressKeySample: '' }, null, 2),
      'utf8'
    )
    if (detailProvider && detailUrl) {
      await route(
        win,
        `#/detail/${detailProvider}?url=${encodeURIComponent(detailUrl)}&title=${encodeURIComponent(detailTitle)}`
      )
      await settle(win, 4500)
      await shot(win, outDir, '07-detail')
      try {
        const detailInfo = await win.webContents.executeJavaScript(
          `(() => ({ logo: !!document.querySelector('.detail-logo'), title: (document.querySelector('.detail-title') || {}).textContent || '', genres: Array.from(document.querySelectorAll('.detail-genres span')).map((s) => s.textContent), pills: Array.from(document.querySelectorAll('.detail-pills .dpill')).map((s) => s.textContent.trim()), facts: Array.from(document.querySelectorAll('.detail-facts .fact-row')).map((r) => (r.textContent || '').replace(/\\s+/g, ' ').trim()), backdrop: getComputedStyle(document.querySelector('.detail-backdrop') || document.body).backgroundImage.slice(0, 140) }))()`,
          true
        )
        log('detail DOM:', JSON.stringify(detailInfo))
      } catch {
        /* ignore */
      }
      try {
        await win.webContents.executeJavaScript(
          `(() => { const el = document.querySelector('.content'); if (el) el.scrollTo({ top: 620, behavior: 'instant' }); return true; })()`,
          true
        )
      } catch {
        /* ignore */
      }
      await settle(win, 800)
      await shot(win, outDir, '08-detail-episodes')
    }

    await route(win, '#/library')
    await settle(win, 1800)
    await shot(win, outDir, '09-library')

    await route(win, '#/sources')
    await settle(win, 1800)
    await shot(win, outDir, '10-sources')

    await route(win, '#/settings')
    await settle(win, 1500)
    await shot(win, outDir, '11-settings')

    await route(win, '#/profiles')
    await settle(win, 1500)
    await shot(win, outDir, '12-profiles')
  } else {
    await doneOnboarding()
  }

  // Optional player target override (env) so the player can be exercised with a
  // local fixture provider or a live query:
  //   MOVEXA_CAPTURE_PLAYER_PROVIDER=lynxdemo [URL=demo://hls]
  //   MOVEXA_CAPTURE_PLAYER_PROVIDER=fourkhdhub MOVEXA_CAPTURE_PLAYER_QUERY=2026
  let playerProvider = detailProvider
  let playerUrl = detailUrl
  let playerTitle = detailTitle
  const playerOverride = process.env.MOVEXA_CAPTURE_PLAYER_PROVIDER || ''
  if (playerOverride) {
    try {
      let overrideUrl = process.env.MOVEXA_CAPTURE_PLAYER_URL || ''
      if (!overrideUrl && playerOverride === 'lynxdemo') overrideUrl = 'demo://hls'
      if (!overrideUrl) {
        const query = process.env.MOVEXA_CAPTURE_PLAYER_QUERY || 'one'
        const items = await manager.search(playerOverride, query)
        for (const it of items.slice(0, 4)) {
          try {
            const d = await manager.detail(playerOverride, it.url)
            if (d.episodes.length > 0) {
              overrideUrl = it.url
              break
            }
          } catch {
            /* try next */
          }
        }
      }
      if (overrideUrl) {
        const d = await manager.detail(playerOverride, overrideUrl)
        playerProvider = playerOverride
        playerUrl = overrideUrl
        playerTitle = d.title || 'Untitled'
        log('player override:', playerProvider, playerUrl, playerTitle)
      } else {
        log('player override: no candidate title found')
      }
    } catch (err) {
      log('player override failed:', err instanceof Error ? err.message : String(err))
    }
  }

  if (wantPlayer && playerProvider && playerUrl) {
    const epIndex = 1
    const startAtRaw = process.env.MOVEXA_CAPTURE_PLAYER_START || ''
    const startAt = startAtRaw !== '' && Number.isFinite(parseFloat(startAtRaw)) ? parseFloat(startAtRaw) : null
    await route(
      win,
      `#/watch/${playerProvider}?url=${encodeURIComponent(playerUrl)}&episode=${epIndex}&title=${encodeURIComponent(playerTitle)}${startAt != null ? `&t=${startAt}` : ''}`
    )
    // Give the provider time to resolve links and the proxy to start streaming.
    let ready = false
    for (let i = 0; i < 20; i++) {
      await sleep(1000)
      try {
        const state = (await win.webContents.executeJavaScript(
          `(() => { const v = document.querySelector('video'); const errEl = document.querySelector('.player-error-msg'); const text = errEl ? (errEl.textContent || '').trim().slice(0, 160) : ''; const resume = Boolean(document.querySelector('.resume-card')); if (!v) return JSON.stringify({ novideo: true, text, resume }); return JSON.stringify({ t: +(v.currentTime || 0).toFixed(2), rs: v.readyState || 0, w: v.videoWidth || 0, h: v.videoHeight || 0, err: v.error ? (v.error.code + ':' + (v.error.message || '').slice(0, 80)) : 0, src: (v.currentSrc || '').slice(0, 48), text, resume, paused: v.paused }); })()`,
          true
        )) as string
        log('player state', state)
        const s = JSON.parse(state) as { novideo?: boolean; t?: number; rs?: number; w?: number; text?: string; resume?: boolean; paused?: boolean }
        if (!s.novideo && (s.resume || ((s.t ?? 0) > 1.2 && (s.rs ?? 0) >= 2 && !s.paused))) {
          ready = true
          break
        }
        if (s.text && i >= 4 && !s.novideo) {
          // A visible error message is terminal; stop waiting.
          if (/error|failed|no playable|not supported|unavailable|timed out/i.test(s.text)) break
        }
      } catch {
        /* ignore */
      }
      if (i === 5) {
        // Capture mid-loading once for diagnostics.
        await shot(win, outDir, '13-player-loading')
      }
    }
    if (!ready) log('player did not reach playing state in time')
    // Nudge the player so the auto-hiding controls come back for the shot.
    try {
      await win.webContents.executeJavaScript(
        `(() => { const p = document.querySelector('.player'); if (p) p.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 720, clientY: 700 })); return true; })()`,
        true
      )
    } catch {
      /* ignore */
    }
    await settle(win, 1100)
    if (startAt != null) {
      // Resume playback? dialog — verify it is on screen, then optionally exercise an action.
      const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code, true)
      await shot(win, outDir, '14-player-resume')
      const action = process.env.MOVEXA_CAPTURE_RESUME_ACTION || ''
      if (action === 'resume' || action === 'startover') {
        try {
          const clicked = await js(
            `(() => { const b = document.querySelector(${JSON.stringify(action === 'resume' ? '.resume-go' : '.resume-start')}); if (b) b.click(); return Boolean(b); })()`
          )
          log('resume action clicked:', action, clicked)
        } catch {
          /* ignore */
        }
        let after = ''
        for (let i = 0; i < 14; i++) {
          await sleep(1000)
          try {
            after = (await js(
              `(() => { const v = document.querySelector('video'); return JSON.stringify({ t: v ? +v.currentTime.toFixed(2) : null, paused: v ? v.paused : null, rs: v ? v.readyState : null, dialog: Boolean(document.querySelector('.resume-card')), loading: Boolean(document.querySelector('.player-overlay')), spin: Boolean(document.querySelector('.player-spinner')) }); })()`
            )) as string
          } catch {
            /* ignore */
          }
          if (i === 1 || i === 13) log('after resume action:', after)
          try {
            const st = JSON.parse(after) as { t?: number | null; paused?: boolean; loading?: boolean }
            if (st.paused === false && !st.loading && (st.t ?? 0) > 0.6 && (action === 'startover' ? (st.t ?? 0) < 30 : true)) break
          } catch {
            /* ignore */
          }
        }
        log('after resume action final:', after)
        await shot(win, outDir, `14b-player-${action}`)
      }
    } else {
      await shot(win, outDir, '14-player')
    }

    if (args.includes('--capture-player-menus')) {
      const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code, true)
      const clickText = async (selector: string, text: string): Promise<boolean> => {
        try {
          return (await js(
            `(() => { const els = Array.from(document.querySelectorAll(${JSON.stringify(selector)})); const el = els.find((e) => ((e.textContent || '').trim().includes(${JSON.stringify(text)}))); if (!el) return false; el.click(); return true; })()`
          )) as boolean
        } catch {
          return false
        }
      }
      const wake = async (): Promise<void> => {
        try {
          await js(
            `(() => { const p = document.querySelector('.player'); if (p) p.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 720, clientY: 700 })); return true; })()`
          )
        } catch {
          /* ignore */
        }
      }

      // Subtitles: open the track menu, seek onto a known cue and enable the track.
      await wake()
      await sleep(250)
      if (await clickText('.player-pill', 'Subtitles')) {
        await settle(win, 650)
        await shot(win, outDir, '15-player-subs-menu')
      }
      try {
        await js(`(() => { const v = document.querySelector('video'); if (v) v.currentTime = 0.6; return true; })()`)
      } catch {
        /* ignore */
      }
      try {
        const picked = (await js(
          `(() => { const items = Array.from(document.querySelectorAll('.player-menu .menu-item')); const el = items.find((e) => (e.textContent || '').includes('External subtitle')); if (el) el.click(); return Boolean(el); })()`
        )) as boolean
        log('subtitle track picked:', picked)
      } catch {
        /* ignore */
      }
      // Pause through the player's own control (clears wantPlayRef) and seek
      // into a known cue so the overlay stays on screen for the shot.
      try {
        const paused = await js(
          `(() => { const b = document.querySelector('.pc-btn-main'); if (b) b.click(); return Boolean(b); })()`
        )
        log('pause button clicked:', paused)
      } catch {
        /* ignore */
      }
      await sleep(350)
      try {
        await js(`(() => { const v = document.querySelector('video'); if (v) { v.currentTime = 1.0; } return true; })()`)
      } catch {
        /* ignore */
      }
      await settle(win, 1100)
      await wake()
      await sleep(350)
      try {
        const sub = (await js(
          `(() => { const el = document.querySelector('.player-subtitle-text'); const v = document.querySelector('video'); const st = document.querySelector('.player-state-pill'); return JSON.stringify({ sub: el ? (el.textContent || '').trim() : null, t: v ? +v.currentTime.toFixed(2) : null, paused: v ? v.paused : null, state: st ? (st.textContent || '').trim() : null }); })()`
        )) as string
        log('subtitle overlay:', sub)
      } catch {
        /* ignore */
      }
      await shot(win, outDir, '15-player-subtitles')
      try {
        await js(`(() => { const b = document.querySelector('.pc-btn-main'); if (b) b.click(); return true; })()`)
      } catch {
        /* ignore */
      }

      // Sources pop-over.
      await wake()
      await sleep(250)
      if (await clickText('.player-pill-source', 'Lynx Demo')) {
        await settle(win, 650)
        await shot(win, outDir, '16-player-sources-menu')
        await clickText('.player-pill-source', 'Lynx Demo')
        await sleep(250)
      }
      // Episodes pop-over.
      await wake()
      await sleep(250)
      if (await clickText('.player-pill', 'Episodes')) {
        await settle(win, 650)
        await shot(win, outDir, '17-player-episodes-menu')
      }
    }
  }

  log('done')
  const { app } = await import('electron')
  setTimeout(() => app.exit(0), 400)
}
