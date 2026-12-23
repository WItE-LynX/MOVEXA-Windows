import { useEffect, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { usePlayer } from '../store/player'
import { useApp } from '../store/app'
import { Spinner } from '../components/Skeletons'

/**
 * Deep-link / capture entry point: `#/watch/:providerId?url=&episode=&title=&cover=&t=`.
 * Opens the player overlay and replaces the route with the title's detail page so
 * closing the player leaves the user somewhere sensible.
 */
export function WatchLauncher(): React.JSX.Element {
  const { providerId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const open = usePlayer((s) => s.open)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    const url = params.get('url') || ''
    const title = params.get('title') || 'Untitled'
    const cover = params.get('cover') || undefined
    const episode = Math.max(1, parseInt(params.get('episode') || '1', 10) || 1)
    const startRaw = params.get('t')
    const startAt = startRaw != null && Number.isFinite(parseFloat(startRaw)) ? parseFloat(startRaw) : undefined

    if (url && providerId) {
      const providerName = useApp.getState().installed.find((p) => p.id === providerId)?.name
      open({
        providerId,
        providerName,
        mediaUrl: url,
        title,
        cover,
        episodeIndex: episode,
        startAt
      })
    }

    const q = new URLSearchParams()
    if (url) q.set('url', url)
    if (title) q.set('title', title)
    if (cover) q.set('cover', cover)
    navigate(`/detail/${encodeURIComponent(providerId)}?${q.toString()}`, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="screen">
      <div style={{ paddingTop: 80 }}>
        <Spinner label="Opening player…" />
      </div>
    </div>
  )
}
