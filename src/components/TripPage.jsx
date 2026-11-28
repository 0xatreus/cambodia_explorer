import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  Edit3,
  Link2,
  Link2Off,
  Printer,
  Trash2,
} from 'lucide-react'
import { GENERAL_CHECKLIST, LOCATION_CHECKLISTS } from '../data/checklists'
import { getTransportOptions, LOCAL_TRANSPORT } from '../data/transport'
import { formatMoney } from '../data/money'
import { calculateTripTotal } from '../lib/tripBudget'
import { buildDays, formatTripAsText } from '../lib/tripPlanFormat'
import { api } from '../lib/api'
import { ChecklistItem, RoutePreviewMap, TransportGroup } from './GeneratePlanModal'

export default function TripPage({
  tripId,
  sharedToken,
  resolvePlaces,
  onEditTrip,
  onDeletedTrip,
  onBackToExplore,
  onOpenAccount,
  onNotify,
}) {
  const isReadOnlyShare = Boolean(sharedToken)
  const [trip, setTrip] = useState(null)
  const [status, setStatus] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [expandedGroupIds, setExpandedGroupIds] = useState(() => new Set(['general']))

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    setErrorMessage('')

    if (sharedToken) {
      api
        .getSharedTrip(sharedToken)
        .then(result => {
          if (cancelled) return
          setTrip(result.trip)
          setNameInput(result.trip.name)
          setStatus('ready')
        })
        .catch(error => {
          if (cancelled) return
          setErrorMessage(error.message || 'Shared trip not found.')
          setStatus('error')
        })
    } else if (tripId === 'local') {
      try {
        const raw = JSON.parse(window.localStorage.getItem('ce-saved-local-trip') || 'null')
        if (!raw) throw new Error('No saved guest trip found on this device.')
        setTrip(raw)
        setNameInput(raw.name || 'My Cambodia trip')
        setStatus('ready')
      } catch (error) {
        setErrorMessage(error.message || 'Could not load saved trip.')
        setStatus('error')
      }
    } else {
      api
        .getTrip(tripId)
        .then(result => {
          if (cancelled) return
          setTrip(result.trip)
          setNameInput(result.trip.name)
          setStatus('ready')
        })
        .catch(error => {
          if (cancelled) return
          setErrorMessage(error.message || 'Trip not found.')
          setStatus('error')
        })
    }

    return () => {
      cancelled = true
    }
  }, [tripId, sharedToken])

  const items = useMemo(() => (trip ? resolvePlaces(trip.placeIds || []) : []), [trip, resolvePlaces])
  const locations = useMemo(() => [...new Set(items.map(place => place.city))], [items])
  const selectedTransport = useMemo(() => trip?.selectedTransport || {}, [trip])
  const checkedPrepSet = useMemo(() => new Set(trip?.checkedPrepIds || []), [trip])
  const checkedPlaceSet = useMemo(() => new Set(trip?.checkedPlaceIds || []), [trip])
  const placeReasons = useMemo(() => trip?.placeReasons || {}, [trip])
  const currency = trip?.currency || 'USD'
  const partySize = trip?.partySize || 1
  const days = trip?.days || 5
  const tier = trip?.tier || 'value'

  const budget = useMemo(
    () => calculateTripTotal({ items, tier, days, partySize, selectedTransport }),
    [items, tier, days, partySize, selectedTransport]
  )

  const transportLegs = useMemo(
    () =>
      locations.slice(0, -1).map((from, index) => ({
        from,
        to: locations[index + 1],
        options: getTransportOptions(from, locations[index + 1]),
      })),
    [locations]
  )

  const checklistGroups = useMemo(
    () => [
      { id: 'general', title: 'Every Cambodia trip', items: GENERAL_CHECKLIST },
      ...locations
        .filter(city => (LOCATION_CHECKLISTS[city] || []).length > 0)
        .map(city => ({
          id: `city-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          title: city,
          items: LOCATION_CHECKLISTS[city] || [],
        })),
    ],
    [locations]
  )

  const allGroupsExpanded = useMemo(
    () => checklistGroups.length > 0 && checklistGroups.every(g => expandedGroupIds.has(g.id)),
    [checklistGroups, expandedGroupIds]
  )
  const totalPrepItems = useMemo(
    () => checklistGroups.reduce((sum, g) => sum + g.items.length, 0),
    [checklistGroups]
  )
  const totalCheckedPrepItems = useMemo(
    () =>
      checklistGroups.reduce(
        (sum, g) => sum + g.items.filter(item => checkedPrepSet.has(item.id)).length,
        0
      ),
    [checklistGroups, checkedPrepSet]
  )

  const persistUpdate = async patch => {
    if (isReadOnlyShare || !trip) return
    const optimistic = { ...trip, ...patch }
    setTrip(optimistic)
    if (tripId === 'local') {
      window.localStorage.setItem('ce-saved-local-trip', JSON.stringify(optimistic))
      return
    }
    try {
      const result = await api.updateTrip(trip.id, optimistic)
      setTrip(result.trip)
    } catch (error) {
      onNotify?.(error.message)
    }
  }

  const handleRenameSubmit = async event => {
    event.preventDefault()
    const trimmed = nameInput.trim()
    if (!trimmed) return
    setIsRenaming(false)
    await persistUpdate({ name: trimmed })
    onNotify?.('Trip renamed.')
  }

  const handleSelectTransport = (from, to, index) => {
    if (isReadOnlyShare) return
    const nextTransport = {
      ...selectedTransport,
      [`${from}-${to}`]: index,
      [`${to}-${from}`]: index,
    }
    persistUpdate({ selectedTransport: nextTransport })
  }

  const handleTogglePrep = id => {
    if (isReadOnlyShare) return
    const next = new Set(checkedPrepSet)
    next.has(id) ? next.delete(id) : next.add(id)
    persistUpdate({ checkedPrepIds: [...next] })
  }

  const handleTogglePlace = id => {
    if (isReadOnlyShare) return
    const next = new Set(checkedPlaceSet)
    next.has(id) ? next.delete(id) : next.add(id)
    persistUpdate({ checkedPlaceIds: [...next] })
  }

  const handleDelete = async () => {
    if (!trip) return
    if (tripId === 'local') {
      window.localStorage.removeItem('ce-saved-local-trip')
      onDeletedTrip?.(null)
      return
    }
    try {
      await api.deleteTrip(trip.id)
      onDeletedTrip?.(trip.id)
    } catch (error) {
      onNotify?.(error.message)
    }
  }

  const handleToggleShare = async () => {
    if (!trip || tripId === 'local') return
    setShareBusy(true)
    try {
      const result = await api.setTripShare(trip.id, !trip.shareEnabled)
      setTrip(result.trip)
      onNotify?.(result.trip.shareEnabled ? 'Read-only share link enabled.' : 'Share link turned off.')
    } catch (error) {
      onNotify?.(error.message)
    } finally {
      setShareBusy(false)
    }
  }

  const copyShareUrl = async () => {
    if (!trip?.shareToken) return
    const url = `${window.location.origin}/shared/${trip.shareToken}`
    try {
      await navigator.clipboard.writeText(url)
      onNotify?.('Share link copied to clipboard.')
    } catch {
      onNotify?.(url)
    }
  }

  const handleDownloadText = () => {
    if (!trip) return
    const content = formatTripAsText({
      name: trip.name,
      items,
      days,
      tier,
      currency,
      partySize,
      selectedTransport,
      checkedPrepIds: checkedPrepSet,
      checkedPlaceIds: checkedPlaceSet,
      placeReasons,
    })
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(trip.name || 'cambodia-trip').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`
    link.click()
    URL.revokeObjectURL(url)
    onNotify?.('Trip downloaded as text.')
  }

  if (status === 'loading') {
    return (
      <div className="trip-page">
        <p className="admin-loading" role="status">Loading your saved trip…</p>
      </div>
    )
  }

  if (status === 'error' || !trip) {
    return (
      <div className="trip-page">
        <div className="admin-denied">
          <p className="eyebrow">Trip unavailable</p>
          <h1>Could not open this trip</h1>
          <p>{errorMessage || 'This trip may have been deleted or its share link was turned off.'}</p>
          <button type="button" className="suggest-primary" onClick={onBackToExplore}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to explore
          </button>
        </div>
      </div>
    )
  }

  const shareUrl = trip.shareEnabled && trip.shareToken ? `${window.location.origin}/shared/${trip.shareToken}` : null

  return (
    <div className="trip-page">
      <div className="trip-page__container">
        <div className="trip-page__topbar">
          <button type="button" className="suggest-secondary" onClick={onBackToExplore}>
            <ArrowLeft size={15} aria-hidden="true" /> Explore map
          </button>
          {isReadOnlyShare && (
            <span className="status-badge status-badge--approved">Read-only shared itinerary</span>
          )}
        </div>

        <header className="trip-page__hero">
          <div className="trip-page__title-block">
            <p className="eyebrow">
              {isReadOnlyShare ? 'Shared Cambodia itinerary' : 'Saved trip · Ready to travel'}
            </p>
            {isRenaming && !isReadOnlyShare ? (
              <form className="trip-page__rename-form" onSubmit={handleRenameSubmit}>
                <input
                  type="text"
                  aria-label="Trip name"
                  value={nameInput}
                  onChange={event => setNameInput(event.target.value)}
                  maxLength={80}
                  required
                />
                <button type="submit" className="suggest-primary">
                  <Check size={15} aria-hidden="true" /> Save name
                </button>
                <button type="button" className="suggest-secondary" onClick={() => { setIsRenaming(false); setNameInput(trip.name) }}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="trip-page__heading-row">
                <h1>{trip.name}</h1>
                {!isReadOnlyShare && (
                  <button
                    type="button"
                    className="suggest-secondary"
                    onClick={() => { setNameInput(trip.name); setIsRenaming(true) }}
                    aria-label="Rename trip"
                  >
                    <Edit3 size={14} aria-hidden="true" /> Rename
                  </button>
                )}
              </div>
            )}
            <p className="trip-page__meta">
              {days} {days === 1 ? 'day' : 'days'} · {items.length} {items.length === 1 ? 'stop' : 'stops'} · {locations.join(' → ') || 'No cities'} · {partySize} {partySize === 1 ? 'traveller' : 'travellers'} ({tier} tier)
            </p>
          </div>

          <div className="trip-page__actions">
            {!isReadOnlyShare && onEditTrip && (
              <button
                type="button"
                className="suggest-primary"
                onClick={() => onEditTrip(trip)}
              >
                <Edit3 size={15} aria-hidden="true" /> Edit in planner
              </button>
            )}
            <button type="button" className="suggest-secondary" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Print
            </button>
            <button type="button" className="suggest-secondary" onClick={handleDownloadText}>
              <Download size={15} aria-hidden="true" /> Download as text
            </button>
            {!isReadOnlyShare && tripId !== 'local' && (
              <button
                type="button"
                className="suggest-secondary"
                disabled={shareBusy}
                onClick={handleToggleShare}
              >
                {trip.shareEnabled ? (
                  <>
                    <Link2Off size={15} aria-hidden="true" /> Turn off share link
                  </>
                ) : (
                  <>
                    <Link2 size={15} aria-hidden="true" /> Create share link
                  </>
                )}
              </button>
            )}
            {!isReadOnlyShare && tripId === 'local' && onOpenAccount && (
              <button
                type="button"
                className="suggest-secondary"
                onClick={onOpenAccount}
              >
                <Link2 size={15} aria-hidden="true" /> Sign in to sync &amp; share
              </button>
            )}
            {!isReadOnlyShare && (
              <button
                type="button"
                className="suggest-secondary suggest-secondary--danger"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 size={15} aria-hidden="true" /> Delete
              </button>
            )}
          </div>
        </header>

        {!isReadOnlyShare && shareUrl && (
          <div className="trip-page__share-bar" role="region" aria-label="Share link settings">
            <div>
              <b>Share link is active</b>
              <span>Anyone with this link can view a read-only copy without seeing your account details:</span>
              <code>{shareUrl}</code>
            </div>
            <button type="button" className="suggest-secondary" onClick={copyShareUrl}>
              <Copy size={14} aria-hidden="true" /> Copy link
            </button>
          </div>
        )}

        <section className="trip-page__budget-grid" aria-label="Trip budget breakdown">
          <div className="admin-stat-card">
            <span>Daily basics ({days}d)</span>
            <strong>{formatMoney(budget.daily * days * partySize, currency)}</strong>
            <small>{formatMoney(budget.daily, currency)}/day per person</small>
          </div>
          <div className="admin-stat-card">
            <span>Selected places</span>
            <strong>{formatMoney(budget.activityCost * partySize, currency)}</strong>
            <small>{items.length} saved experiences</small>
          </div>
          <div className="admin-stat-card">
            <span>Intercity transport</span>
            <strong>{formatMoney(budget.transportCost * partySize, currency)}</strong>
            <small>{transportLegs.length} route {transportLegs.length === 1 ? 'leg' : 'legs'}</small>
          </div>
          <div className="admin-stat-card trip-page__budget-total">
            <span>Estimated total</span>
            <strong>{formatMoney(budget.groupTotal, currency)}</strong>
            <small>{formatMoney(budget.total, currency)} per person</small>
          </div>
        </section>

        <section className="transport-section" aria-labelledby="trip-route-title">
          <div className="transport-section__heading">
            <div>
              <p className="prep-kicker">Your route & transport</p>
              <h3 id="trip-route-title">{locations.join(' → ') || 'Route overview'}</h3>
            </div>
            <span>{formatMoney(budget.transportCost, currency)} est. transport</span>
          </div>
          <RoutePreviewMap locations={locations} />
          <p className="transport-disclaimer">
            Times and prices change by season, operator, and weather. Confirm schedules and the final fare before booking.
          </p>
          {transportLegs
            .filter(leg => leg.options.length)
            .map(leg => {
              const legKey = `${leg.from}-${leg.to}`
              const selectedIdx =
                selectedTransport[legKey] ?? selectedTransport[`${leg.to}-${leg.from}`] ?? 0
              return (
                <TransportGroup
                  key={legKey}
                  legKey={`trip-page-${legKey}`}
                  title={`${leg.from} to ${leg.to}`}
                  options={leg.options}
                  selectedIndex={selectedIdx}
                  onSelect={index => handleSelectTransport(leg.from, leg.to, index)}
                />
              )
            })}
          {locations.map(city => (
            <TransportGroup key={city} title={`Around ${city}`} options={LOCAL_TRANSPORT[city] || []} local />
          ))}
        </section>

        <section className="prep-checklist" aria-labelledby="trip-prep-title">
          <div className="prep-checklist__heading">
            <div>
              <p className="prep-kicker">A calmer departure</p>
              <h3 id="trip-prep-title">Before you go</h3>
            </div>
            <div className="prep-checklist__actions">
              <span className="prep-checklist__total">
                {totalCheckedPrepItems}/{totalPrepItems} done
              </span>
              <button
                type="button"
                className="prep-checklist__toggle-all"
                onClick={() =>
                  setExpandedGroupIds(
                    allGroupsExpanded ? new Set() : new Set(checklistGroups.map(g => g.id))
                  )
                }
              >
                {allGroupsExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            </div>
          </div>
          {checklistGroups.map(group => {
            const isExpanded = expandedGroupIds.has(group.id)
            const doneCount = group.items.filter(item => checkedPrepSet.has(item.id)).length
            const panelId = `trip-prep-panel-${group.id}`
            return (
              <div className={`prep-checklist__group${isExpanded ? ' is-open' : ''}`} key={group.id}>
                <h4 className="prep-checklist__group-heading">
                  <button
                    type="button"
                    className="prep-checklist__trigger"
                    aria-expanded={isExpanded}
                    aria-controls={panelId}
                    onClick={() =>
                      setExpandedGroupIds(current => {
                        const next = new Set(current)
                        next.has(group.id) ? next.delete(group.id) : next.add(group.id)
                        return next
                      })
                    }
                  >
                    <span className="prep-checklist__trigger-left">
                      <ChevronDown size={16} className="prep-checklist__chevron" aria-hidden="true" />
                      <span className="prep-checklist__group-title">{group.title}</span>
                    </span>
                    <span className="prep-checklist__group-count">
                      {doneCount}/{group.items.length} done
                    </span>
                  </button>
                </h4>
                <div id={panelId} className="prep-checklist__collapse" aria-hidden={!isExpanded}>
                  <div className="prep-checklist__collapse-inner">
                    <div className="prep-checklist__items">
                      {group.items.map(item => (
                        <ChecklistItem
                          key={item.id}
                          item={item}
                          checked={checkedPrepSet.has(item.id)}
                          disabled={!isExpanded || isReadOnlyShare}
                          onToggle={handleTogglePrep}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </section>

        <div className="mt-6 space-y-4">
          {buildDays(items, days).map((day, index) => (
            <section
              key={index}
              className="rounded-[18px] border border-[#DCE4DA] bg-white p-4 sm:p-5 shadow-sm"
              aria-labelledby={`trip-day-${index + 1}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 id={`trip-day-${index + 1}`} className="font-display text-lg font-bold text-[#17302A]">
                    Day {index + 1}
                  </h3>
                  {day.city && (
                    <span className="rounded-full bg-[#E7EDD4] px-2.5 py-0.5 text-xs font-semibold text-[#1F4D3A]">
                      {day.city}
                    </span>
                  )}
                </div>
                {day.places.length > 0 && (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#4F6358]">
                    <Clock3 aria-hidden="true" size={15} />
                    {day.hours}h · {formatMoney(day.cost, currency)}
                  </p>
                )}
              </div>
              {day.travelNote && (
                <p className="mt-2 rounded-lg bg-[#FFF3DC] px-3 py-1.5 text-xs font-medium text-[#8C531B]">
                  Transfer: {day.travelNote}
                </p>
              )}
              {day.places.length === 0 ? (
                <p className="mt-4 text-xs text-[#4F6358]">
                  Rest day. {day.restReason || 'Leave room for weather, laundry, or a place you discover on the way.'}
                </p>
              ) : (
                <ul className="mt-4 divide-y divide-[#DCE4DA]">
                  {day.places.map(place => {
                    const inputId = `trip-check-${place.id}`
                    const reason = placeReasons[place.id]
                    return (
                      <li key={place.id} className="py-3 first:pt-0 last:pb-0">
                        <label htmlFor={inputId} className="flex min-h-[44px] cursor-pointer items-start gap-3">
                          <input
                            id={inputId}
                            type="checkbox"
                            disabled={isReadOnlyShare}
                            checked={checkedPlaceSet.has(place.id)}
                            onChange={() => handleTogglePlace(place.id)}
                            className="mt-1 h-5 w-5 rounded border-[#DCE4DA] accent-[#1F4D3A] focus:ring-2 focus:ring-[#F2A33A]"
                          />
                          <span>
                            <span className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-display font-semibold text-sm text-[#17302A] ${
                                  checkedPlaceSet.has(place.id) ? 'line-through text-[#4F6358]' : ''
                                }`}
                              >
                                {place.name}
                              </span>
                              {reason && <span className="place-reason-badge">{reason}</span>}
                            </span>
                            <span className="mt-0.5 block text-xs text-[#4F6358]">
                              {place.city} · {formatMoney(place.cost, currency)} · {place.time}h
                            </span>
                            <span className="mt-0.5 block text-xs italic text-[#4F6358]">
                              Tip: {place.tip}
                            </span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>

      {confirmDeleteOpen && (
        <div className="suggest-backdrop" onMouseDown={e => e.target === e.currentTarget && setConfirmDeleteOpen(false)}>
          <div className="admin-confirm-dialog" role="alertdialog" aria-labelledby="delete-trip-title">
            <h3 id="delete-trip-title">Delete “{trip.name}”?</h3>
            <p>This permanently deletes your saved trip, transport choices, and checklist progress.</p>
            <div className="flex justify-end gap-2">
              <button type="button" className="suggest-secondary" onClick={() => setConfirmDeleteOpen(false)}>
                Cancel
              </button>
              <button type="button" className="suggest-secondary suggest-secondary--danger" onClick={handleDelete}>
                Yes, delete trip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
