import {
  DEFAULT_SETTINGS,
  PROFILE_ARTS,
  resolveAccent,
  sanitizeProfileAvatar,
  sanitizeProfileBackground,
  type BackupFile,
  type HistoryEntry,
  type LibraryEntry,
  type Profile,
  type ProfileData,
  type ProgressEntry,
  type Settings
} from '../shared/types'
import { historyKey, progressKey } from '../shared/util'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, ensureDirs } from './paths'

function artAvatar(index: number): string {
  return `art:${String(((index % PROFILE_ARTS.length) + PROFILE_ARTS.length) % PROFILE_ARTS.length + 1).padStart(2, '0')}`
}

function artBackground(index: number): string {
  return PROFILE_ARTS[((index % PROFILE_ARTS.length) + PROFILE_ARTS.length) % PROFILE_ARTS.length]
}

function emptyProfileData(): ProfileData {
  return { library: [], progress: [], history: [] }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function readJson<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback
    const raw = readFileSync(file, 'utf8')
    if (!raw.trim()) return fallback
    return JSON.parse(raw) as T
  } catch {
    try {
      // Keep a copy of the unreadable file instead of destroying user data.
      if (existsSync(file)) renameSync(file, `${file}.corrupt-${Date.now()}`)
    } catch {
      /* ignore */
    }
    return fallback
  }
}

function writeJson(file: string, value: unknown): void {
  ensureDirs()
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8')
  renameSync(tmp, file)
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function asNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function asBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function sanitizeSettings(raw: Partial<Settings> | null | undefined): Settings {
  const merged: Settings = { ...DEFAULT_SETTINGS }
  if (!raw || typeof raw !== 'object') return merged
  // Accepts the 24 Android presets and migrates the old Windows ids
  // (amethyst → violet, frost → lavender).
  merged.accent = resolveAccent(raw.accent, DEFAULT_SETTINGS.accent)
  if (typeof raw.reduceMotion === 'boolean') merged.reduceMotion = raw.reduceMotion
  const posterSizes = ['compact', 'comfortable', 'large']
  if (posterSizes.includes(raw.posterSize as string)) merged.posterSize = raw.posterSize as Settings['posterSize']
  if (typeof raw.sidebarCollapsed === 'boolean') merged.sidebarCollapsed = raw.sidebarCollapsed
  if (typeof raw.autoplayNext === 'boolean') merged.autoplayNext = raw.autoplayNext
  if (typeof raw.defaultSpeed === 'number') merged.defaultSpeed = Math.min(3, Math.max(0.25, raw.defaultSpeed))
  if (typeof raw.defaultVolume === 'number') merged.defaultVolume = Math.min(1, Math.max(0, raw.defaultVolume))
  if (typeof raw.resumeOnPlay === 'boolean') merged.resumeOnPlay = raw.resumeOnPlay
  if (typeof raw.seekStep === 'number') merged.seekStep = Math.min(60, Math.max(5, raw.seekStep))
  const subSizes = ['sm', 'md', 'lg', 'xl']
  if (subSizes.includes(raw.subtitleSize as string)) merged.subtitleSize = raw.subtitleSize as Settings['subtitleSize']
  if (typeof raw.subtitleOutline === 'boolean') merged.subtitleOutline = raw.subtitleOutline
  if (typeof raw.subtitleBackground === 'boolean') merged.subtitleBackground = raw.subtitleBackground
  if (typeof raw.subtitleDelay === 'number') merged.subtitleDelay = Math.min(30, Math.max(-30, raw.subtitleDelay))
  const qualities = ['auto', '1080p', '720p', '480p']
  if (qualities.includes(raw.preferredQuality as string)) merged.preferredQuality = raw.preferredQuality as Settings['preferredQuality']
  const players = ['off', 'vlc', 'mpchc', 'mpv']
  if (players.includes(raw.externalPlayer as string)) merged.externalPlayer = raw.externalPlayer as Settings['externalPlayer']
  if (typeof raw.showNsfw === 'boolean') merged.showNsfw = raw.showNsfw
  if (typeof raw.incognito === 'boolean') merged.incognito = raw.incognito
  if (typeof raw.onboardingDone === 'boolean') merged.onboardingDone = raw.onboardingDone
  if (typeof raw.activeProfileId === 'string') merged.activeProfileId = raw.activeProfileId
  if (typeof raw.providersRepoUrl === 'string' && raw.providersRepoUrl.trim()) {
    merged.providersRepoUrl = raw.providersRepoUrl.trim()
  }
  if (raw.windowBounds && typeof raw.windowBounds === 'object') {
    const b = raw.windowBounds
    merged.windowBounds = {
      width: asNumber(b.width, 1440),
      height: asNumber(b.height, 900),
      x: typeof b.x === 'number' ? b.x : undefined,
      y: typeof b.y === 'number' ? b.y : undefined,
      maximized: asBool(b.maximized, false)
    }
  }
  if (typeof raw.checkUpdates === 'boolean') merged.checkUpdates = raw.checkUpdates
  if (typeof raw.dismissedUpdateVersion === 'string') merged.dismissedUpdateVersion = raw.dismissedUpdateVersion
  return merged
}

export class AppStore {
  private settingsFile = join(dataDir(), 'settings.json')
  private profilesFile = join(dataDir(), 'profiles.json')
  private dataFile = join(dataDir(), 'library.json')

  private settings: Settings
  private profiles: Profile[] = []
  private data: Record<string, ProfileData> = {}

  constructor() {
    ensureDirs()
    this.settings = sanitizeSettings(readJson<Partial<Settings>>(this.settingsFile, {}))
    const profilesFile = readJson<{ profiles?: Profile[] }>(this.profilesFile, {})
    this.profiles = Array.isArray(profilesFile.profiles)
      ? profilesFile.profiles.filter(this.isValidProfile).map((p) => this.cleanProfile(p))
      : []
    if (this.profiles.length === 0) {
      const first: Profile = {
        id: `p_${randomBytes(5).toString('hex')}`,
        name: 'Lynx',
        avatar: 'letter',
        background: 'profile_01.webp',
        kids: false,
        createdAt: Date.now()
      }
      this.profiles = [first]
      this.settings.activeProfileId = first.id
      this.saveProfiles()
      this.saveSettings()
    }
    if (!this.profiles.some((p) => p.id === this.settings.activeProfileId)) {
      this.settings.activeProfileId = this.profiles[0].id
      this.saveSettings()
    }
    const dataFile = readJson<{ profiles?: Record<string, ProfileData> }>(this.dataFile, {})
    const profilesData = dataFile.profiles && typeof dataFile.profiles === 'object' ? dataFile.profiles : {}
    for (const p of this.profiles) {
      this.data[p.id] = this.sanitizeProfileData(profilesData[p.id])
    }
    this.saveData()
  }

  private isValidProfile(p: unknown): p is Profile {
    if (!p || typeof p !== 'object') return false
    const o = p as Record<string, unknown>
    return typeof o.id === 'string' && o.id.length > 0 && typeof o.name === 'string' && typeof o.avatar === 'string'
  }

  private cleanProfile(p: Profile): Profile {
    const bg = sanitizeProfileBackground(p.background)
    return {
      id: p.id,
      name: String(p.name || 'Profile').slice(0, 28),
      avatar: sanitizeProfileAvatar(p.avatar),
      ...(bg ? { background: bg } : {}),
      kids: Boolean(p.kids),
      createdAt: asNumber(p.createdAt, Date.now())
    }
  }

  private sanitizeProfileData(raw: unknown): ProfileData {
    const out = emptyProfileData()
    if (!raw || typeof raw !== 'object') return out
    const r = raw as Record<string, unknown>
    if (Array.isArray(r.library)) {
      for (const item of r.library) {
        if (!item || typeof item !== 'object') continue
        const e = item as Record<string, unknown>
        if (typeof e.id !== 'string' || typeof e.title !== 'string' || typeof e.url !== 'string') continue
        out.library.push({
          id: e.id,
          providerId: asString(e.providerId),
          providerName: asString(e.providerName),
          title: e.title,
          url: e.url,
          cover: typeof e.cover === 'string' ? e.cover : undefined,
          type: typeof e.type === 'string' ? e.type : undefined,
          year: typeof e.year === 'number' ? e.year : undefined,
          description: typeof e.description === 'string' ? e.description : undefined,
          addedAt: asNumber(e.addedAt, Date.now())
        })
      }
    }
    if (Array.isArray(r.progress)) {
      for (const item of r.progress) {
        if (!item || typeof item !== 'object') continue
        const e = item as Record<string, unknown>
        if (typeof e.id !== 'string') continue
        out.progress.push({
          id: e.id,
          providerId: asString(e.providerId),
          providerName: asString(e.providerName),
          title: asString(e.title, 'Untitled'),
          url: asString(e.url),
          cover: typeof e.cover === 'string' ? e.cover : undefined,
          type: typeof e.type === 'string' ? e.type : undefined,
          episodeIndex: asNumber(e.episodeIndex, 0),
          episodeNumber: asNumber(e.episodeNumber, 1),
          episodeTitle: asString(e.episodeTitle, 'Episode 1'),
          season: typeof e.season === 'number' ? e.season : undefined,
          positionSec: asNumber(e.positionSec, 0),
          durationSec: asNumber(e.durationSec, 0),
          updatedAt: asNumber(e.updatedAt, Date.now()),
          completed: asBool(e.completed, false)
        })
      }
    }
    if (Array.isArray(r.history)) {
      for (const item of r.history) {
        if (!item || typeof item !== 'object') continue
        const e = item as Record<string, unknown>
        if (typeof e.id !== 'string') continue
        out.history.push({
          id: e.id,
          providerId: asString(e.providerId),
          providerName: asString(e.providerName),
          title: asString(e.title, 'Untitled'),
          url: asString(e.url),
          cover: typeof e.cover === 'string' ? e.cover : undefined,
          type: typeof e.type === 'string' ? e.type : undefined,
          episodeNumber: asNumber(e.episodeNumber, 1),
          episodeTitle: asString(e.episodeTitle, 'Episode 1'),
          watchedAt: asNumber(e.watchedAt, Date.now()),
          positionSec: asNumber(e.positionSec, 0),
          durationSec: asNumber(e.durationSec, 0),
          completed: asBool(e.completed, false)
        })
      }
    }
    return out
  }

  private saveSettings(): void {
    writeJson(this.settingsFile, this.settings)
  }

  private saveProfiles(): void {
    writeJson(this.profilesFile, { version: 1, profiles: this.profiles })
  }

  private saveData(): void {
    writeJson(this.dataFile, { version: 1, profiles: this.data })
  }

  // ---- settings -----------------------------------------------------------

  getSettings(): Settings {
    return clone(this.settings)
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const next = sanitizeSettings({ ...this.settings, ...patch })
    // Keep the active profile valid.
    if (!this.profiles.some((p) => p.id === next.activeProfileId)) {
      next.activeProfileId = this.profiles[0]?.id ?? this.settings.activeProfileId
    }
    this.settings = next
    this.saveSettings()
    return this.getSettings()
  }

  // ---- profiles -----------------------------------------------------------

  listProfiles(): Profile[] {
    return clone(this.profiles)
  }

  createProfile(input: { name: string; avatar?: string; background?: string; kids?: boolean }): Profile {
    const name = String(input.name || '').trim().slice(0, 28) || 'Profile'
    const idx = this.profiles.length
    const avatar = sanitizeProfileAvatar(input.avatar, artAvatar(idx))
    const background = sanitizeProfileBackground(input.background) ?? artBackground(idx)
    const profile: Profile = {
      id: `p_${randomBytes(5).toString('hex')}`,
      name,
      avatar,
      background,
      kids: Boolean(input.kids),
      createdAt: Date.now()
    }
    this.profiles.push(profile)
    this.data[profile.id] = emptyProfileData()
    this.saveProfiles()
    this.saveData()
    return clone(profile)
  }

  updateProfile(
    id: string,
    patch: Partial<Pick<Profile, 'name' | 'avatar' | 'background' | 'kids'>>
  ): Profile[] {
    const p = this.profiles.find((x) => x.id === id)
    if (!p) throw new Error('Profile not found')
    if (typeof patch.name === 'string' && patch.name.trim()) p.name = patch.name.trim().slice(0, 28)
    if (typeof patch.avatar === 'string') p.avatar = sanitizeProfileAvatar(patch.avatar, p.avatar)
    if (typeof patch.background === 'string') {
      const bg = sanitizeProfileBackground(patch.background)
      if (bg) p.background = bg
    } else if (patch.background === undefined && 'background' in patch) {
      delete p.background
    }
    if (typeof patch.kids === 'boolean') p.kids = patch.kids
    this.saveProfiles()
    return this.listProfiles()
  }

  removeProfile(id: string): Profile[] {
    if (this.profiles.length <= 1) throw new Error('At least one profile is required')
    const idx = this.profiles.findIndex((p) => p.id === id)
    if (idx < 0) throw new Error('Profile not found')
    this.profiles.splice(idx, 1)
    delete this.data[id]
    if (this.settings.activeProfileId === id) {
      this.settings.activeProfileId = this.profiles[0].id
      this.saveSettings()
    }
    this.saveProfiles()
    this.saveData()
    return this.listProfiles()
  }

  // ---- library / progress / history --------------------------------------

  private bucket(profileId: string): ProfileData {
    if (!this.data[profileId]) this.data[profileId] = emptyProfileData()
    return this.data[profileId]
  }

  getProfileData(profileId: string): ProfileData {
    return clone(this.bucket(profileId))
  }

  toggleLibrary(
    profileId: string,
    entry: Omit<LibraryEntry, 'addedAt'>
  ): ProfileData {
    const b = this.bucket(profileId)
    const idx = b.library.findIndex((e) => e.id === entry.id)
    if (idx >= 0) b.library.splice(idx, 1)
    else b.library.unshift({ ...entry, addedAt: Date.now() })
    this.saveData()
    return clone(b)
  }

  removeLibrary(profileId: string, id: string): ProfileData {
    const b = this.bucket(profileId)
    b.library = b.library.filter((e) => e.id !== id)
    this.saveData()
    return clone(b)
  }

  clearLibrary(profileId: string): ProfileData {
    const b = this.bucket(profileId)
    b.library = []
    this.saveData()
    return clone(b)
  }

  saveProgress(
    profileId: string,
    entry: Omit<ProgressEntry, 'updatedAt' | 'id'> & { id?: string }
  ): ProfileData {
    const b = this.bucket(profileId)
    const id = entry.id || progressKey(entry.providerId, entry.url, entry.episodeIndex)
    const next: ProgressEntry = {
      id,
      providerId: entry.providerId,
      providerName: entry.providerName,
      title: entry.title,
      url: entry.url,
      cover: entry.cover,
      type: entry.type,
      episodeIndex: entry.episodeIndex,
      episodeNumber: entry.episodeNumber,
      episodeTitle: entry.episodeTitle,
      season: entry.season,
      positionSec: Math.max(0, entry.positionSec || 0),
      durationSec: Math.max(0, entry.durationSec || 0),
      updatedAt: Date.now(),
      completed: Boolean(entry.completed)
    }
    const idx = b.progress.findIndex((e) => e.id === id)
    if (idx >= 0) b.progress.splice(idx, 1)
    b.progress.unshift(next)
    if (b.progress.length > 120) b.progress.length = 120
    this.saveData()
    return clone(b)
  }

  removeProgress(profileId: string, id: string): ProfileData {
    const b = this.bucket(profileId)
    b.progress = b.progress.filter((e) => e.id !== id)
    this.saveData()
    return clone(b)
  }

  markProgressCompleted(profileId: string, id: string): ProfileData {
    const b = this.bucket(profileId)
    const p = b.progress.find((e) => e.id === id)
    if (p) {
      p.completed = true
      p.positionSec = p.durationSec
      p.updatedAt = Date.now()
      this.saveData()
    }
    return clone(b)
  }

  clearProgress(profileId: string): ProfileData {
    const b = this.bucket(profileId)
    b.progress = []
    this.saveData()
    return clone(b)
  }

  addHistory(profileId: string, entry: Omit<HistoryEntry, 'watchedAt' | 'id'> & { id?: string }): ProfileData {
    const b = this.bucket(profileId)
    const id = entry.id || historyKey(entry.providerId, entry.url, entry.episodeNumber)
    const next: HistoryEntry = { ...entry, id, watchedAt: Date.now() }
    b.history = b.history.filter((e) => e.id !== id)
    b.history.unshift(next)
    if (b.history.length > 200) b.history.length = 200
    this.saveData()
    return clone(b)
  }

  removeHistory(profileId: string, id: string): ProfileData {
    const b = this.bucket(profileId)
    b.history = b.history.filter((e) => e.id !== id)
    this.saveData()
    return clone(b)
  }

  clearHistory(profileId: string): ProfileData {
    const b = this.bucket(profileId)
    b.history = []
    this.saveData()
    return clone(b)
  }

  // ---- backup -------------------------------------------------------------

  exportBackup(): BackupFile {
    return {
      app: 'MOVEXA',
      version: 1,
      exportedAt: Date.now(),
      settings: this.getSettings(),
      profiles: this.listProfiles(),
      data: clone(this.data)
    }
  }

  importBackup(backup: BackupFile): void {
    if (!backup || typeof backup !== 'object' || backup.app !== 'MOVEXA' || !Array.isArray(backup.profiles)) {
      throw new Error('This file is not a MOVEXA backup.')
    }
    const profiles = backup.profiles
      .filter((p) => this.isValidProfile(p))
      .map((p, i) => ({
        id: p.id,
        name: String(p.name || 'Profile').slice(0, 28),
        avatar: sanitizeProfileAvatar(p.avatar, artAvatar(i)),
        background: sanitizeProfileBackground(p.background) ?? artBackground(i),
        kids: Boolean(p.kids),
        createdAt: asNumber(p.createdAt, Date.now())
      }))
    if (profiles.length === 0) throw new Error('Backup contains no profiles.')
    this.profiles = profiles
    this.data = {}
    for (const p of this.profiles) {
      this.data[p.id] = this.sanitizeProfileData(backup.data?.[p.id])
    }
    const incomingSettings = sanitizeSettings({ ...(backup.settings || {}), onboardingDone: true })
    this.settings = incomingSettings
    if (!this.profiles.some((p) => p.id === this.settings.activeProfileId)) {
      this.settings.activeProfileId = this.profiles[0].id
    }
    this.saveProfiles()
    this.saveData()
    this.saveSettings()
  }
}
