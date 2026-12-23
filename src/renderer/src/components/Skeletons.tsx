export function SkeletonHero(): React.JSX.Element {
  return (
    <div className="hero hero-skeleton">
      <div className="hero-content">
        <div className="sk sk-line" style={{ width: '46%', height: 52, margin: '0 auto' }} />
        <div className="sk sk-line" style={{ width: 240, height: 14, margin: '26px auto 0' }} />
        <div className="sk" style={{ width: 168, height: 48, borderRadius: 999, margin: '26px auto 0' }} />
      </div>
    </div>
  )
}

export function SkeletonRail({ cards = 8 }: { cards?: number }): React.JSX.Element {
  return (
    <div className="rail rail-skeleton">
      <div className="rail-head">
        <div className="sk sk-line" style={{ width: 200, height: 26 }} />
      </div>
      <div className="rail-scroller" style={{ overflow: 'hidden' }}>
        {Array.from({ length: cards }).map((_, i) => (
          <div className="poster-card" key={i}>
            <div className="sk sk-poster" />
            <div className="sk sk-line" style={{ width: '82%', height: 13, marginTop: 12 }} />
            <div className="sk sk-line" style={{ width: '52%', height: 11, marginTop: 8 }} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function SkeletonGrid({ cards = 12 }: { cards?: number }): React.JSX.Element {
  return (
    <div className="poster-grid">
      {Array.from({ length: cards }).map((_, i) => (
        <div className="poster-card" key={i}>
          <div className="sk sk-poster" />
          <div className="sk sk-line" style={{ width: '82%', height: 13, marginTop: 12 }} />
          <div className="sk sk-line" style={{ width: '52%', height: 11, marginTop: 8 }} />
        </div>
      ))}
    </div>
  )
}

export function Spinner({ label }: { label?: string }): React.JSX.Element {
  return (
    <div className="spinner-wrap">
      <span className="spinner" />
      {label && <span className="spinner-label">{label}</span>}
    </div>
  )
}
