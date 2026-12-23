import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CircleAlert,
  Clock,
  Clapperboard,
  Loader2,
  Radio,
  Search as SearchIcon,
  Sparkles,
  X
} from 'lucide-react'
import type { MediaItem } from '@shared/types'
import { useApp } from '../store/app'
import { providerReferer } from '../lib/img'
import { PosterCard } from '../components/PosterCard'
import { EmptyState } from '../components/EmptyState'
import { SkeletonGrid } from '../components/Skeletons'

const RECENT_KEY = 'movexa:recent-searches:v1'
const SUGGESTIONS = ['one', 'love', 'solo', 'hero', 'moon', 'blue', 'demon', 'star']

const GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Comedy',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Music',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Thriller',
  'TV Movie',
  'War',
  'Western'
]

const GENRE_GRADIENTS = [
  'linear-gradient(150deg, #3b2467 0%, #1b1435 60%, #0a0714 100%)',
  'linear-gradient(150deg, #123a4a 0%, #0c2130 60%, #05080d 100%)',
  'linear-gradient(150deg, #4a1a2c 0%, #24101b 60%, #0a0508 100%)',
  'linear-gradient(150deg, #163d2f 0%, #0d241d 60%, #050a08 100%)',
  'linear-gradient(150deg, #4a3417 0%, #281d0d 60%, #0a0704 100%)',
  'linear-gradient(150deg, #23244f 0%, #15162f 60%, #06060c 100%)',
  'linear-gradient(150deg, #4a1d3a 0%, #291023 60%, #0a0508 100%)',
  'linear-gradient(150deg, #23303d 0%, #141d26 60%, #06080a 100%)'
]

function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string').slice(0, 8)
  } catch {
    return []
  }
}

function saveRecent(list: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)))
  } catch {
    /* ignore */
  }
}

interface ProviderSearchState {
  status: 'loading' | 'done' | 'error'
  items: MediaItem[]
  error?: string
  ms?: number
}

export function Search(): React.JSX.Element {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') || '').trim()
  const browse = params.get('browse') || ''
  const [input, setInput] = useState(q)
  const [selected, setSelected] = useState<string>('all')
  const [nonce, setNonce] = useState(0)
  const [states, setStates] = useState<Record<string, ProviderSearchState>>({})
  const [recent, setRecent] = useState<string[]>(() => loadRecent())
  const inputRef = useRef<HTMLInputElement>(null)

  const installed = useApp((s) => s.installed)
  const settings = useApp((s) => s.settings)

  const enabled = useMemo(
    () => installed.filter((p) => p.enabled !== false && (settings.showNsfw || !p.nsfw)),
    [installed, settings.showNsfw]
  )
  const enabledKey = useMemo(() => enabled.map((p) => p.id).join('|'), [enabled])

  const domainById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const p of installed) map[p.id] = p.domain
    return map
  }, [installed])
  const refererFor = (providerId: string): string | undefined => providerReferer(domainById[providerId])

  // Focus behaviour + external focus requests (Home top bar / Ctrl+K).
  useEffect(() => {
    const focus = (): void => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.select()
    }
    const t = setTimeout(focus, 60)
    window.addEventListener('movexa:focus-search', focus)
    return () => {
      clearTimeout(t)
      window.removeEventListener('movexa:focus-search', focus)
    }
  }, [])

  useEffect(() => {
    if (q !== input.trim()) setInput(q)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  useEffect(() => {
    if (selected !== 'all' && !enabled.some((p) => p.id === selected)) setSelected('all')
  }, [enabled, selected])

  // Debounced query -> URL.
  useEffect(() => {
    const next = input.trim()
    if (next === q) return
    const t = setTimeout(() => {
      setParams(next ? { q: next } : {}, { replace: true })
    }, 460)
    return () => clearTimeout(t)
  }, [input, q, setParams])

  const pushRecent = (term: string): void => {
    const clean = term.trim()
    if (!clean) return
    setRecent((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8)
      saveRecent(next)
      return next
    })
  }

  // Run searches across providers.
  useEffect(() => {
    if (!q || enabled.length === 0) {
      setStates({})
      return
    }
    const targets = enabled.filter((p) => selected === 'all' || p.id === selected)
    if (targets.length === 0) {
      setStates({})
      return
    }
    let alive = true
    const initial: Record<string, ProviderSearchState> = {}
    for (const p of targets) initial[p.id] = { status: 'loading', items: [] }
    setStates(initial)
    let foundAny = false
    let settled = 0
    for (const p of targets) {
      const started = performance.now()
      window.movexa.sources
        .search(p.id, q)
        .then((items) => {
          if (!alive) return
          foundAny = foundAny || items.length > 0
          setStates((prev) => ({
            ...prev,
            [p.id]: { status: 'done', items, ms: Math.round(performance.now() - started) }
          }))
        })
        .catch((err) => {
          if (!alive) return
          setStates((prev) => ({
            ...prev,
            [p.id]: {
              status: 'error',
              items: [],
              error: err instanceof Error ? err.message : String(err),
              ms: Math.round(performance.now() - started)
            }
          }))
        })
        .finally(() => {
          if (!alive) return
          settled += 1
          if (settled === targets.length && foundAny && q.length >= 2) pushRecent(q)
        })
    }
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, enabledKey, selected, nonce])

  const targets = enabled.filter((p) => selected === 'all' || p.id === selected)
  const searching = targets.some((p) => states[p.id]?.status === 'loading')
  const settledAll = targets.length > 0 && targets.every((p) => states[p.id] && states[p.id].status !== 'loading')

  const merged = useMemo(() => {
    const lists = targets.map((p) => states[p.id]?.items ?? []).filter((l) => l.length > 0)
    const out: MediaItem[] = []
    const seen = new Set<string>()
    let i = 0
    while (out.length < 300) {
      let added = false
      for (const list of lists) {
        if (i < list.length) {
          const item = list[i]
          if (!seen.has(item.key)) {
            seen.add(item.key)
            out.push(item)
          }
          added = true
        }
      }
      if (!added) break
      i += 1
    }
    return out
  }, [states, enabledKey, selected])

  const errors = targets
    .map((p) => ({ provider: p, error: states[p.id]?.status === 'error' ? states[p.id].error || 'Search failed' : null }))
    .filter((x): x is { provider: (typeof enabled)[number]; error: string } => Boolean(x.error))

  const submitNow = (term?: string): void => {
    const value = (term ?? input).trim()
    if (term !== undefined) setInput(value)
    setParams(value ? { q: value } : {}, { replace: true })
    if (value) pushRecent(value)
    inputRef.current?.focus()
  }

  const clearSearch = (): void => {
    setInput('')
    setParams({}, { replace: true })
    inputRef.current?.focus()
  }

  const totalFor = (id: string): string => {
    const st = states[id]
    if (!st) return ''
    if (st.status === 'loading') return 'searching…'
    if (st.status === 'error') return 'failed'
    return `${st.items.length} result${st.items.length === 1 ? '' : 's'}`
  }

  return (
    <div className="screen search-screen">
      <div className="search-head">
        <button className="search-back" onClick={() => navigate(-1)} title="Back" aria-label="Back">
          <ArrowLeft size={20} />
        </button>
        <div className="search-bar">
          <SearchIcon size={20} className="search-bar-icon" />
          <input
            ref={inputRef}
            className="search-input"
            value={input}
            placeholder="Search anime, movies and series across your sources…"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submitNow()
              } else if (e.key === 'Escape') {
                if (input) {
                  setInput('')
                } else {
                  inputRef.current?.blur()
                }
              }
            }}
          />
          {searching ? (
            <span className="search-bar-status">
              <Loader2 size={18} className="spin" />
            </span>
          ) : (
            input && (
              <button className="icon-btn search-clear" onClick={clearSearch} title="Clear search">
                <X size={17} />
              </button>
            )
          )}
        </div>
      </div>

      {enabled.length > 0 && (
        <div className="search-filters">
          <button
            className={`filter-chip ${selected === 'all' ? 'active' : ''}`}
            onClick={() => setSelected('all')}
          >
            All sources
            <span className="filter-chip-count">{enabled.length}</span>
          </button>
          {enabled.map((p) => (
            <button
              key={p.id}
              className={`filter-chip ${selected === p.id ? 'active' : ''}`}
              onClick={() => setSelected(p.id)}
            >
              {p.name}
              {q && states[p.id] && <span className={`filter-chip-dot ${states[p.id].status}`} />}
            </button>
          ))}
        </div>
      )}

      {enabled.length === 0 ? (
        <EmptyState
          icon={Radio}
          title="No sources to search yet"
          description="MOVEXA searches the providers you install. Add a source from the official manifest (or your own repository) to start finding titles."
        >
          <button className="btn btn-primary" onClick={() => navigate('/sources')}>
            Open Sources
          </button>
        </EmptyState>
      ) : !q && browse === 'genres' ? (
        <div className="search-landing">
          <section className="search-block">
            <div className="search-block-head">
              <Clapperboard size={16} />
              <h2>Browse by genre</h2>
              <button className="link-btn" onClick={() => setParams({}, { replace: true })}>
                Back to search
              </button>
            </div>
            <div className="genre-grid">
              {GENRES.map((g, i) => (
                <button
                  key={g}
                  className="genre-tile"
                  style={{ background: GENRE_GRADIENTS[i % GENRE_GRADIENTS.length] }}
                  onClick={() => submitNow(g)}
                >
                  <span className="genre-letter" aria-hidden="true">
                    {g.charAt(0)}
                  </span>
                  <span>{g}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="search-block">
            <div className="search-block-head">
              <Sparkles size={15} />
              <h2>Popular right now</h2>
            </div>
            <div className="chip-row">
              {SUGGESTIONS.map((term) => (
                <button key={term} className="term-chip" onClick={() => submitNow(term)}>
                  {term}
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : !q ? (
        <div className="search-landing">
          {recent.length > 0 && (
            <section className="search-block">
              <div className="search-block-head">
                <Clock size={15} />
                <h2>Recent searches</h2>
                <button
                  className="link-btn"
                  onClick={() => {
                    setRecent([])
                    saveRecent([])
                  }}
                >
                  Clear
                </button>
              </div>
              <div className="chip-row">
                {recent.map((term) => (
                  <button key={term} className="term-chip" onClick={() => submitNow(term)}>
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="search-block">
            <div className="search-block-head">
              <Sparkles size={15} />
              <h2>Try searching for</h2>
            </div>
            <div className="chip-row">
              {SUGGESTIONS.map((term) => (
                <button key={term} className="term-chip" onClick={() => submitNow(term)}>
                  {term}
                </button>
              ))}
            </div>
          </section>
          <section className="search-block">
            <div className="search-block-head">
              <Clapperboard size={15} />
              <h2>Popular genres</h2>
              <button
                className="link-btn"
                onClick={() => setParams({ browse: 'genres' }, { replace: true })}
              >
                See all
              </button>
            </div>
            <div className="chip-row">
              {GENRES.slice(0, 10).map((g) => (
                <button key={g} className="term-chip" onClick={() => submitNow(g)}>
                  {g}
                </button>
              ))}
            </div>
          </section>
          <div className="search-tip">
            <span className="kbd-hint">
              <kbd>Enter</kbd> search now
            </span>
            <span className="kbd-hint">
              <kbd>Esc</kbd> clear
            </span>
            <span className="kbd-hint">
              <kbd>Ctrl</kbd> + <kbd>K</kbd> jump here from anywhere
            </span>
          </div>
        </div>
      ) : (
        <div className="search-results">
          <div className="search-status">
            <div className="search-status-text">
              {searching
                ? `Searching ${targets.length} source${targets.length === 1 ? '' : 's'} for “${q}”…`
                : merged.length > 0
                  ? `${merged.length} result${merged.length === 1 ? '' : 's'} for “${q}”`
                  : settledAll
                    ? `No results for “${q}”`
                    : ''}
            </div>
            <div className="search-source-pills">
              {targets.map((p) => {
                const st = states[p.id]
                return (
                  <span
                    key={p.id}
                    className={`source-status-pill ${st?.status || 'loading'}`}
                    title={st?.error || ''}
                  >
                    {st?.status === 'loading' ? (
                      <Loader2 size={12} className="spin" />
                    ) : st?.status === 'error' ? (
                      <CircleAlert size={12} />
                    ) : (
                      <span className="dot" />
                    )}
                    {p.name}
                    <span className="source-status-count">{totalFor(p.id)}</span>
                  </span>
                )
              })}
            </div>
          </div>

          {errors.length > 0 && (
            <div className="notice notice-warn">
              <CircleAlert size={16} />
              <div className="notice-body">
                {errors.map((e) => (
                  <div key={e.provider.id}>
                    <b>{e.provider.name}</b>: {e.error}
                  </div>
                ))}
              </div>
              <button className="btn btn-glass btn-sm" onClick={() => setNonce((n) => n + 1)}>
                Retry
              </button>
            </div>
          )}

          {merged.length > 0 && (
            <div className="poster-grid">
              {merged.map((item, i) => (
                <PosterCard
                  key={item.key}
                  item={item}
                  referer={refererFor(item.providerId)}
                  showProvider
                  index={i}
                />
              ))}
            </div>
          )}

          {merged.length === 0 && searching && <SkeletonGrid cards={12} />}

          {merged.length === 0 && settledAll && (
            <EmptyState
              icon={SearchIcon}
              title={`No matches for “${q}”`}
              description="Check the spelling, try a shorter title, or switch the source filter to search everywhere."
            >
              <button className="btn btn-glass" onClick={() => setSelected('all')}>
                Search all sources
              </button>
              <button className="btn btn-primary" onClick={clearSearch}>
                New search
              </button>
            </EmptyState>
          )}
        </div>
      )}
    </div>
  )
}
