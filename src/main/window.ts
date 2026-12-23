import { BrowserWindow, Menu, shell } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AppStore } from './store'

export function createMainWindow(store: AppStore): BrowserWindow {
  const settings = store.getSettings()
  const bounds = settings.windowBounds
  const iconPath = join(__dirname, '../../build/icon.ico')

  const win = new BrowserWindow({
    width: Math.max(1100, bounds?.width ?? 1440),
    height: Math.max(720, bounds?.height ?? 900),
    ...(typeof bounds?.x === 'number' && typeof bounds?.y === 'number' ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: 1100,
    minHeight: 720,
    frame: false,
    show: false,
    backgroundColor: '#000000',
    title: 'MOVEXA',
    ...(existsSync(iconPath) && !process.env['ELECTRON_RENDERER_URL'] ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true
    }
  })

  win.on('ready-to-show', () => {
    if (bounds?.maximized) win.maximize()
    win.show()
  })

  const sendMaximized = (): void => {
    if (!win.isDestroyed()) {
      win.webContents.send('window:maximize-changed', win.isMaximized())
    }
  }
  win.on('maximize', sendMaximized)
  win.on('unmaximize', sendMaximized)

  // Open target=_blank links in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL()
    if (url !== current) {
      event.preventDefault()
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    }
  })

  win.on('close', () => {
    try {
      const normal = win.getNormalBounds()
      store.updateSettings({
        windowBounds: {
          width: normal.width,
          height: normal.height,
          x: normal.x,
          y: normal.y,
          maximized: win.isMaximized()
        }
      })
    } catch {
      /* ignore bounds persistence errors */
    }
  })

  Menu.setApplicationMenu(null)

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}
