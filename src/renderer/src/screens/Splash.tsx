import { useApp } from '../store/app'
import { BrandMark } from '../components/Logo'
import { WindowControls } from '../components/Shell'

export function Splash(): React.JSX.Element {
  const bootError = useApp((s) => s.bootError)
  const init = useApp((s) => s.init)
  return (
    <div className="splash">
      <WindowControls />
      <div className="splash-glow splash-glow-a" aria-hidden="true" />
      <div className="splash-glow splash-glow-b" aria-hidden="true" />
      <div className="splash-center">
        <div className="splash-logo">
          <BrandMark size={92} />
        </div>
        <div className="splash-word">MOVEXA</div>
        <div className="splash-sub">Your Gateway to Endless Fantasies</div>
        {!bootError ? (
          <div className="splash-loading">
            <span className="spinner" />
            <span>Waking the lynx…</span>
          </div>
        ) : (
          <div className="splash-error">
            <p>{bootError}</p>
            <button className="btn btn-primary" onClick={() => void init()}>
              Try again
            </button>
          </div>
        )}
      </div>
      <div className="splash-foot">MOVEXA for Windows · GPL-3.0-or-later</div>
    </div>
  )
}
