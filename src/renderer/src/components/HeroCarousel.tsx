import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Info, Play, Star } from 'lucide-react'
import type { MediaDetail, MediaItem, TitleMetadata } from '@shared/types'
import { typeLabel } from '@shared/util'
import { useApp } from '../store/app'
import { getCachedDetail, putCachedDetail } from '../lib/cache'
import { imgUrl } from '../lib/img'
import { isProviderFluff, useMetadata } from '../lib/metadata'
import { BrandMark } from './Logo'
import { posterLink } from './PosterCard'

export interface HeroSlide {
  item: MediaItem
  rowTitle: string
}

interface HeroCarouselProps {
  slides: HeroSlide[]
  refererFor: (providerId: string) => string | undefined
}

const ADVANCE_MS = 9000
const TICK_MS = 100

function metaFor(item: MediaItem, detail: MediaDetail | null, meta: TitleMetadata | null): string[] {
  const out: string[] = []
  const year = detail?.year || meta?.year
  if (year) out.push(String(year))
  if (meta?.runtime) {
    out.push(
      meta.runtime >= 60
        ? `${Math.floor(meta.runtime / 60)}h${meta.runtime % 60 ? ` ${meta.runtime % 60}m` : ''}`
        : `${meta.runtime}m`
    )
  }
  if (detail && detail.episodes.length > 0) {
    out.push(detail.episodes.length === 1 ? 'Film' : `${detail.episodes.length} episodes`)
  } else if (meta?.seasons) {
    out.push(`${meta.seasons} season${meta.seasons === 1 ? '' : 's'}`)
  } else if (meta?.episodes) {
    out.push(`${meta.episodes} episode${meta.episodes === 1 ? '' : 's'}`)
  } else if (meta?.format) {
    out.push(meta.format)
  } else if (detail?.type || item.type) {
    out.push(typeLabel(detail?.type || item.type || ''))
  }
  if (meta?.genres?.length) {
    out.push(...meta.genres.slice(0, 3))
  } else if (!detail && !meta && item.quality) {
    out.push(item.quality.toUpperCase())
  }
  return out.slice(0, 6)
}

function kindLabel(detail: MediaDetail | null, meta: TitleMetadata | null, item: MediaItem): string {
  // Keep the kicker consistent with the meta row: a title the provider lists as a
  // single episode is presented as a Film even when the metadata source calls it a TV series.
  if (detail && detail.episodes.length === 1) return 'Film'
  const raw = `${detail?.type || ''} ${meta?.format || ''} ${item.type || ''}`.toLowerCase()
  if (/\b(movie|film)\b/.test(raw)) return 'Film'
  if (/\b(tv|series|anime|ona|ova|special)\b/.test(raw)) return 'Series'
  return 'Featured'
}

/** Netflix-leaning cinematic hero: full-bleed backdrop, left-aligned logo/title, meta, synopsis and Play / More Info. */
export function HeroCarousel({ slides, refererFor }: HeroCarouselProps): React.JSX.Element | null {
  const [index, setIndex] = useState(0)
  const [tick, setTick] = useState(0)
  const [hovered, setHovered] = useState(false)
  const [details, setDetails] = useState<Record<string, MediaDetail | null>>({})
  const [logoFailed, setLogoFailed] = useState('')
  const reduceMotion = useApp((s) => s.settings.reduceMotion)
  const fetchedRef = useRef<Set<string>>(new Set())

  const slideKeys = useMemo(() => slides.map((s) => s.item.key).join('|'), [slides])

  useEffect(() => {
    setIndex(0)
    setTick(0)
  }, [slideKeys])

  useEffect(() => {
    if (index >= slides.length) setIndex(0)
  }, [slides.length, index])

  const slide = slides[index] ?? slides[0]
  const referer = slide ? refererFor(slide.item.providerId) : undefined

  // Lazy detail lookup for the active slide (year, type, episode count).
  useEffect(() => {
    if (!slide) return
    const item = slide.item
    const key = item.key
    const cached = getCachedDetail(item.providerId, item.url)
    if (cached) {
      setDetails((prev) => (prev[key] === cached ? prev : { ...prev, [key]: cached }))
      return
    }
    if (fetchedRef.current.has(key)) return
    fetchedRef.current.add(key)
    let alive = true
    void window.movexa.sources
      .detail(item.providerId, item.url)
      .then((detail) => {
        putCachedDetail(detail)
        if (alive) setDetails((prev) => ({ ...prev, [key]: detail }))
      })
      .catch(() => {
        if (alive) setDetails((prev) => (key in prev ? prev : { ...prev, [key]: null }))
      })
    return () => {
      alive = false
    }
  }, [slide])

  const count = slides.length
  useEffect(() => {
    if (count <= 1 || hovered || reduceMotion) return
    const t = setInterval(() => {
      if (document.hidden) return
      setTick((v) => v + 1)
    }, TICK_MS)
    return () => clearInterval(t)
  }, [count, hovered, reduceMotion])

  useEffect(() => {
    if (count <= 1) return
    if (tick * TICK_MS >= ADVANCE_MS) {
      setIndex((i) => (i + 1) % count)
      setTick(0)
    }
  }, [tick, count])

  const activeDetail = slide ? (details[slide.item.key] ?? null) : null
  const metaInput = slide
    ? {
        providerId: slide.item.providerId,
        providerName: slide.item.providerName,
        type: activeDetail?.type || slide.item.type,
        title: slide.item.title,
        year: activeDetail?.year,
        url: slide.item.url
      }
    : null
  const titleMeta = useMetadata(metaInput)

  if (!slide) return null
  const item = slide.item
  const detail = activeDetail
  const progressPct =
    count > 1 && !reduceMotion ? Math.min(100, ((tick * TICK_MS) / ADVANCE_MS) * 100) : 0
  const meta = metaFor(item, detail, titleMeta)
  const score = titleMeta?.score ?? item.score
  const bgSrc = titleMeta?.backdrop
    ? imgUrl(titleMeta.backdrop)
    : item.cover
      ? imgUrl(item.cover, referer)
      : ''
  const showLogo = Boolean(titleMeta?.logo) && logoFailed !== titleMeta?.logo
  const providerDesc = (detail?.description || '').trim()
  const synopsis =
    (titleMeta?.overview || '').trim() || (isProviderFluff(providerDesc) ? '' : providerDesc)
  const kicker = kindLabel(detail, titleMeta, item)

  const goTo = (i: number): void => {
    setIndex(((i % count) + count) % count)
    setTick(0)
  }

  return (
    <section
      className="hero"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label="Featured titles"
    >
      <div
        className="hero-bg"
        key={`bg-${item.key}`}
        style={bgSrc ? { backgroundImage: `url("${bgSrc}")` } : undefined}
      />
      <div className="hero-scrim" aria-hidden="true" />

      <div className="hero-content" key={`content-${item.key}`}>
        <div className="hero-panel">
          <div className="hero-kicker">
            <BrandMark size={22} />
            <span>{kicker}</span>
          </div>
          {showLogo && titleMeta?.logo ? (
            <img
              className="hero-logo"
              src={imgUrl(titleMeta.logo)}
              alt={item.title}
              onError={() => setLogoFailed(titleMeta.logo || '')}
            />
          ) : (
            <h1 className="hero-title">{item.title}</h1>
          )}
          <div className="hero-meta">
            {score ? (
              <span className="hero-meta-item hero-meta-score">
                <Star size={15} fill="currentColor" /> {typeof score === 'number' ? score.toFixed(1) : score}
              </span>
            ) : null}
            {meta.map((m, i) => (
              <span key={`${m}-${i}`} className="hero-meta-item">
                {(score || i > 0) && (
                  <span className="hero-meta-dot" aria-hidden="true">
                    ·
                  </span>
                )}
                {m}
              </span>
            ))}
          </div>
          {synopsis ? <p className="hero-synopsis">{synopsis}</p> : null}
          <div className="hero-actions">
            <Link to={`${posterLink(item)}&play=1`} className="hero-cta" title="Play now">
              <Play size={18} fill="currentColor" />
              <span>Play</span>
            </Link>
            <Link to={posterLink(item)} className="hero-cta-secondary" title="More info">
              <Info size={18} />
              <span>More Info</span>
            </Link>
          </div>
        </div>
      </div>

      {count > 1 && (
        <>
          <button
            className="hero-arrow hero-arrow-left"
            onClick={() => goTo(index - 1)}
            aria-label="Previous featured title"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            className="hero-arrow hero-arrow-right"
            onClick={() => goTo(index + 1)}
            aria-label="Next featured title"
          >
            <ChevronRight size={22} />
          </button>
          <div className="hero-dots" role="tablist" aria-label="Featured slides">
            {slides.map((s, i) => (
              <button
                key={s.item.key}
                className={`hero-dot ${i === index ? 'active' : ''}`}
                onClick={() => goTo(i)}
                aria-label={`Show ${s.item.title}`}
                aria-selected={i === index}
              >
                {i === index && (
                  <span className="hero-dot-fill" style={{ width: `${Math.max(12, progressPct)}%` }} />
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
