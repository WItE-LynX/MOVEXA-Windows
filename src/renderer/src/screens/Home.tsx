import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Calendar,
  CircleAlert,
  Download,
  Loader2,
  Radio,
  RefreshCw,
  Tag,
  X
} from 'lucide-react'
import type { HomePageResult, HomeRow, InstalledProvider, MediaItem } from '@shared/types'
import { typeLabel } from '@shared/util'
import { useApp, notifySourcesChanged } from '../store/app'
import { getHomeCache, invalidateHomeCache, setHomeCache } from '../lib/cache'
import { providerReferer } from '../lib/img'
import { STREAMING_SERVICES } from '../lib/assets'
import { HeroCarousel, type HeroSlide } from '../components/HeroCarousel'
import { Rail } from '../components/Rail'
import { SmartImage } from '../components/SmartImage'
import { EmptyState } from '../components/EmptyState'
import { SkeletonHero, SkeletonRail } from '../components/Skeletons'
import { BrandMark } from '../components/Logo'
import { HomeTopBar } from '../components/Shell'
import { ContinueCard } from '../components/ContinueCard'

export function Home(): React.JSX.Element {
  const navigate = useNavigate()
  const installed = useApp((s) => s.installed)
  const settings = useApp((s) => s.settings)
  const progress = useApp((s) => s.profileData.progress)
  const toast = useApp((s) => s.toast)
  const reloadInstalled = useApp((s) => s.reloadInstalled)
  const refreshRepo = useApp((s) => s.refreshRepo)
  const repo = useApp((s) => s.repo)

  const enabled = useMemo(
    () => installed.filter((p) => p.enabled !== false && (settings.showNsfw || !p.nsfw)),
    [installed, settings.showNsfw]
  )
  const enabledKey = useMemo(
    () => enabled.map((p) => `${p.id}:${p.updatedAt}:${p.enabled ? 1 : 0}`).join('|'),
    [enabled]
  )

  const [homeData, setHomeData] = useState<Record<string, HomePageResult>>(
    () => getHomeCache(enabledKey) ?? {}
  )
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set())
  const [nonce, setNonce] = useState(0)
  const keyRef = useRef(enabledKey)

  useEffect(() => {
    if (keyRef.current !== enabledKey) {
      keyRef.current = enabledKey
      setHomeData(getHomeCache(enabledKey) ?? {})
    }
    if (enabled.length === 0) {
      setHomeData({})
      setLoadingIds(new Set())
      return
    }
    const cached = getHomeCache(enabledKey)
    if (cached) {
      setHomeData(cached)
      setLoadingIds(new Set())
      return
    }
    let alive = true
    setLoadingIds(new Set(enabled.map((p) => p.id)))
    for (const p of enabled) {
      window.movexa.sources
        .home(p.id)
        .then((res) => {
          if (!alive) return
          setHomeData((prev) => {
            const next = { ...prev, [p.id]: res }
            setHomeCache(enabledKey, next)
            return next
          })
        })
        .catch((err) => {
          if (!alive) return
          setHomeData((prev) => ({
            ...prev,
            [p.id]: {
              providerId: p.id,
              rows: [],
              error: err instanceof Error ? err.message : String(err)
            }
          }))
        })
        .finally(() => {
          if (!alive) return
          setLoadingIds((prev) => {
            const next = new Set(prev)
            next.delete(p.id)
            return next
          })
        })
    }
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledKey, nonce])

  const refresh = useCallback(() => {
    invalidateHomeCache()
    setHomeData({})
    setNonce((n) => n + 1)
  }, [])

  const domainById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const p of installed) map[p.id] = p.domain
    return map
  }, [installed])
  const refererFor = useCallback(
    (providerId: string) => providerReferer(domainById[providerId]),
    [domainById]
  )

  const slides = useMemo<HeroSlide[]>(() => {
    const out: HeroSlide[] = []
    const seen = new Set<string>()
    const withCoverFirst = enabled.map((p) => ({
      provider: p,
      rows: (homeData[p.id]?.rows ?? []).filter((r) => r.items.some((i) => i.cover))
    }))
    for (let rowPass = 0; rowPass < 2 && out.length < 6; rowPass++) {
      for (const entry of withCoverFirst) {
        if (out.length >= 6) break
        const row = entry.rows[rowPass]
        if (!row) continue
        const candidates = row.items
          .filter((i) => i.cover)
          .slice(rowPass === 0 ? 0 : 1, rowPass === 0 ? 2 : 3)
        for (const item of candidates) {
          if (seen.has(item.key)) continue
          seen.add(item.key)
          out.push({ item, rowTitle: row.title })
          break
        }
      }
      if (out.length < 3 && rowPass === 1) {
        for (const entry of withCoverFirst) {
          const row = entry.rows[0]
          if (!row) continue
          for (const item of row.items.filter((i) => i.cover).slice(1, 3)) {
            if (seen.has(item.key)) continue
            seen.add(item.key)
            out.push({ item, rowTitle: row.title })
            if (out.length >= 5) break
          }
          if (out.length >= 5) break
        }
      }
    }
    return out
  }, [enabled, homeData])

  const continueList = useMemo(
    () =>
      progress
        .filter(
          (p) => !p.completed && p.durationSec > 0 && p.positionSec > 3 && p.positionSec < p.durationSec - 12
        )
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 12),
    [progress]
  )

  const errors = enabled
    .map((p) => ({ provider: p, error: homeData[p.id]?.error }))
    .filter((x): x is { provider: InstalledProvider; error: string } => Boolean(x.error))

  const anyLoading = loadingIds.size > 0
  const anyRows = enabled.some((p) => (homeData[p.id]?.rows.length ?? 0) > 0)

  return (
    <div className="screen home-screen">
      <HomeTopBar />

      {enabled.length === 0 ? (
        <div className="home-empty-wrap">
          <HomeSetup
            repo={repo}
            installed={installed}
            refreshRepo={refreshRepo}
            reloadInstalled={reloadInstalled}
            onOpenSources={() => navigate('/sources')}
            onInstalled={() => {
              notifySourcesChanged()
              refresh()
            }}
            toast={toast}
          />
        </div>
      ) : (
        <>
          {slides.length > 0 ? (
            <HeroCarousel slides={slides} refererFor={refererFor} />
          ) : anyLoading ? (
            <SkeletonHero />
          ) : (
            <div className="hero hero-blank" />
          )}

          <div className="home-body">
            {errors.length > 0 && (
              <div className="notice notice-warn home-notice">
                <CircleAlert size={17} />
                <div className="notice-body">
                  <strong>Some sources did not respond</strong>
                  <ul>
                    {errors.map((e) => (
                      <li key={e.provider.id}>
                        <b>{e.provider.name}</b>: {e.error}
                      </li>
                    ))}
                  </ul>
                </div>
                <button className="btn btn-glass btn-sm" onClick={refresh}>
                  <RefreshCw size={14} /> Retry
                </button>
              </div>
            )}

            <div className="quick-tiles">
              <button className="quick-tile quick-dark" onClick={() => navigate('/library?tab=continue')}>
                <Calendar size={20} />
                <span>Schedule &amp; lists</span>
              </button>
              <button className="quick-tile quick-accent" onClick={() => navigate('/search?browse=genres')}>
                <Tag size={20} />
                <span>Genres</span>
              </button>
            </div>

            {STREAMING_SERVICES.length > 0 && (
              <section className="stream-row">
                <div className="rail-head">
                  <h2 className="rail-title">Streaming services</h2>
                  <button className="rail-seeall" onClick={() => navigate('/sources')}>
                    See All
                  </button>
                </div>
                <div className="stream-scroller">
                  {STREAMING_SERVICES.map((s) => (
                    <button
                      key={s.slug}
                      className="stream-tile"
                      onClick={() => navigate('/sources')}
                      title={`${s.name} · manage sources`}
                    >
                      <span className={`stream-logo tone-${s.tone}`}>
                        <img src={s.logoUrl} alt={s.name} draggable={false} />
                      </span>
                      <span className="stream-name">{s.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {continueList.length > 0 && (
              <section className="rail continue-rail">
                <div className="rail-head">
                  <h2 className="rail-title">Continue watching</h2>
                  <Link to="/library?tab=continue" className="rail-seeall">
                    See All
                  </Link>
                </div>
                <div className="continue-scroller">
                  {continueList.map((entry) => (
                    <ContinueCard key={entry.id} entry={entry} referer={refererFor(entry.providerId)} />
                  ))}
                </div>
              </section>
            )}

            {enabled.map((provider) => {
              const result = homeData[provider.id]
              const rows = result?.rows ?? []
              const loading = loadingIds.has(provider.id)
              if (!result && !loading) return null
              if (rows.length === 0 && !loading) return null
              return (
                <div className="shelf" key={provider.id}>
                  <div className="shelf-provider">
                    <span className="shelf-provider-icon">
                      <SmartImage
                        src={provider.iconUrl || undefined}
                        alt={provider.name}
                        fallbackLabel={provider.name}
                        fallbackMode="icon"
                      />
                    </span>
                    <div className="shelf-provider-text">
                      <div className="shelf-provider-name">{provider.name}</div>
                      <div className="shelf-provider-meta">
                        {[typeLabel(provider.type), provider.lang?.toUpperCase(), provider.domain]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>
                  {loading && rows.length === 0 && <SkeletonRail />}
                  {rows.map((row) => (
                    <ProviderRow key={row.id} row={row} provider={provider} refererFor={refererFor} />
                  ))}
                </div>
              )
            })}

            {!anyRows && anyLoading && (
              <>
                <SkeletonRail />
                <SkeletonRail />
              </>
            )}

            {!anyRows && !anyLoading && errors.length === 0 && (
              <EmptyState
                icon={Radio}
                title="No feeds came back"
                description={`${enabled[0]?.name || 'The source'} responded, but its home feed was empty. Try refreshing, or search instead.`}
              >
                <button className="btn btn-primary" onClick={refresh}>
                  <RefreshCw size={16} /> Refresh feeds
                </button>
                <Link className="btn btn-glass" to="/search">
                  Search titles <ArrowRight size={16} />
                </Link>
              </EmptyState>
            )}

            <div className="home-footer">
              <span>MOVEXA for Windows · providers run sandboxed and unmodified</span>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Provider row with pagination via getHomePage
// ---------------------------------------------------------------------------

function ProviderRow({
  row,
  provider,
  refererFor
}: {
  row: HomeRow
  provider: InstalledProvider
  refererFor: (providerId: string) => string | undefined
}): React.JSX.Element {
  const [page, setPage] = useState(1)

  useEffect(() => {
    setPage(1)
  }, [row.items])

  const loadMore = async (): Promise<MediaItem[]> => {
    const next = await window.movexa.sources.homePage(provider.id, row.rowId, page + 1)
    if (next.length > 0) setPage((p) => p + 1)
    return next
  }

  return (
    <Rail
      title={row.title}
      items={row.items}
      refererFor={refererFor}
      paged={row.paged}
      resetKey={`${row.id}:${provider.updatedAt}:${row.items.length}`}
      onLoadMore={row.paged ? loadMore : undefined}
    />
  )
}

// ---------------------------------------------------------------------------
// Empty-state setup card (no sources installed)
// ---------------------------------------------------------------------------

function HomeSetup({
  repo,
  installed,
  refreshRepo,
  reloadInstalled,
  onOpenSources,
  onInstalled,
  toast
}: {
  repo: ReturnType<typeof useApp.getState>['repo']
  installed: InstalledProvider[]
  refreshRepo: (refresh?: boolean) => Promise<unknown>
  reloadInstalled: () => Promise<InstalledProvider[]>
  onOpenSources: () => void
  onInstalled: () => void
  toast: (message: string, tone?: 'info' | 'success' | 'error') => void
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const [current, setCurrent] = useState('')
  const [errors, setErrors] = useState<string[]>([])

  const quickInstall = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setErrors([])
    try {
      let r = repo
      if (!r?.manifest) r = (await refreshRepo(true)) as typeof repo
      const sources = (r?.manifest?.sources ?? []).filter((s) => !s.nsfw)
      if (sources.length === 0) {
        toast(r?.error || 'No providers available from the repository.', 'error')
        setBusy(false)
        return
      }
      const have = new Set(installed.map((p) => p.id))
      for (const src of sources) {
        if (have.has(src.id)) continue
        setCurrent(src.name)
        try {
          await window.movexa.sources.install(src.id)
        } catch (err) {
          setErrors((e) => [...e, `${src.name}: ${err instanceof Error ? err.message : String(err)}`])
        }
      }
      await reloadInstalled()
      onInstalled()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Install failed', 'error')
    } finally {
      setCurrent('')
      setBusy(false)
    }
  }

  return (
    <div className="setup-card">
      <div className="setup-orb setup-orb-a" />
      <div className="setup-orb setup-orb-b" />
      <div className="setup-art">
        <BrandMark size={94} />
      </div>
      <div className="setup-body">
        <span className="eyebrow">
          <Radio size={14} /> No sources yet
        </span>
        <h2 className="setup-title">Bring your own sources.</h2>
        <p className="setup-desc">
          MOVEXA does not bundle any providers. Connect the official <strong>MOVEXA-PROVIDERS</strong>{' '}
          manifest and MOVEXA will checksum-verify and install each provider — or point Sources at a
          repository you trust.
        </p>
        {busy && (
          <div className="setup-progress">
            <Loader2 size={15} className="spin" />
            <span>Installing {current || '…'}…</span>
          </div>
        )}
        {errors.length > 0 && (
          <div className="setup-errors">
            {errors.map((e, i) => (
              <div key={i}>
                <CircleAlert size={14} /> {e}
              </div>
            ))}
          </div>
        )}
        <div className="setup-actions">
          <button className="btn btn-primary btn-lg" onClick={() => void quickInstall()} disabled={busy}>
            {busy ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
            {busy ? 'Installing…' : 'Install official sources'}
          </button>
          <button className="btn btn-secondary btn-lg" onClick={onOpenSources}>
            Open Sources <ArrowRight size={18} />
          </button>
        </div>
        <div className="setup-note">
          <Radio size={13} /> Official manifest · raw.githubusercontent.com/WItE-LynX/movexa-providers
        </div>
      </div>
    </div>
  )
}
