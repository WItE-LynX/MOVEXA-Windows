import { useEffect, useMemo, useRef, useState } from 'react'
import type { MetadataEnrichInput, TitleMetadata } from '@shared/types'

// Renderer-side memo so Detail/Hero/Home do not re-ask IPC on every mount.
const memo = new Map<string, TitleMetadata | null>()
const inflight = new Map<string, Promise<TitleMetadata | null>>()
const MEMO_LIMIT = 400

export function metadataKey(input: MetadataEnrichInput): string {
  return [
    input.providerId || '',
    (input.title || '').trim().toLowerCase(),
    (input.type || '').trim().toLowerCase(),
    input.year ? String(input.year) : ''
  ].join('|')
}

export function peekMetadata(input: MetadataEnrichInput): TitleMetadata | null | undefined {
  const key = metadataKey(input)
  return memo.has(key) ? memo.get(key) : undefined
}

export function fetchMetadata(input: MetadataEnrichInput): Promise<TitleMetadata | null> {
  const key = metadataKey(input)
  const hit = memo.get(key)
  if (hit !== undefined) return Promise.resolve(hit)
  const pending = inflight.get(key)
  if (pending) return pending
  const task = window.movexa.metadata
    .enrich(input)
    .then((meta) => {
      const value = meta ?? null
      if (memo.size >= MEMO_LIMIT) {
        const first = memo.keys().next().value
        if (first) memo.delete(first)
      }
      memo.set(key, value)
      return value
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(key)
    })
  inflight.set(key, task)
  return task
}

export function clearMetadataMemo(): void {
  memo.clear()
  inflight.clear()
}

// AniKoto and friends ship an SEO blurb instead of a real synopsis
// ("Best servers to watch X online, you can also download X for FREE!").
const PROVIDER_FLUFF = /best servers? to watch|you can also download|for free!?\b|watch .+ online (for )?free/i

export function isProviderFluff(text: string): boolean {
  return PROVIDER_FLUFF.test(text)
}

/** Resolves optional TMDB / AniList metadata for a provider title. Never throws; null when unavailable. */
export function useMetadata(input: MetadataEnrichInput | null | undefined): TitleMetadata | null {
  const safeInput = useMemo<MetadataEnrichInput | null>(() => {
    if (!input || !input.title || !input.title.trim()) return null
    return input
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input?.providerId, input?.providerName, input?.type, input?.title, input?.year, input?.url])

  const key = safeInput ? metadataKey(safeInput) : ''
  const inputRef = useRef<MetadataEnrichInput | null>(safeInput)
  inputRef.current = safeInput

  const [state, setState] = useState<{ key: string; value: TitleMetadata | null }>(() => ({
    key,
    value: safeInput ? (memo.get(key) ?? null) : null
  }))

  useEffect(() => {
    const current = inputRef.current
    if (!current || !key) return
    if (memo.has(key)) {
      const cached = memo.get(key) ?? null
      setState((prev) => (prev.key === key && prev.value === cached ? prev : { key, value: cached }))
      return
    }
    let alive = true
    setState((prev) => (prev.key === key ? prev : { key, value: null }))
    void fetchMetadata(current).then((value) => {
      if (!alive) return
      setState((prev) => (prev.key === key && prev.value === value ? prev : { key, value }))
    })
    return () => {
      alive = false
    }
  }, [key])

  if (!safeInput) return null
  if (state.key === key) return state.value
  return memo.get(key) ?? null
}
