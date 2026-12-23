import { create } from 'zustand'

export interface PlayerTarget {
  providerId: string
  providerName?: string
  mediaUrl: string
  title: string
  cover?: string
  type?: string
  episodeIndex: number
  startAt?: number
  /** Timestamp that uniquely identifies one "open" action. */
  openedAt?: number
}

interface PlayerStore {
  target: PlayerTarget | null
  open: (target: PlayerTarget) => void
  close: () => void
  updateTarget: (patch: Partial<PlayerTarget>) => void
}

export const usePlayer = create<PlayerStore>((set, get) => ({
  open: (target) => set({ target: { ...target, openedAt: Date.now() } }),
  target: null,
  close: () => set({ target: null }),
  updateTarget: (patch) => {
    const t = get().target
    if (t) set({ target: { ...t, ...patch, openedAt: t.openedAt } })
  }
}))
