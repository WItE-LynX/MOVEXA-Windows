import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi } from '../shared/types'

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>
}

const api: DesktopApi = {
  app: {
    info: () => invoke('app:info'),
    openExternal: (url) => invoke('app:openExternal', url),
    openDataDir: () => invoke('app:openDataDir'),
    detectPlayers: () => invoke('app:detectPlayers'),
    openInPlayer: (player, url, headers, referer) =>
      invoke('app:openInPlayer', player, url, headers, referer),
    checkUpdate: () => invoke('app:checkUpdate')
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => invoke('window:isMaximized'),
    onMaximizeChange: (cb) => {
      const listener = (_event: unknown, maximized: boolean): void => cb(Boolean(maximized))
      ipcRenderer.on('window:maximize-changed', listener)
      return () => {
        ipcRenderer.removeListener('window:maximize-changed', listener)
      }
    }
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch)
  },
  profiles: {
    list: () => invoke('profiles:list'),
    create: (input) => invoke('profiles:create', input),
    update: (id, patch) => invoke('profiles:update', id, patch),
    remove: (id) => invoke('profiles:remove', id)
  },
  library: {
    get: (profileId) => invoke('library:get', profileId),
    toggle: (profileId, entry) => invoke('library:toggle', profileId, entry),
    remove: (profileId, id) => invoke('library:remove', profileId, id),
    clear: (profileId) => invoke('library:clear', profileId)
  },
  progress: {
    save: (profileId, entry) => invoke('progress:save', profileId, entry),
    remove: (profileId, id) => invoke('progress:remove', profileId, id),
    markCompleted: (profileId, id) => invoke('progress:markCompleted', profileId, id),
    clear: (profileId) => invoke('progress:clear', profileId)
  },
  history: {
    add: (profileId, entry) => invoke('history:add', profileId, entry),
    remove: (profileId, id) => invoke('history:remove', profileId, id),
    clear: (profileId) => invoke('history:clear', profileId)
  },
  sources: {
    repo: (refresh) => invoke('sources:repo', Boolean(refresh)),
    savedRepoUrl: () => invoke('sources:savedRepoUrl'),
    setRepoUrl: (url) => invoke('sources:setRepoUrl', url),
    installed: () => invoke('sources:installed'),
    install: (providerId) => invoke('sources:install', providerId),
    uninstall: (providerId) => invoke('sources:uninstall', providerId),
    setEnabled: (providerId, enabled) => invoke('sources:setEnabled', providerId, enabled),
    home: (providerId) => invoke('sources:home', providerId),
    homePage: (providerId, rowId, page) => invoke('sources:homePage', providerId, rowId, page),
    search: (providerId, query) => invoke('sources:search', providerId, query),
    detail: (providerId, url) => invoke('sources:detail', providerId, url),
    links: (providerId, episodeData, fast) => invoke('sources:links', providerId, episodeData, Boolean(fast)),
    test: (providerId) => invoke('sources:test', providerId)
  },
  playback: {
    createSession: (input) => invoke('playback:createSession', input),
    revokeSession: (sid) => invoke('playback:revokeSession', sid),
    subtitleProxyUrl: (sid, url) => invoke('playback:subtitleProxyUrl', sid, url)
  },
  backup: {
    export: () => invoke('backup:export'),
    import: () => invoke('backup:import')
  },
  system: {
    cacheStats: () => invoke('system:cacheStats'),
    clearCache: () => invoke('system:clearCache')
  },
  metadata: {
    status: () => invoke('metadata:status'),
    enrich: (input) => invoke('metadata:enrich', input),
    clearCache: () => invoke('metadata:clearCache')
  }
}

contextBridge.exposeInMainWorld('movexa', api)
