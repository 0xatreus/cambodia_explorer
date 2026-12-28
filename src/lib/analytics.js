// Privacy-friendly anonymous funnel analytics.
// No cookies, no third-party scripts, no PII; respects Do Not Track and Global Privacy Control.
const ALLOWED_EVENTS = new Set([
  'explore_filter',
  'place_added',
  'plan_reviewed',
  'trip_saved',
  'trip_shared',
])

const sentOnce = new Set()

function privacyOptOut() {
  if (typeof navigator === 'undefined') return true
  if (navigator.globalPrivacyControl === true) return true
  if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return true
  return false
}

export function trackEvent(eventName, { onceKey } = {}) {
  if (!ALLOWED_EVENTS.has(eventName) || privacyOptOut()) return
  if (onceKey) {
    const key = `${eventName}:${onceKey}`
    if (sentOnce.has(key)) return
    sentOnce.add(key)
  }
  try {
    const body = JSON.stringify({ event: eventName })
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' })
      navigator.sendBeacon('/api/analytics/event', blob)
      return
    }
    fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {})
  } catch {
    // Analytics must never interrupt the user flow.
  }
}
