import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, Clock3, Plus, RefreshCw, Save, Sparkles, Trash2, X } from 'lucide-react'
import { CircleMarker, MapContainer, Polyline, TileLayer, Tooltip, useMap } from 'react-leaflet'
import { GENERAL_CHECKLIST, LOCATION_CHECKLISTS } from '../data/checklists'
import { getTransportOptions, LOCAL_TRANSPORT } from '../data/transport'
import { CITIES, PLACES } from '../data/places'
import { formatMoney } from '../data/money'
import { calculateTransportCost } from '../lib/tripBudget'
import { buildDays } from '../lib/tripPlanFormat'

export default function GeneratePlanModal({
  open,
  items,
  tripDays,
  currency,
  selectedTransport: externalSelectedTransport,
  onSelectTransport,
  checkedPrepIds: externalCheckedPrepIds,
  onChangeCheckedPrepIds,
  checkedPlaceIds: externalCheckedPlaceIds,
  onChangeCheckedPlaceIds,
  placeReasons = {},
  onSwapPlace,
  onRemovePlace,
  onAddPlace,
  onReopenWizard,
  onSaveAndView,
  isSaving = false,
  tripName = 'My Cambodia trip',
  onChangeTripName,
  onClose,
  onReorder,
  allPlaces = PLACES,
}) {
  const panelRef = useRef(null)
  const overlayRef = useRef(null)
  const preservedScrollTopRef = useRef(null)
  const previousFocusRef = useRef(null)
  const [internalCheckedPrepIds, setInternalCheckedPrepIds] = useState(new Set())
  const [internalCheckedPlaceIds, setInternalCheckedPlaceIds] = useState(new Set())
  const [orderedItems, setOrderedItems] = useState(items)
  const [expandedGroupIds, setExpandedGroupIds] = useState(() => new Set(['general']))
  const [internalSelectedTransport, setInternalSelectedTransport] = useState({})
  const [addingForCity, setAddingForCity] = useState(null)

  const selectedTransport = externalSelectedTransport ?? internalSelectedTransport
  const checkedPrepIds = externalCheckedPrepIds ?? internalCheckedPrepIds
  const checkedPlaceIds = externalCheckedPlaceIds ?? internalCheckedPlaceIds

  const updateTransportSelection = (from, to, index) => {
    setInternalSelectedTransport(current => {
      const next = {
        ...(externalSelectedTransport ?? current),
        [`${from}-${to}`]: index,
        [`${to}-${from}`]: index,
      }
      onSelectTransport?.(next)
      return next
    })
  }

  useEffect(() => setOrderedItems(items), [items])
  useLayoutEffect(() => {
    if (preservedScrollTopRef.current === null || !overlayRef.current) return
    const scrollTop = preservedScrollTopRef.current
    overlayRef.current.scrollTop = scrollTop
    preservedScrollTopRef.current = null
  }, [orderedItems, items, expandedGroupIds])

  const locations = useMemo(() => [...new Set(orderedItems.map(place => place.city))], [orderedItems])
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
    () => checklistGroups.length > 0 && checklistGroups.every(group => expandedGroupIds.has(group.id)),
    [checklistGroups, expandedGroupIds]
  )
  const totalPrepItems = useMemo(
    () => checklistGroups.reduce((sum, group) => sum + group.items.length, 0),
    [checklistGroups]
  )
  const totalCheckedPrepItems = useMemo(
    () =>
      checklistGroups.reduce(
        (sum, group) => sum + group.items.filter(item => checkedPrepIds.has(item.id)).length,
        0
      ),
    [checklistGroups, checkedPrepIds]
  )

  const preserveScroll = callback => {
    const scrollTop = overlayRef.current?.scrollTop ?? 0
    preservedScrollTopRef.current = scrollTop
    callback()
    window.requestAnimationFrame(() => {
      if (!overlayRef.current) return
      overlayRef.current.scrollTop = scrollTop
      window.requestAnimationFrame(() => {
        if (overlayRef.current) overlayRef.current.scrollTop = scrollTop
      })
    })
  }

  const toggleGroup = groupId => {
    preserveScroll(() => {
      setExpandedGroupIds(current => {
        const next = new Set(current)
        next.has(groupId) ? next.delete(groupId) : next.add(groupId)
        return next
      })
    })
  }

  const toggleAllGroups = () => {
    preserveScroll(() => {
      setExpandedGroupIds(
        allGroupsExpanded ? new Set() : new Set(checklistGroups.map(group => group.id))
      )
    })
  }
  const transportLegs = useMemo(
    () =>
      locations
        .slice(0, -1)
        .map((from, index) => ({
          from,
          to: locations[index + 1],
          options: getTransportOptions(from, locations[index + 1]),
        })),
    [locations]
  )
  const selectedTransportCost = useMemo(
    () => calculateTransportCost(orderedItems, selectedTransport),
    [orderedItems, selectedTransport]
  )

  const toggleChecklistItem = id => {
    const next = new Set(checkedPrepIds)
    next.has(id) ? next.delete(id) : next.add(id)
    setInternalCheckedPrepIds(next)
    onChangeCheckedPrepIds?.(next)
  }

  const togglePlaceItem = id => {
    const next = new Set(checkedPlaceIds)
    next.has(id) ? next.delete(id) : next.add(id)
    setInternalCheckedPlaceIds(next)
    onChangeCheckedPlaceIds?.(next)
  }

  const handleSwap = place => {
    const currentIds = new Set(orderedItems.map(item => item.id))
    const candidates = allPlaces.filter(
      candidate => candidate.city === place.city && !currentIds.has(candidate.id)
    )
    if (!candidates.length) return
    const sameCategory = candidates.filter(candidate => candidate.category === place.category)
    const replacement = (sameCategory.length ? sameCategory : candidates)[0]
    const nextItems = orderedItems.map(item => (item.id === place.id ? replacement : item))
    setOrderedItems(nextItems)
    onSwapPlace ? onSwapPlace(place.id, replacement) : onReorder?.(nextItems)
  }

  const handleRemove = placeId => {
    const nextItems = orderedItems.filter(item => item.id !== placeId)
    setOrderedItems(nextItems)
    onRemovePlace ? onRemovePlace(placeId) : onReorder?.(nextItems)
  }

  const handleAdd = newPlace => {
    const lastIndexInCity = orderedItems.reduce(
      (acc, item, idx) => (item.city === newPlace.city ? idx : acc),
      -1
    )
    const nextItems = [...orderedItems]
    if (lastIndexInCity >= 0) {
      nextItems.splice(lastIndexInCity + 1, 0, newPlace)
    } else {
      nextItems.push(newPlace)
    }
    setOrderedItems(nextItems)
    setAddingForCity(null)
    onAddPlace ? onAddPlace(newPlace, nextItems) : onReorder?.(nextItems)
  }

  const moveCity = (city, direction) => {
    const scrollTop = overlayRef.current?.scrollTop || 0
    preservedScrollTopRef.current = scrollTop
    const groups = locations.map(location => ({
      location,
      places: orderedItems.filter(place => place.city === location),
    }))
    const index = groups.findIndex(group => group.location === city)
    const nextIndex = index + direction
    if (index < 0 || nextIndex < 0 || nextIndex >= groups.length) return
    const nextGroups = [...groups]
    ;[nextGroups[index], nextGroups[nextIndex]] = [nextGroups[nextIndex], nextGroups[index]]
    const nextItems = nextGroups.flatMap(group => group.places)
    setOrderedItems(nextItems)
    onReorder?.(nextItems)
    window.requestAnimationFrame(() => {
      if (!overlayRef.current) return
      overlayRef.current.scrollTop = scrollTop
      window.requestAnimationFrame(() => {
        if (overlayRef.current) overlayRef.current.scrollTop = scrollTop
      })
    })
  }

  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current = document.activeElement
    document.body.style.overflow = 'hidden'
    const timer = window.setTimeout(() => panelRef.current?.querySelector('button, input')?.focus(), 0)
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
      if (event.key !== 'Tab') return
      const focusable = panelRef.current?.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
      )
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = ''
      previousFocusRef.current?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      ref={overlayRef}
      className="itinerary-modal-overlay fixed inset-0 z-[1200] overflow-y-auto bg-[#17302A]/50 p-3 sm:p-6"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checklist-title"
        className="mx-auto my-4 max-w-4xl rounded-[20px] bg-[#F8FAF6] p-5 shadow-2xl sm:my-8 sm:p-8 border border-[#DCE4DA]"
      >
        <div className="flex items-start justify-between gap-5">
          <div>
            <p className="eyebrow text-[#2F6B55]">Ready to travel</p>
            <h2 id="checklist-title" className="mt-2 font-display text-2xl font-bold sm:text-3xl text-[#17302A]">
              Your day-by-day checklist
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {onReopenWizard && (
              <button
                type="button"
                onClick={onReopenWizard}
                className="suggest-secondary"
              >
                <Sparkles size={15} aria-hidden="true" /> Adjust preferences
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full border border-[#DCE4DA] bg-white text-[#17302A] hover:border-[#1F4D3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2A33A]"
              aria-label="Close generated checklist"
            >
              <X aria-hidden="true" size={20} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </button>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="mt-8 rounded-[18px] border border-dashed border-[#C9D3C8] bg-white p-8 text-center">
            <h3 className="font-display text-lg font-bold text-[#17302A]">No places selected yet</h3>
            <p className="mt-2 text-[#4F6358] text-sm">
              Close this window, add some places to your trip, then generate your checklist.
            </p>
          </div>
        ) : (
          <>
            <section className="prep-checklist" aria-labelledby="prep-title">
              <div className="prep-checklist__heading">
                <div>
                  <p className="prep-kicker">A calmer departure</p>
                  <h3 id="prep-title">Before you go</h3>
                </div>
                <div className="prep-checklist__actions">
                  <span className="prep-checklist__total">
                    {totalCheckedPrepItems}/{totalPrepItems} done
                  </span>
                  <button
                    type="button"
                    className="prep-checklist__toggle-all"
                    onMouseDown={event => event.preventDefault()}
                    onClick={toggleAllGroups}
                  >
                    {allGroupsExpanded ? 'Collapse all' : 'Expand all'}
                  </button>
                </div>
              </div>
              {checklistGroups.map(group => {
                const isExpanded = expandedGroupIds.has(group.id)
                const doneCount = group.items.filter(item => checkedPrepIds.has(item.id)).length
                const panelId = `prep-panel-${group.id}`
                return (
                  <div
                    className={`prep-checklist__group${isExpanded ? ' is-open' : ''}`}
                    key={group.id}
                  >
                    <h4 className="prep-checklist__group-heading">
                      <button
                        type="button"
                        className="prep-checklist__trigger"
                        aria-expanded={isExpanded}
                        aria-controls={panelId}
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => toggleGroup(group.id)}
                      >
                        <span className="prep-checklist__trigger-left">
                          <ChevronDown
                            size={16}
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="prep-checklist__chevron"
                            aria-hidden="true"
                          />
                          <span className="prep-checklist__group-title">{group.title}</span>
                        </span>
                        <span className="prep-checklist__group-count">
                          {doneCount}/{group.items.length} done
                        </span>
                      </button>
                    </h4>
                    <div
                      id={panelId}
                      className="prep-checklist__collapse"
                      aria-hidden={!isExpanded}
                    >
                      <div className="prep-checklist__collapse-inner">
                        <div className="prep-checklist__items">
                          {group.items.map(item => (
                            <ChecklistItem
                              key={item.id}
                              item={item}
                              checked={checkedPrepIds.has(item.id)}
                              disabled={!isExpanded}
                              onToggle={toggleChecklistItem}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>

            <section className="transport-section" aria-labelledby="transport-title">
              <div className="transport-section__heading">
                <div>
                  <p className="prep-kicker">Choose your shape</p>
                  <h3 id="transport-title">Your route</h3>
                </div>
                <span>{formatMoney(selectedTransportCost, currency)} est. transport</span>
              </div>
              <p className="transport-disclaimer">
                Your route follows the order of cities in your saved stops. Move a city up or down, then choose how you want to travel between each leg.
              </p>
              <div className="route-rail" aria-label="Selected city route">
                {locations.map((city, index) => (
                  <div className="route-stop" key={city}>
                    <div className="route-stop__node">{index + 1}</div>
                    <b>{city}</b>
                    <div className="route-stop__controls">
                      <button
                        type="button"
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => moveCity(city, -1)}
                        disabled={index === 0}
                        aria-label={`Move ${city} earlier`}
                      >
                        <ArrowUp size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={event => event.preventDefault()}
                        onClick={() => moveCity(city, 1)}
                        disabled={index === locations.length - 1}
                        aria-label={`Move ${city} later`}
                      >
                        <ArrowDown size={14} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      </button>
                    </div>
                    {index < locations.length - 1 && <i className="route-stop__line" />}
                  </div>
                ))}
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
                      legKey={legKey}
                      title={`${leg.from} to ${leg.to}`}
                      options={leg.options}
                      selectedIndex={selectedIdx}
                      onSelect={index => updateTransportSelection(leg.from, leg.to, index)}
                    />
                  )
                })}
              {locations.map(city => (
                <TransportGroup key={city} title={`Around ${city}`} options={LOCAL_TRANSPORT[city] || []} local />
              ))}
            </section>

            <div className="mt-6 space-y-4">
              {buildDays(orderedItems, tripDays).map((day, index) => (
                <section
                  key={index}
                  className="rounded-[18px] border border-[#DCE4DA] bg-white p-4 sm:p-5 shadow-sm"
                  aria-labelledby={`day-${index + 1}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 id={`day-${index + 1}`} className="font-display text-lg font-bold text-[#17302A]">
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
                        <Clock3 aria-hidden="true" size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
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
                      {day.places.map((place) => {
                        const inputId = `check-${place.id}`
                        const reason = placeReasons[place.id]
                        return (
                          <li key={place.id} className="py-3 first:pt-0 last:pb-0">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <label htmlFor={inputId} className="flex min-h-[44px] flex-1 cursor-pointer items-start gap-3">
                                <input
                                  id={inputId}
                                  type="checkbox"
                                  checked={checkedPlaceIds.has(place.id)}
                                  onChange={() => togglePlaceItem(place.id)}
                                  className="mt-1 h-5 w-5 rounded border-[#DCE4DA] accent-[#1F4D3A] focus:ring-2 focus:ring-[#F2A33A]"
                                />
                                <span>
                                  <span className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`font-display font-semibold text-sm text-[#17302A] ${
                                        checkedPlaceIds.has(place.id) ? 'line-through text-[#4F6358]' : ''
                                      }`}
                                    >
                                      {place.name}
                                    </span>
                                    {reason && (
                                      <span className="place-reason-badge">
                                        {reason}
                                      </span>
                                    )}
                                  </span>
                                  <span className="mt-0.5 block text-xs text-[#4F6358]">
                                    {place.city} · {formatMoney(place.cost, currency)} · {place.time}h
                                  </span>
                                  <span className="mt-0.5 block text-xs italic text-[#4F6358]">
                                    Tip: {place.tip}
                                  </span>
                                </span>
                              </label>
                              {(onSwapPlace || onRemovePlace || onReorder) && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    className="plan-stop-action"
                                    onClick={() => handleSwap(place)}
                                    aria-label={`Swap ${place.name}`}
                                    title="Swap for another place in this city"
                                  >
                                    <RefreshCw size={13} aria-hidden="true" /> Swap
                                  </button>
                                  <button
                                    type="button"
                                    className="plan-stop-action plan-stop-action--danger"
                                    onClick={() => handleRemove(place.id)}
                                    aria-label={`Remove ${place.name}`}
                                    title="Remove stop"
                                  >
                                    <Trash2 size={13} aria-hidden="true" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  {day.city && (
                    <div className="mt-3 pt-2 border-t border-dashed border-[#DCE4DA]">
                      {addingForCity === `${index}-${day.city}` ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Add a stop in ${day.city}`}
                            className="admin-select max-w-xs"
                            defaultValue=""
                            onChange={e => {
                              const picked = allPlaces.find(p => p.id === e.target.value)
                              if (picked) handleAdd(picked)
                            }}
                          >
                            <option value="" disabled>
                              Choose a place in {day.city}…
                            </option>
                            {allPlaces
                              .filter(p => p.city === day.city && !orderedItems.some(item => item.id === p.id))
                              .map(p => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({formatMoney(p.cost, currency)} · {p.time}h)
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            className="plan-stop-action"
                            onClick={() => setAddingForCity(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="plan-stop-action"
                          onClick={() => setAddingForCity(`${index}-${day.city}`)}
                        >
                          <Plus size={13} aria-hidden="true" /> Add stop in {day.city}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              ))}
            </div>
            <div className="plan-modal-footer">
              <p className="flex items-center gap-2 text-xs font-medium text-[#1F4D3A]">
                <CheckCircle2 aria-hidden="true" size={18} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                Check off each stop as your trip takes shape.
              </p>
              {onSaveAndView && (
                <div className="plan-modal-footer__save">
                  {onChangeTripName && (
                    <input
                      type="text"
                      aria-label="Trip name"
                      value={tripName}
                      onChange={event => onChangeTripName(event.target.value)}
                      maxLength={80}
                      placeholder="Name your trip"
                      className="plan-modal-footer__input"
                    />
                  )}
                  <button
                    type="button"
                    className="trip-bar__generate-btn"
                    disabled={isSaving}
                    onClick={() =>
                      onSaveAndView({
                        items: orderedItems,
                        selectedTransport,
                        checkedPrepIds: [...checkedPrepIds],
                        checkedPlaceIds: [...checkedPlaceIds],
                        name: tripName,
                      })
                    }
                  >
                    <Save size={16} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                    <span>{isSaving ? 'Saving…' : 'Save and view trip'}</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function ChecklistItem({ item, checked, disabled = false, onToggle }) {
  return (
    <label className={`prep-item${checked ? ' is-checked' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onChange={() => onToggle(item.id)}
      />
      <span>{item.label}</span>
    </label>
  )
}

function TransportGroup({ legKey, title, options, local = false, selectedIndex = 0, onSelect }) {
  const inputRefs = useRef([])
  if (!options.length) return null

  if (local) {
    return (
      <div className="transport-group">
        <h4>{title}</h4>
        <div className="transport-options">
          {options.map(option => (
            <div className="transport-option transport-option--local" key={`${title}-${option.title}`}>
              <div className="transport-option__top">
                <span>{option.mode}</span>
                <b>{option.title}</b>
                <em>{option.cost}</em>
              </div>
              <p>{option.detail}</p>
              <small>{option.fit || 'Reference option'}</small>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const groupName = `transport-${(legKey || title).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`

  const handleKeyDown = (event, index) => {
    const count = options.length
    if (!count) return
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      const next = (index + 1) % count
      onSelect?.(next)
      inputRefs.current[next]?.focus()
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault()
      const prev = (index - 1 + count) % count
      onSelect?.(prev)
      inputRefs.current[prev]?.focus()
    } else if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault()
      onSelect?.(index)
    }
  }

  return (
    <fieldset className="transport-group" role="radiogroup" aria-label={title}>
      <legend>{title}</legend>
      <div className="transport-options">
        {options.map((option, index) => {
          const isSelected = selectedIndex === index
          const inputId = `${groupName}-${index}`
          return (
            <label
              htmlFor={inputId}
              className={`transport-option${isSelected ? ' is-selected' : ''}`}
              key={`${title}-${option.title}`}
            >
              <input
                ref={el => {
                  inputRefs.current[index] = el
                }}
                id={inputId}
                type="radio"
                name={groupName}
                value={index}
                checked={isSelected}
                onChange={() => onSelect?.(index)}
                onKeyDown={event => handleKeyDown(event, index)}
                className="transport-option__radio"
              />
              <div className="transport-option__header">
                <div className="transport-option__top">
                  <span>{option.mode}</span>
                  <b>{option.title}</b>
                  <em>{`${option.time} · ${option.cost}`}</em>
                </div>
                <span className="transport-option__indicator" aria-hidden="true">
                  {isSelected ? (
                    <span className="transport-option__badge">
                      <Check size={13} strokeWidth={2.5} />
                      Selected
                    </span>
                  ) : (
                    <span className="transport-option__dot" />
                  )}
                </span>
              </div>
              <p>{option.detail}</p>
              <small>{option.fit || 'Reference option'}</small>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

function RoutePreviewMap({ locations }) {
  const points = locations.map(city => CITIES.find(item => item.name === city)).filter(Boolean)
  if (points.length < 2) return null
  const coordinates = points.map(city => city.coords)
  return (
    <div className="route-map-wrap">
      <MapContainer
        className="route-map"
        center={[12.5657, 104.991]}
        zoom={6}
        minZoom={5}
        maxZoom={10}
        scrollWheelZoom={false}
        dragging={false}
        doubleClickZoom={false}
        zoomControl={false}
        attributionControl={false}
      >
        <RouteMapSizeFix />
        <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Polyline positions={coordinates} pathOptions={{ color: '#F2A33A', weight: 3, dashArray: '7 8' }} />
        {points.map((city, index) => (
          <CircleMarker
            key={city.name}
            center={city.coords}
            radius={7}
            pathOptions={{ color: '#F8FAF6', weight: 3, fillColor: '#1F4D3A', fillOpacity: 1 }}
          >
            <Tooltip direction="top" offset={[0, -8]} permanent>
              {index + 1}. {city.name}
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
      <p>Approximate planning route · roads and ferry legs may differ</p>
    </div>
  )
}

function RouteMapSizeFix() {
  const map = useMap()

  useEffect(() => {
    const firstFrame = window.requestAnimationFrame(() => map.invalidateSize({ pan: false }))
    return () => window.cancelAnimationFrame(firstFrame)
  })

  return null
}

export { ChecklistItem, TransportGroup, RoutePreviewMap }

