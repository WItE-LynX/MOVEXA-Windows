import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  AppInfo,
  BackupFile,
  CreateSessionInput,
  ExternalPlayerId,
  ImportResult,
  ExportResult,
  MetadataEnrichInput,
  Settings,
  StorageStats
} from '../shared/types'
import { cacheDir, dataDir, imageCacheDir, providersDir } from './paths'
import type { ProviderManager } from './providers/manager'
import type { PlaybackProxy } from './playbackProxy'
import type { AppStore } from './store'
import { detectPlayers, openInPlayer } from './externalPlayer'
import type { MetadataService } from './metadata'
import { checkForUpdate } from './updater'

export interface IpcContext {
  store: AppStore
  manager: ProviderManager
  proxy: PlaybackProxy
  metadata: MetadataService
  getWindow: () => BrowserWindow | null
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0
  let total = 0
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) total += dirSize(full)
      else if (entry.isFile()) {
        try {
          total += statSync(full).size
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
  return total
}

function registerSafe(channel: string, handler: (...args: any[]) => any): void {
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (_event, ...args) => handler(...args))
}

export function registerIpc(ctx: IpcContext): void {
  const { store, manager, proxy, metadata, getWindow } = ctx

  // ---- app ----------------------------------------------------------------
  registerSafe('app:info', (): AppInfo => {
    return {
      name: 'MOVEXA',
      version: app.getVersion(),
      electron: process.versions.electron || '',
      chrome: process.versions.chrome || '',
      platform: process.platform,
      dataDir: dataDir(),
      proxyBase: proxy.baseWithToken,
      isDev: !app.isPackaged
    }
  })

  registerSafe('app:openExternal', async (url: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('Only http(s) links can be opened.')
    await shell.openExternal(url)
  })

  registerSafe('app:openDataDir', async () => {
    await shell.openPath(dataDir())
  })

  registerSafe('app:detectPlayers', () => detectPlayers())

  registerSafe(
    'app:openInPlayer',
    (player: ExternalPlayerId, url: string, headers?: Record<string, string>, referer?: string) =>
      openInPlayer(player, url, headers, referer)
  )

  registerSafe('app:checkUpdate', () => checkForUpdate(app.getVersion()))

  // ---- window -------------------------------------------------------------
  ipcMain.on('window:minimize', () => getWindow()?.minimize())
  ipcMain.on('window:toggleMaximize', () => {
    const win = getWindow()
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', () => getWindow()?.close())
  registerSafe('window:isMaximized', () => getWindow()?.isMaximized() ?? false)

  // ---- settings -----------------------------------------------------------
  registerSafe('settings:get', () => store.getSettings())
  registerSafe('settings:update', (patch: Partial<Settings>) => store.updateSettings(patch || {}))

  // ---- profiles -----------------------------------------------------------
  registerSafe('profiles:list', () => store.listProfiles())
  registerSafe(
    'profiles:create',
    (input: { name: string; avatar?: string; background?: string; kids?: boolean }) =>
      store.createProfile(input || { name: 'Profile' })
  )
  registerSafe('profiles:update', (id: string, patch: any) => store.updateProfile(id, patch || {}))
  registerSafe('profiles:remove', (id: string) => store.removeProfile(id))

  // ---- library / progress / history ---------------------------------------
  registerSafe('library:get', (profileId: string) => store.getProfileData(profileId))
  registerSafe('library:toggle', (profileId: string, entry: any) => {
    if (!entry || typeof entry.id !== 'string') throw new Error('Invalid library entry')
    return store.toggleLibrary(profileId, entry)
  })
  registerSafe('library:remove', (profileId: string, id: string) => store.removeLibrary(profileId, id))
  registerSafe('library:clear', (profileId: string) => store.clearLibrary(profileId))

  registerSafe('progress:save', (profileId: string, entry: any) => {
    if (!entry || typeof entry.providerId !== 'string' || typeof entry.url !== 'string') {
      throw new Error('Invalid progress entry')
    }
    return store.saveProgress(profileId, entry)
  })
  registerSafe('progress:remove', (profileId: string, id: string) => store.removeProgress(profileId, id))
  registerSafe('progress:markCompleted', (profileId: string, id: string) =>
    store.markProgressCompleted(profileId, id)
  )
  registerSafe('progress:clear', (profileId: string) => store.clearProgress(profileId))

  registerSafe('history:add', (profileId: string, entry: any) => {
    if (!entry || typeof entry.providerId !== 'string' || typeof entry.url !== 'string') {
      throw new Error('Invalid history entry')
    }
    return store.addHistory(profileId, entry)
  })
  registerSafe('history:remove', (profileId: string, id: string) => store.removeHistory(profileId, id))
  registerSafe('history:clear', (profileId: string) => store.clearHistory(profileId))

  // ---- sources ------------------------------------------------------------
  registerSafe('sources:repo', (refresh?: boolean) => manager.repo(Boolean(refresh)))
  registerSafe('sources:savedRepoUrl', () => manager.repoUrl())
  registerSafe('sources:setRepoUrl', (url: string) => manager.setRepoUrl(url))
  registerSafe('sources:installed', () => manager.installed())
  registerSafe('sources:install', (providerId: string) => manager.install(providerId))
  registerSafe('sources:uninstall', (providerId: string) => manager.uninstall(providerId))
  registerSafe('sources:setEnabled', (providerId: string, enabled: boolean) =>
    manager.setEnabled(providerId, enabled)
  )
  registerSafe('sources:home', (providerId: string) => manager.home(providerId))
  registerSafe('sources:homePage', (providerId: string, rowId: string, page: number) =>
    manager.homePage(providerId, rowId, page)
  )
  registerSafe('sources:search', (providerId: string, query: string) => manager.search(providerId, query))
  registerSafe('sources:detail', (providerId: string, url: string) => manager.detail(providerId, url))
  registerSafe('sources:links', (providerId: string, episodeData: string, fast?: boolean) =>
    manager.links(providerId, episodeData, Boolean(fast))
  )
  registerSafe('sources:test', (providerId: string) => manager.test(providerId))

  // ---- playback -----------------------------------------------------------
  registerSafe('playback:createSession', (input: CreateSessionInput) => {
    if (!input || typeof input.url !== 'string' || !/^https?:\/\//i.test(input.url)) {
      throw new Error('Invalid stream URL')
    }
    return proxy.createSession(input)
  })
  registerSafe('playback:revokeSession', (sid: string) => proxy.revokeSession(sid))
  registerSafe('playback:subtitleProxyUrl', (sid: string, url: string) => proxy.subtitleProxyUrl(sid, url))

  // ---- backup -------------------------------------------------------------
  registerSafe('backup:export', async (): Promise<ExportResult> => {
    const win = getWindow()
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
    const defaultPath = join(app.getPath('documents'), `movexa-backup-${stamp}.json`)
    const result = win
      ? await dialog.showSaveDialog(win, {
          title: 'Export MOVEXA backup',
          defaultPath,
          filters: [{ name: 'MOVEXA backup', extensions: ['json'] }]
        })
      : { canceled: true, filePath: undefined }
    if (result.canceled || !result.filePath) return { ok: false, canceled: true }
    try {
      const backup = store.exportBackup()
      writeFileSync(result.filePath, JSON.stringify(backup, null, 2), 'utf8')
      return { ok: true, path: result.filePath }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  registerSafe('backup:import', async (): Promise<ImportResult> => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, {
          title: 'Import MOVEXA backup',
          properties: ['openFile'],
          filters: [{ name: 'MOVEXA backup', extensions: ['json'] }]
        })
      : { canceled: true, filePaths: [] }
    if (result.canceled || !result.filePaths?.[0]) return { ok: false, canceled: true }
    try {
      const path = result.filePaths[0]
      const raw = readFileSync(path, 'utf8')
      const backup = JSON.parse(raw) as BackupFile
      store.importBackup(backup)
      return { ok: true, backup: store.exportBackup(), path }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  // ---- metadata (TMDB / AniList enrichment) -------------------------------
  registerSafe('metadata:status', () => metadata.status())
  registerSafe('metadata:enrich', (input: MetadataEnrichInput) => metadata.enrich(input))
  registerSafe('metadata:clearCache', () => metadata.clearCache())

  // ---- system -------------------------------------------------------------
  const stats = (): StorageStats => {
    return {
      cacheBytes: dirSize(imageCacheDir()),
      providersBytes: dirSize(providersDir()),
      dataDir: dataDir()
    }
  }
  registerSafe('system:cacheStats', () => stats())
  registerSafe('system:clearCache', () => {
    try {
      for (const name of readdirSync(imageCacheDir())) {
        try {
          rmSync(join(imageCacheDir(), name), { recursive: true, force: true })
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
    try {
      const repoFile = join(cacheDir(), 'repo.json')
      // Repo manifest cache is tiny and useful; keep it.
      void repoFile
    } catch {
      /* ignore */
    }
    return stats()
  })
}
