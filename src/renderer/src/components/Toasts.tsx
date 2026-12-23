import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useApp } from '../store/app'

export function Toasts(): React.JSX.Element {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismissToast)
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <span className="toast-icon">
            {t.tone === 'success' ? (
              <CheckCircle2 size={17} />
            ) : t.tone === 'error' ? (
              <XCircle size={17} />
            ) : (
              <Info size={17} />
            )}
          </span>
          <span className="toast-text">{t.message}</span>
          <button className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
