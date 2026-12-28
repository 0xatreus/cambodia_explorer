import { CheckCircle2, KeyRound, LogIn, MailCheck, Save, Trash2, UserPlus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'

const AUTH_REASON_COPY = {
  like: 'Sign in to like community picks and keep track of your favourites.',
  share: 'Sign in to save this trip and create a clean read-only share link.',
  sync: 'Sign in to back up this trip across devices and turn on sharing.',
  suggest: 'Sign in to submit a place and get moderation updates in your inbox.',
}

export default function AccountPanel({
  open,
  onClose,
  user,
  onAuthChange,
  items,
  days,
  tier,
  currency = 'USD',
  partySize = 1,
  startDate = '',
  dayAssignments = {},
  selectedTransport = {},
  checkedPrepIds = [],
  checkedPlaceIds = [],
  placeReasons = {},
  onLoadTrip,
  onOpenTripPage,
  onPendingAuthSuccess,
  activeTripId,
  onActiveTripIdChange,
  onOpenAdmin,
  guestDraft = null,
  onOpenDraft,
  onClearDraft,
  authReason = null,
  initialMode = null,
  resetToken = '',
  onClearResetToken,
}) {
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ username: '', email: '', password: '' })
  const [tripName, setTripName] = useState('My Cambodia trip')
  const [trips, setTrips] = useState([])
  const [message, setMessage] = useState('')
  const [devLink, setDevLink] = useState(null)
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (resetToken) setMode('reset')
    else if (initialMode) setMode(initialMode)
    if (!user) return
    setMessage('')
    api.listTrips().then(result => setTrips(result.trips)).catch(error => setMessage(error.message))
  }, [open, user, resetToken, initialMode])

  if (!open) return null

  const updateForm = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }))

  const submitAuth = async event => {
    event.preventDefault()
    setIsBusy(true)
    setMessage('')
    setDevLink(null)
    try {
      if (mode === 'forgot') {
        const result = await api.forgotPassword(form.email)
        setMessage(result.message)
        if (result.devResetToken) {
          setDevLink({
            label: 'Dev reset link (email delivery not configured)',
            href: `/?reset_token=${encodeURIComponent(result.devResetToken)}`,
          })
        }
        return
      }
      if (mode === 'reset') {
        const result = await api.resetPassword({ token: resetToken, password: form.password })
        onAuthChange(result.user)
        onClearResetToken?.()
        setForm({ username: '', email: '', password: '' })
        setMessage('Password updated. You are signed in.')
        return
      }
      const result = mode === 'login'
        ? await api.login({ email: form.email, password: form.password })
        : await api.register(form)
      onAuthChange(result.user)
      setForm({ username: '', email: '', password: '' })
      if (result.devVerificationToken) {
        setDevLink({
          label: 'Dev verify email link',
          href: `/?verify_token=${encodeURIComponent(result.devVerificationToken)}`,
        })
      }
      if (onPendingAuthSuccess) {
        await onPendingAuthSuccess(result.user)
        return
      }
      if (items.length) setMessage('Your current guest trip is still here. Save it below when you are ready.')
    } catch (error) {
      setMessage(error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const handleResendVerify = async () => {
    setIsBusy(true)
    setMessage('')
    setDevLink(null)
    try {
      const result = await api.resendVerification()
      setMessage(result.message)
      if (result.devVerificationToken) {
        setDevLink({
          label: 'Dev verify email link',
          href: `/?verify_token=${encodeURIComponent(result.devVerificationToken)}`,
        })
      }
    } catch (error) {
      setMessage(error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const saveTrip = async event => {
    event.preventDefault()
    if (!items.length) {
      setMessage('Add at least one spot before saving a trip.')
      return
    }
    setIsBusy(true)
    setMessage('')
    try {
      const body = {
        name: tripName,
        days,
        tier,
        currency,
        partySize,
        startDate: startDate || null,
        dayAssignments,
        placeIds: items.map(place => place.id),
        selectedTransport,
        checkedPrepIds: Array.isArray(checkedPrepIds) ? checkedPrepIds : [...checkedPrepIds],
        checkedPlaceIds: Array.isArray(checkedPlaceIds) ? checkedPlaceIds : [...checkedPlaceIds],
        placeReasons,
      }
      if (activeTripId) {
        const result = await api.updateTrip(activeTripId, body)
        setTrips(current => current.map(trip => trip.id === activeTripId ? result.trip : trip))
        setMessage('Trip updated.')
        if (onOpenTripPage) {
          onClose()
          onOpenTripPage(result.trip.id)
        }
      } else {
        const result = await api.createTrip(body)
        setTrips(current => [result.trip, ...current])
        onActiveTripIdChange(result.trip.id)
        setMessage('Trip saved.')
        if (onOpenTripPage) {
          onClose()
          onOpenTripPage(result.trip.id)
        }
      }
    } catch (error) {
      setMessage(error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const deleteTrip = async id => {
    setIsBusy(true)
    try {
      await api.deleteTrip(id)
      setTrips(current => current.filter(trip => trip.id !== id))
      if (id === activeTripId) onActiveTripIdChange(null)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const signOut = async () => {
    await api.logout()
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map(key => caches.delete(key)))
    }
    onAuthChange(null)
    onClose()
  }

  return (
    <div className="account-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <aside className="account-panel" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <header className="account-panel__header">
          <div>
            <p className="eyebrow">Your account</p>
            <h2 id="account-title">Keep your trips close.</h2>
          </div>
          <button type="button" className="account-panel__close" onClick={onClose} aria-label="Close account panel">
            <X size={20} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </button>
        </header>

        {!user ? (
          <>
            {authReason && AUTH_REASON_COPY[authReason] && (
              <p className="account-reason-banner" role="note">{AUTH_REASON_COPY[authReason]}</p>
            )}
            {mode !== 'reset' && (
              <div className="account-tabs" role="tablist" aria-label="Account actions">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login' || mode === 'forgot'}
                  onClick={() => { setMode('login'); setMessage(''); setDevLink(null) }}
                >
                  <LogIn size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => { setMode('register'); setMessage(''); setDevLink(null) }}
                >
                  <UserPlus size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> Create account
                </button>
              </div>
            )}

            <form className="account-form" onSubmit={submitAuth}>
              {mode === 'register' && (
                <label>
                  Username
                  <input
                    name="username"
                    value={form.username}
                    onChange={updateForm}
                    autoComplete="username"
                    minLength="3"
                    maxLength="24"
                    required
                  />
                </label>
              )}
              {mode !== 'reset' && (
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    value={form.email}
                    onChange={updateForm}
                    autoComplete="email"
                    required
                  />
                </label>
              )}
              {mode !== 'forgot' && (
                <label>
                  {mode === 'reset' ? 'New password' : 'Password'}
                  <input
                    name="password"
                    type="password"
                    value={form.password}
                    onChange={updateForm}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    minLength="8"
                    required
                  />
                </label>
              )}
              <button className="account-primary" type="submit" disabled={isBusy}>
                {mode === 'login' && 'Sign in'}
                {mode === 'register' && 'Create account'}
                {mode === 'forgot' && 'Send reset link'}
                {mode === 'reset' && 'Set new password'}
              </button>
              {mode === 'login' && (
                <button
                  type="button"
                  className="account-text-link"
                  onClick={() => { setMode('forgot'); setMessage(''); setDevLink(null) }}
                >
                  <KeyRound size={13} aria-hidden="true" /> Forgot password?
                </button>
              )}
              {mode === 'forgot' && (
                <button
                  type="button"
                  className="account-text-link"
                  onClick={() => { setMode('login'); setMessage(''); setDevLink(null) }}
                >
                  Back to sign in
                </button>
              )}
              {message && <p className="account-message" role="status">{message}</p>}
              {devLink && (
                <a className="account-dev-link" href={devLink.href}>
                  {devLink.label}
                </a>
              )}
              <p className="account-note">
                Your password is encrypted with bcrypt. Your trip stays on this device until you sign in.
              </p>
            </form>

            {guestDraft && (
              <section className="saved-trips" aria-labelledby="saved-trips-guest-heading">
                <div className="saved-trips__heading">
                  <h3 id="saved-trips-guest-heading">Your trip on this device</h3>
                  <span>1</span>
                </div>
                <ul>
                  <li>
                    <button
                      type="button"
                      className="saved-trip-card"
                      onClick={() => {
                        onOpenDraft?.()
                        onClose()
                      }}
                    >
                      <b>{guestDraft.name || 'My Cambodia trip'}</b>
                      <small>
                        {guestDraft.days} days · {guestDraft.count} {guestDraft.count === 1 ? 'stop' : 'stops'} · {guestDraft.tier} tier
                      </small>
                    </button>
                    <button
                      type="button"
                      className="saved-trip-delete"
                      onClick={() => onClearDraft?.()}
                      aria-label={`Clear ${guestDraft.name || 'My Cambodia trip'}`}
                    >
                      <Trash2 size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    </button>
                  </li>
                </ul>
              </section>
            )}
          </>
        ) : (
          <>
            <div className="account-identity">
              <div className="account-avatar" aria-hidden="true">
                {user.username.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <b>{user.username}</b>
                <small>{user.email}</small>
              </div>
              <button type="button" onClick={signOut}>Sign out</button>
            </div>

            {user.emailVerified ? (
              <p className="account-verify-row is-verified">
                <CheckCircle2 size={14} aria-hidden="true" /> Email verified
              </p>
            ) : (
              <div className="account-verify-row">
                <span><MailCheck size={14} aria-hidden="true" /> Email not yet verified</span>
                <button type="button" className="account-text-link" disabled={isBusy} onClick={handleResendVerify}>
                  Verify now
                </button>
              </div>
            )}

            {(user.role === 'admin' || user.isAdmin) && onOpenAdmin && (
              <button
                type="button"
                className="suggest-secondary"
                onClick={() => {
                  onClose()
                  onOpenAdmin()
                }}
              >
                Open admin dashboard
              </button>
            )}

            <form className="save-trip-form" onSubmit={saveTrip}>
              <label>
                Trip name
                <input
                  value={tripName}
                  onChange={event => setTripName(event.target.value)}
                  maxLength="48"
                  required
                />
              </label>
              <button className="account-primary" type="submit" disabled={isBusy}>
                <Save size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /> {activeTripId ? 'Update trip' : 'Save current trip'}
              </button>
            </form>

            {message && <p className="account-message" role="status">{message}</p>}
            {devLink && (
              <a className="account-dev-link" href={devLink.href}>
                {devLink.label}
              </a>
            )}

            <section className="saved-trips" aria-labelledby="saved-trips-heading">
              <div className="saved-trips__heading">
                <h3 id="saved-trips-heading">Saved trips</h3>
                <span>{trips.length}</span>
              </div>
              {trips.length === 0 ? (
                <p className="account-empty">No saved trips yet. Save your current stops to access them anywhere.</p>
              ) : (
                <ul>
                  {trips.map(trip => (
                    <li key={trip.id}>
                      <button
                        type="button"
                        className="saved-trip-card"
                        onClick={() => {
                          if (onOpenTripPage) {
                            onOpenTripPage(trip.id)
                          } else {
                            onLoadTrip(trip)
                          }
                          onClose()
                        }}
                      >
                        <b>{trip.name}</b>
                        <small>
                          {trip.days} days · {trip.placeIds.length} stops · {trip.tier} tier
                        </small>
                      </button>
                      <button
                        type="button"
                        className="saved-trip-delete"
                        onClick={() => deleteTrip(trip.id)}
                        aria-label={`Delete ${trip.name}`}
                      >
                        <Trash2 size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </aside>
    </div>
  )
}
