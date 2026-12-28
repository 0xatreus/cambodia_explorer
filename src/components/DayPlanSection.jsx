import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calendar,
  CalendarPlus,
  Car,
  Clock3,
  ExternalLink,
  Navigation,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
} from 'lucide-react'
import { formatMoney, PRICE_FRESHNESS_NOTE } from '../data/money'
import { buildTripIcs, getDateRangeInfo, googleMapsUrl } from '../data/travelInfo'
import { buildDays } from '../lib/tripPlanFormat'
import DriverCardModal from './DriverCardModal'

export default function DayPlanSection({
  items,
  tripDays,
  currency,
  tier = 'value',
  tripName = 'My Cambodia trip',
  startDate = '',
  onChangeStartDate,
  dayAssignments = {},
  onMovePlaceToDay,
  onResetDayAssignments,
  checkedPlaceIds,
  onTogglePlace,
  placeReasons = {},
  readOnly = false,
  idPrefix = 'plan',
  allPlaces = [],
  onSwap,
  onRemove,
  onAdd,
  onNotify,
}) {
  const [addingForKey, setAddingForKey] = useState(null)
  const [driverPlace, setDriverPlace] = useState(null)

  const dayPlans = useMemo(
    () => buildDays(items, tripDays, { dayAssignments, startDate }),
    [items, tripDays, dayAssignments, startDate]
  )
  const dateInfo = useMemo(
    () => (startDate ? getDateRangeInfo(startDate, dayPlans.length) : null),
    [startDate, dayPlans.length]
  )
  const hasCustomAssignments = Object.keys(dayAssignments || {}).length > 0

  const handleExportIcs = () => {
    if (!startDate) return
    const ics = buildTripIcs({ name: tripName, startDate, dayPlans, currency, tier })
    if (!ics) return
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${(tripName || 'cambodia-trip').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`
    link.click()
    URL.revokeObjectURL(url)
    onNotify?.('Calendar (.ics) file downloaded.')
  }

  const jumpToDay = dayNum => {
    const el = document.getElementById(`${idPrefix}-day-${dayNum}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <section className="day-plan-section" aria-label="Day-by-day itinerary">
      <div className="day-plan-toolbar">
        <div className="day-plan-toolbar__heading">
          <p className="prep-kicker">Your itinerary first</p>
          <h3>Day-by-day plan</h3>
          <small className="price-freshness">{PRICE_FRESHNESS_NOTE}</small>
        </div>

        <div className="day-plan-toolbar__controls">
          {!readOnly && onChangeStartDate && (
            <label className="start-date-control">
              <Calendar size={14} aria-hidden="true" />
              <span>Start date</span>
              <input
                type="date"
                value={startDate || ''}
                onChange={event => onChangeStartDate(event.target.value || '')}
              />
            </label>
          )}
          {startDate && (
            <button type="button" className="suggest-secondary" onClick={handleExportIcs}>
              <CalendarPlus size={15} aria-hidden="true" /> Export .ics
            </button>
          )}
          {!readOnly && hasCustomAssignments && onResetDayAssignments && (
            <button type="button" className="plan-stop-action" onClick={onResetDayAssignments}>
              Auto-schedule days
            </button>
          )}
        </div>
      </div>

      {dateInfo && (
        <div className={`season-banner season-banner--${dateInfo.season.id}`} role="region" aria-label="Season and holiday notes">
          <div className="season-banner__row">
            <Sun size={16} aria-hidden="true" />
            <p>
              <strong>{dateInfo.season.label}:</strong> {dateInfo.season.note}
              {dateInfo.firstDaySun && (
                <span className="season-banner__sun">
                  {' '}Sunrise ~{dateInfo.firstDaySun.sunrise} · Sunset ~{dateInfo.firstDaySun.sunset}
                </span>
              )}
            </p>
          </div>
          {dateInfo.holidays.length > 0 && (
            <ul className="season-banner__holidays">
              {dateInfo.holidays.map(holiday => (
                <li key={holiday.name}>
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span><strong>{holiday.name}</strong> ({holiday.date}) — {holiday.note}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {dayPlans.length > 1 && (
        <nav className="day-jump-bar" aria-label="Jump to day">
          {dayPlans.map((day, index) => {
            const dayNum = index + 1
            return (
              <button
                type="button"
                key={dayNum}
                className={`day-jump-chip${day.overloaded ? ' is-warn' : ''}${day.places.length === 0 ? ' is-rest' : ''}`}
                onClick={() => jumpToDay(dayNum)}
              >
                <span>Day {dayNum}</span>
                {day.dateLabel && <small>{day.dateLabel.split(',')[0]}</small>}
                {day.overloaded && <AlertTriangle size={12} aria-label="Heavy day" />}
              </button>
            )
          })}
        </nav>
      )}

      <div className="mt-4 space-y-4">
        {dayPlans.map((day, index) => {
          const dayNum = index + 1
          const headingId = `${idPrefix}-day-${dayNum}`
          return (
            <section
              key={dayNum}
              id={headingId}
              className={`day-card rounded-[18px] border bg-white p-4 sm:p-5 shadow-sm${day.overloaded ? ' border-[#E39A2D]' : ' border-[#DCE4DA]'}`}
              aria-labelledby={`${headingId}-title`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 id={`${headingId}-title`} className="font-display text-lg font-bold text-[#17302A]">
                    Day {dayNum}
                  </h3>
                  {day.dateLabel && (
                    <span className="rounded-full bg-[#F2F5EF] px-2.5 py-0.5 text-xs font-semibold text-[#4F6358]">
                      {day.dateLabel}
                    </span>
                  )}
                  {day.city && (
                    <span className="rounded-full bg-[#E7EDD4] px-2.5 py-0.5 text-xs font-semibold text-[#1F4D3A]">
                      {day.city}
                    </span>
                  )}
                  {day.overloaded && (
                    <span className="day-overload-badge" role="note">
                      <AlertTriangle size={12} aria-hidden="true" /> Heavy day ({day.hours}h planned)
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  {day.sunrise && (
                    <span className="text-xs text-[#4F6358] flex items-center gap-1" title="Approximate sunrise & sunset">
                      <Sun size={13} aria-hidden="true" /> {day.sunrise}–{day.sunset}
                    </span>
                  )}
                  {day.places.length > 0 && (
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[#4F6358]">
                      <Clock3 aria-hidden="true" size={15} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      {day.hours}h · {formatMoney(day.cost, currency)}
                    </p>
                  )}
                </div>
              </div>

              {day.holiday && (
                <p className="mt-2 rounded-lg bg-[#FFF3DC] px-3 py-1.5 text-xs font-medium text-[#8C531B] flex items-center gap-1.5">
                  <AlertTriangle size={13} aria-hidden="true" />
                  <span><strong>{day.holiday.name}:</strong> {day.holiday.note}</span>
                </p>
              )}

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
                <ul className="mt-4 space-y-3">
                  {day.places.map((place, pIdx) => {
                    const inputId = `${idPrefix}-check-${place.id}`
                    const reason = placeReasons[place.id]
                    const dist = day.distances?.[pIdx]
                    return (
                      <li key={place.id} className="day-stop-item">
                        {dist && (
                          <div className="day-stop-distance" aria-label={`About ${dist.label} from previous stop`}>
                            <Navigation size={11} aria-hidden="true" />
                            <span>{dist.label} · ~{dist.approxDriveMin} min</span>
                          </div>
                        )}
                        <div className="flex flex-wrap items-start justify-between gap-3 pt-2 border-t border-[#DCE4DA] first:border-t-0">
                          <label htmlFor={inputId} className="flex min-h-[44px] flex-1 min-w-[200px] cursor-pointer items-start gap-3">
                            <input
                              id={inputId}
                              type="checkbox"
                              disabled={readOnly}
                              checked={checkedPlaceIds.has(place.id)}
                              onChange={() => onTogglePlace(place.id)}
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

                          <div className="day-stop-actions">
                            <a
                              href={googleMapsUrl(place)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="plan-stop-action"
                              aria-label={`Open ${place.name} in Google Maps`}
                            >
                              <ExternalLink size={13} aria-hidden="true" /> Maps
                            </a>
                            <button
                              type="button"
                              className="plan-stop-action"
                              onClick={() => setDriverPlace(place)}
                              aria-label={`Show ${place.name} to driver`}
                            >
                              <Car size={13} aria-hidden="true" /> Driver
                            </button>
                            {!readOnly && onMovePlaceToDay && dayPlans.length > 1 && (
                              <select
                                aria-label={`Move ${place.name} to day`}
                                className="plan-day-select"
                                value={dayNum}
                                onChange={event => onMovePlaceToDay(place.id, Number(event.target.value), dayPlans)}
                              >
                                {dayPlans.map((_, targetIdx) => (
                                  <option key={targetIdx + 1} value={targetIdx + 1}>
                                    Day {targetIdx + 1}
                                  </option>
                                ))}
                              </select>
                            )}
                            {!readOnly && onSwap && (
                              <button
                                type="button"
                                className="plan-stop-action"
                                onClick={() => onSwap(place)}
                                aria-label={`Swap ${place.name}`}
                                title="Swap for another place in this city"
                              >
                                <RefreshCw size={13} aria-hidden="true" /> Swap
                              </button>
                            )}
                            {!readOnly && onRemove && (
                              <button
                                type="button"
                                className="plan-stop-action plan-stop-action--danger"
                                onClick={() => onRemove(place.id)}
                                aria-label={`Remove ${place.name}`}
                                title="Remove stop"
                              >
                                <Trash2 size={13} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}

              {!readOnly && onAdd && day.city && (
                <div className="mt-3 pt-2 border-t border-dashed border-[#DCE4DA]">
                  {addingForKey === `${index}-${day.city}` ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Add a stop in ${day.city}`}
                        className="admin-select max-w-xs"
                        defaultValue=""
                        onChange={e => {
                          const picked = allPlaces.find(p => p.id === e.target.value)
                          if (picked) {
                            onAdd(picked, dayNum)
                            setAddingForKey(null)
                          }
                        }}
                      >
                        <option value="" disabled>
                          Choose a place in {day.city}…
                        </option>
                        {allPlaces
                          .filter(p => p.city === day.city && !items.some(item => item.id === p.id))
                          .map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({formatMoney(p.cost, currency)} · {p.time}h)
                            </option>
                          ))}
                      </select>
                      <button type="button" className="plan-stop-action" onClick={() => setAddingForKey(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="plan-stop-action"
                      onClick={() => setAddingForKey(`${index}-${day.city}`)}
                    >
                      <Plus size={13} aria-hidden="true" /> Add stop in {day.city}
                    </button>
                  )}
                </div>
              )}
            </section>
          )
        })}
      </div>

      <DriverCardModal place={driverPlace} onClose={() => setDriverPlace(null)} />
    </section>
  )
}
