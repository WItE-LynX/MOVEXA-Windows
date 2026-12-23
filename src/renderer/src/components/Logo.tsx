import { brandLogo } from '../lib/assets'

interface Props {
  size?: number
  className?: string
}

/** MOVEXA brand mark (Android `branding/logo.png` — white X with red slash). */
export function BrandMark({ size = 34, className = '' }: Props): React.JSX.Element {
  return (
    <img
      className={`brand-mark ${className}`}
      src={brandLogo}
      alt="MOVEXA"
      width={size}
      height={size}
      draggable={false}
    />
  )
}

/** Backwards-compatible alias used by a few screens. */
export function LynxMark({ size = 28, className = '' }: Props): React.JSX.Element {
  return <BrandMark size={Math.round(size * 1.15)} className={className} />
}

export function Wordmark({ compact = false }: { compact?: boolean }): React.JSX.Element {
  return (
    <span className="wordmark">
      <span className="wordmark-text">MOVEXA</span>
      {!compact && <span className="wordmark-tag">WINDOWS</span>}
    </span>
  )
}
