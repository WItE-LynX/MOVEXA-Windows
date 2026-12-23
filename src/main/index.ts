import { app, BrowserWindow, Menu, dialog } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { ensureDirs } from './paths'
import { AppStore } from './store'
import { ProviderManager } from './providers/manager'
import { PlaybackProxy } from './playbackProxy'
import { registerImageScheme, setupImageProtocol } from './imageProxy'
import { registerIpc } from './ipc'
import { MetadataService } from './metadata'
import { createMainWindow } from './window'

const argv = process.argv.slice(1)
const isSmoke = argv.includes('--smoke')
const captureArg = argv.find((a) => a.startsWith('--capture='))
const dataDirArg = argv.find((a) => a.startsWith('--data-dir='))
const dataDirOverride = dataDirArg ? dataDirArg.slice('--data-dir='.length) : process.env['MOVEXA_USER_DATA'] || ''
if (dataDirOverride) {
  const dir = resolve(dataDirOverride)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
}

registerImageScheme()

let mainWindow: BrowserWindow | null = null
let store: AppStore | null = null
let manager: ProviderManager | null = null
let proxy: PlaybackProxy | null = null

const gotLock = isSmoke || Boolean(captureArg) ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    try {
      ensureDirs()
      Menu.setApplicationMenu(null)
      store = new AppStore()
      manager = new ProviderManager(store)
      proxy = new PlaybackProxy()
      await proxy.start()
      setupImageProtocol()

      if (isSmoke) {
        const { runSmoke } = await import('./smoke')
        const code = await runSmoke(store, manager)
        manager.runtime.dispose()
        await proxy.stop()
        app.exit(code)
        return
      }

      const metadata = new MetadataService()
      registerIpc({
        store,
        manager,
        proxy,
        metadata,
        getWindow: () => mainWindow
      })

      mainWindow = createMainWindow(store)
      mainWindow.on('closed', () => {
        mainWindow = null
      })

      if (captureArg) {
        const outDir = resolve(captureArg.slice('--capture='.length))
        const { runCapture } = await import('./capture')
        await runCapture({ store, manager, proxy, window: mainWindow, outDir })
      }
    } catch (err) {
      console.error('[movexa] Startup failed:', err)
      if (!isSmoke) {
        dialog.showErrorBox('MOVEXA failed to start', err instanceof Error ? err.message : String(err))
      }
      app.exit(1)
    }
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('before-quit', () => {
    try {
      manager?.runtime.dispose()
    } catch {
      /* ignore */
    }
    try {
      void proxy?.stop()
    } catch {
      /* ignore */
    }
  })
}
