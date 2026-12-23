import { useEffect, useState } from 'react'
import { imgUrl } from '../lib/img'
import { hashKey } from '@shared/util'

interface SmartImageProps {
  src?: string
  referer?: string
  alt: string
  className?: string
  fallbackLabel?: string
  fallbackMode?: 'poster' | 'icon' | 'wide'
  eager?: boolean
}

/**
 * Image loader that routes remote art through `movexa-img://`. When art is
 * missing or fails, shows the Android poster placeholder: one of 8 gradients
 * with a big translucent first-letter watermark.
 */
export function SmartImage({
  src,
  referer,
  alt,
  className = '',
  fallbackLabel,
  fallbackMode = 'poster',
  eager = false
}: SmartImageProps): React.JSX.Element {
  const [failed, setFailed] = useState(false)
  const resolved = imgUrl(src, referer)

  useEffect(() => {
    setFailed(false)
  }, [resolved])

  if (!resolved || failed) {
    const label = (fallbackLabel || alt || '?').trim()
    const letter = (label.charAt(0) || '?').toUpperCase()
    const grad = parseInt(hashKey(label).replace(/[^0-9a-z]/g, '') || '0', 36) % 8
    return (
      <span
        className={`smart-fallback smart-fallback-${fallbackMode} sf-g${Math.abs(grad)} ${className}`}
        aria-label={alt}
      >
        <span className="smart-fallback-mark" aria-hidden="true">
          {letter}
        </span>
      </span>
    )
  }

  return (
    <img
      className={`smart-image ${className}`}
      src={resolved}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
}
