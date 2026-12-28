import { useEffect, useState } from 'react'
import { X } from 'lucide-react'

// Visible feedback for trip actions. Screen readers are served by the sr-only live region in App, so this
// region is deliberately not a live region (avoids double announcements) but keeps its buttons keyboard reachable.
export default function Toast({ toast, onDismiss, lifted = false, topAligned = false }) {
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (!toast || paused) return undefined
    const fallback = toast.actions?.length ? 8000 : 5000
    const timer = window.setTimeout(onDismiss, toast.duration ?? fallback)
    return () => window.clearTimeout(timer)
  }, [toast, paused, onDismiss])

  if (!toast) return null

  return (
    <div className={`toast-region${lifted ? ' toast-region--lifted' : ''}${topAligned ? ' toast-region--top' : ''}`} role="region" aria-label="Notifications">
      <div
        className="toast"
        key={toast.id}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <p className="toast__message">{toast.message}</p>
        {toast.actions?.map(action => (
          <button
            type="button"
            className="toast__action"
            key={action.label}
            onClick={() => {
              action.onClick()
              onDismiss()
            }}
          >
            {action.label}
          </button>
        ))}
        <button type="button" className="toast__close" onClick={onDismiss} aria-label="Dismiss message">
          <X size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </button>
      </div>
    </div>
  )
}
