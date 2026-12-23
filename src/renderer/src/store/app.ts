import { create } from 'zustand'
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type HomePageResult,
  type InstalledProvider,
  type LibraryEntry,
  type MediaItem,
  type Profile,
  type ProfileData,
  type ProgressEntry,
  type RepoState,
  type Settings,
  type StorageStats,
  type UpdateInfo
} from '@shared/types'
import { mediaKey } from '@shared/util'
import { invalidateHomeCache } from '../lib/cache'

export type ToastTone = 'info' | 'success' | 'error'

export interface Toast {
  id: number
  message: string
  tone: ToastTone
}

const EMPTY_DATA: ProfileData = { library: [], progress: [], history: [] }
let toastSeq = 0

export interface AppState {
  ready: boolean
  bootError: string | null
  settings: Settings
  appInfo: AppInfo | null
  profiles: Profile[]
  activeProfileId: string
  profileData: ProfileData
  installed: InstalledProvider[]
  repo: RepoState | null
  repoLoading: boolean
  toasts: Toast[]
  updateInfo: UpdateInfo | null
  storage: StorageStats | null

  init: () => Promise<void>
  reloadFromDisk: () => Promise<void>
  updateSettings: (patch: Partial<Settings>) => Promise<Settings | null>
  reloadInstalled: () => Promise<InstalledProvider[]>
  refreshRepo: (refresh?: boolean) => Promise<RepoState | null>
  setRepoUrl: (url: string) => Promise<RepoState | null>
  reloadProfiles: () => Promise<Profile[]>
  reloadProfileData: () => Promise<void>
  setActiveProfile: (id: string) => Promise<void>
  toggleLibrary: (entry: Omit<LibraryEntry, 'addedAt'>) => Promise<boolean>
  removeLibrary: (id: string) => Promise<void>
  toggleProgressCompleted: (id: string, completed: boolean) => Promise<void>
  removeProgress: (id: string) => Promise<void>
  removeHistory: (id: string) => Promise<void>
  clearLibrary: () => Promise<void>
  clearProgress: () => Promise<void>
  clearHistory: () => Promise<void>
  saveProgressSilent: (entry: Omit<ProgressEntry, 'updatedAt' | 'id'> & { id?: string }) => Promise<void>
  addHistorySilent: (
    entry: Omit<import('@shared/types').HistoryEntry, 'watchedAt' | 'id'> & { id?: string }
  ) => Promise<void>
  refreshStorage: () => Promise<void>
  setUpdateInfo: (info: UpdateInfo | null) => void
  toast: (message: string, tone?: ToastTone) => void
  dismissToast: (id: number) => void
  setActiveProfileIdLocal: (id: string) => void
}

function byMediaKey(progress: ProgressEntry[], providerId: string, url: string): ProgressEntry | null {
  let best: ProgressEntry | null = null
  for (const p of progress) {
    if (p.providerId !== providerId || p.url !== url) continue
    if (!best || p.updatedAt > best.updatedAt) best = p
  }
  return best
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  bootError: null,
  settings: { ...DEFAULT_SETTINGS },
  appInfo: null,
  profiles: [],
  activeProfileId: '',
  profileData: EMPTY_DATA,
  installed: [],
  repo: null,
  repoLoading: false,
  toasts: [],
  updateInfo: null,
  storage: null,

  init: async () => {
    set({ bootError: null })
    try {
      const api = window.movexa
      const [settings, appInfo, profiles, installed] = await Promise.all([
        api.settings.get(),
        api.app.info(),
        api.profiles.list(),
        api.sources.installed()
      ])
      const active =
        profiles.find((p) => p.id === settings.activeProfileId) ?? profiles[0] ?? null
      const profileData = active ? await api.library.get(active.id) : EMPTY_DATA
      set({
        ready: true,
        bootError: null,
        settings,
        appInfo,
        profiles,
        activeProfileId: active?.id ?? '',
        profileData,
        installed
      })
      // Background refresh of repo cache (non-blocking for first paint).
      void get().refreshRepo(false)
      if (settings.checkUpdates && appInfo.version) {
        setTimeout(() => {
          void api.app
            .checkUpdate()
            .then((info) => {
              if (info) set({ updateInfo: info })
            })
            .catch(() => undefined)
        }, 5000)
      }
    } catch (err) {
      set({
        ready: true,
        bootError: err instanceof Error ? err.message : String(err)
      })
    }
  },

  reloadFromDisk: async () => {
    try {
      const api = window.movexa
      invalidateHomeCache()
      const [settings, appInfo, profiles, installed] = await Promise.all([
        api.settings.get(),
        api.app.info(),
        api.profiles.list(),
        api.sources.installed()
      ])
      const active = profiles.find((p) => p.id === settings.activeProfileId) ?? profiles[0] ?? null
      const profileData = active ? await api.library.get(active.id) : EMPTY_DATA
      set({
        settings,
        appInfo,
        profiles,
        installed,
        activeProfileId: active?.id ?? '',
        profileData
      })
    } catch (err) {
      set({ bootError: err instanceof Error ? err.message : String(err) })
    }
  },

  updateSettings: async (patch) => {
    try {
      const next = await window.movexa.settings.update(patch)
      set({ settings: next })
      return next
    } catch (err) {
      get().toast(err instanceof Error ? err.message : 'Could not save settings', 'error')
      return null
    }
  },

  reloadInstalled: async () => {
    try {
      const installed = await window.movexa.sources.installed()
      set({ installed })
      return installed
    } catch {
      return get().installed
    }
  },

  refreshRepo: async (refresh = false) => {
    set({ repoLoading: true })
    try {
      const repo = await window.movexa.sources.repo(refresh)
      set({ repo, repoLoading: false })
      return repo
    } catch (err) {
      set({ repoLoading: false })
      get().toast(err instanceof Error ? err.message : 'Could not load provider repository', 'error')
      return null
    }
  },

  setRepoUrl: async (url) => {
    set({ repoLoading: true })
    try {
      const repo = await window.movexa.sources.setRepoUrl(url)
      set({ repo, repoLoading: false })
      void get().reloadInstalled()
      return repo
    } catch (err) {
      set({ repoLoading: false })
      get().toast(err instanceof Error ? err.message : 'Could not use that repository URL', 'error')
      return null
    }
  },

  reloadProfiles: async () => {
    try {
      const profiles = await window.movexa.profiles.list()
      set({ profiles })
      return profiles
    } catch {
      return get().profiles
    }
  },

  reloadProfileData: async () => {
    const id = get().activeProfileId
    if (!id) return
    try {
      const data = await window.movexa.library.get(id)
      // Only apply if profile has not switched in the meantime.
      if (get().activeProfileId === id) set({ profileData: data })
    } catch {
      /* ignore */
    }
  },

  setActiveProfileIdLocal: (id) => set({ activeProfileId: id }),

  setActiveProfile: async (id) => {
    const prev = get().activeProfileId
    if (prev === id) return
    const next = await get().updateSettings({ activeProfileId: id })
    if (!next) return
    set({ activeProfileId: id })
    try {
      const data = await window.movexa.library.get(id)
      if (get().activeProfileId === id) set({ profileData: data })
    } catch {
      /* ignore */
    }
  },

  toggleLibrary: async (entry) => {
    const { activeProfileId, profileData } = get()
    if (!activeProfileId) return false
    const wasIn = profileData.library.some((e) => e.id === entry.id)
    try {
      const data = await window.movexa.library.toggle(activeProfileId, entry)
      if (get().activeProfileId === activeProfileId) set({ profileData: data })
      const nowIn = data.library.some((e) => e.id === entry.id)
      get().toast(nowIn ? 'Added to My List' : 'Removed from My List', nowIn ? 'success' : 'info')
      return nowIn
    } catch (err) {
      get().toast(err instanceof Error ? err.message : 'Could not update My List', 'error')
      return wasIn
    }
  },

  removeLibrary: async (id) => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.library.remove(pid, id)
      if (get().activeProfileId === pid) set({ profileData: data })
    } catch {
      /* ignore */
    }
  },

  toggleProgressCompleted: async (id, completed) => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = completed
        ? await window.movexa.progress.markCompleted(pid, id)
        : await window.movexa.progress.save(pid, {
            ...(get().profileData.progress.find((p) => p.id === id) as ProgressEntry),
            positionSec: 0,
            completed: false
          })
      if (get().activeProfileId === pid) set({ profileData: data })
    } catch (err) {
      get().toast(err instanceof Error ? err.message : 'Could not update progress', 'error')
    }
  },

  removeProgress: async (id) => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.progress.remove(pid, id)
      if (get().activeProfileId === pid) set({ profileData: data })
      get().toast('Removed from Continue Watching', 'info')
    } catch {
      /* ignore */
    }
  },

  removeHistory: async (id) => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.history.remove(pid, id)
      if (get().activeProfileId === pid) set({ profileData: data })
    } catch {
      /* ignore */
    }
  },

  clearLibrary: async () => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.library.clear(pid)
      if (get().activeProfileId === pid) set({ profileData: data })
      get().toast('My List cleared', 'info')
    } catch {
      /* ignore */
    }
  },

  clearProgress: async () => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.progress.clear(pid)
      if (get().activeProfileId === pid) set({ profileData: data })
      get().toast('Continue Watching cleared', 'info')
    } catch {
      /* ignore */
    }
  },

  clearHistory: async () => {
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.history.clear(pid)
      if (get().activeProfileId === pid) set({ profileData: data })
      get().toast('Watch history cleared', 'info')
    } catch {
      /* ignore */
    }
  },

  saveProgressSilent: async (entry) => {
    if (get().settings.incognito) return
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.progress.save(pid, entry)
      if (get().activeProfileId === pid) set({ profileData: data })
    } catch {
      /* progress saving must never interrupt playback */
    }
  },

  addHistorySilent: async (entry) => {
    if (get().settings.incognito) return
    const pid = get().activeProfileId
    if (!pid) return
    try {
      const data = await window.movexa.history.add(pid, entry)
      if (get().activeProfileId === pid) set({ profileData: data })
    } catch {
      /* ignore */
    }
  },

  refreshStorage: async () => {
    try {
      const storage = await window.movexa.system.cacheStats()
      set({ storage })
    } catch {
      /* ignore */
    }
  },

  setUpdateInfo: (info) => set({ updateInfo: info }),

  toast: (message, tone = 'info') => {
    const id = ++toastSeq
    set({ toasts: [...get().toasts, { id, message, tone }].slice(-4) })
    setTimeout(() => get().dismissToast(id), 3800)
  },

  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) })
}))

/** Converts a Home media item into the fields needed by the player. */
export function itemToTarget(item: MediaItem, episodeIndex = 1, startAt?: number) {
  return {
    providerId: item.providerId,
    providerName: item.providerName,
    mediaUrl: item.url,
    title: item.title,
    cover: item.cover,
    type: item.type,
    episodeIndex,
    startAt
  }
}

export function libraryEntryFromItem(
  providerId: string,
  providerName: string,
  entry: Omit<LibraryEntry, 'addedAt' | 'id' | 'providerId' | 'providerName'>
) {
  return {
    id: mediaKey(providerId, entry.url),
    providerId,
    providerName,
    ...entry
  }
}

/** Used by Continue Watching cards to find the episode key of a progress entry. */
export function progressLookup(progress: ProgressEntry[], providerId: string, url: string) {
  return byMediaKey(progress, providerId, url)
}

// Invalidate cached home feeds whenever sources change.
export function notifySourcesChanged(): void {
  invalidateHomeCache()
}

export type { HomePageResult }
