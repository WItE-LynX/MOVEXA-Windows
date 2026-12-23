import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Loader2, Plus } from 'lucide-react'
import type { MediaItem } from '@shared/types'
import { PosterCard } from './PosterCard'

interface RailProps {
  title: string
  subtitle?: string
  icon?: ReactNode
  items: MediaItem[]
  refererFor: (providerId: string) => string | undefined
  showProvider?: boolean
  leading?: ReactNode
  /** When provided, a trailing "load more" tile appends the next page. */
  onLoadMore?: () => Promise<MediaItem[]>
  resetKey?: string
  paged?: boolean
}

export function Rail({
  title,
  subtitle,
  items,
  refererFor,
  showProvider = false,
  leading,
  onLoadMore,
  resetKey = '',
  paged = false
}: RailProps): React.JSX.Element {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)
  const [extra, setExtra] = useState<MediaItem[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const [ended, setEnded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    setExtra([])
    setEnded(false)
    setLoadError(null)
    setLoadingMore(false)
  }, [resetKey])

  const updateArrows = useCallback(() => {
    const el = scrollerRef.current
    if (!el) return
    setCanLeft(el.scrollLeft > 8)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8)
  }, [])

  useEffect(() => {
    updateArrows()
    const el = scrollerRef.current
    if (!el) return
    const ro = new ResizeObserver(updateArrows)
    ro.observe(el)
    return () => ro.disconnect()
  }, [updateArrows, items.length, extra.length, leading])

  const scrollBy = (dir: number): void => {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({ left: dir * Math.max(360, el.clientWidth * 0.8), behavior: 'smooth' })
  }

  const loadMore = async (): Promise<void> => {
    if (!onLoadMore || loadingMore || ended) return
    setLoadingMore(true)
    setLoadError(null)
    try {
      const next = await onLoadMore()
      if (!next || next.length === 0) {
        setEnded(true)
      } else {
        setExtra((prev) => {
          const seen = new Set([...items, ...prev].map((i) => i.key))
          const fresh = next.filter((i) => !seen.has(i.key))
          return fresh.length ? [...prev, ...fresh] : prev
        })
        if (next.length < 4) setEnded(true)
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load more')
    } finally {
      setLoadingMore(false)
    }
  }

  const all = extra.length ? [...items, ...extra] : items
  const showLoadTile = Boolean(onLoadMore && paged !== false && !ended)
  const showSeeAll = Boolean(onLoadMore && !ended)

  return (
    <section className="rail">
      <div className="rail-head">
        <div className="rail-title-wrap">
          <h2 className="rail-title">{title}</h2>
          {subtitle && <span className="rail-subtitle">{subtitle}</span>}
        </div>
        <div className="rail-head-right">
          {showSeeAll && (
            <button className="rail-seeall" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'See All'}
            </button>
          )}
          <div className="rail-arrows">
            <button
              className="icon-btn rail-arrow"
              onClick={() => scrollBy(-1)}
              disabled={!canLeft}
              aria-label={`Scroll ${title} left`}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              className="icon-btn rail-arrow"
              onClick={() => scrollBy(1)}
              disabled={!canRight}
              aria-label={`Scroll ${title} right`}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      <div className="rail-body">
        <div className="rail-scroller" ref={scrollerRef} onScroll={updateArrows}>
          {leading}
          {all.map((item, i) => (
            <PosterCard
              key={item.key}
              item={item}
              referer={refererFor(item.providerId)}
              showProvider={showProvider}
              index={i}
            />
          ))}
          {showLoadTile && (
            <button className="rail-more" onClick={() => void loadMore()} disabled={loadingMore}>
              <span className="rail-more-icon">
                {loadingMore ? <Loader2 size={22} className="spin" /> : <Plus size={22} />}
              </span>
              <span className="rail-more-label">
                {loadError ? 'Retry' : loadingMore ? 'Loading…' : 'Load more'}
              </span>
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
