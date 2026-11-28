import { useState } from 'react'
import { Check, Sparkles, X } from 'lucide-react'
import {
  COMPANION_OPTIONS,
  generateTripFromPreferences,
  INTEREST_OPTIONS,
  PACE_CONFIG,
  STARTING_CITIES,
} from '../lib/tripGenerator'

const DAY_PRESETS = [2, 3, 5, 7, 10, 14]
const BUDGET_TIERS = [
  { id: 'value', label: '$ Value', desc: 'Guesthouses, local buses & street food' },
  { id: 'comfort', label: '$$ Comfort', desc: 'Boutique stays & flexible transfers' },
  { id: 'flash', label: '$$$ Splash', desc: 'Private drivers & standout dining' },
]

export default function PlanMyTripModal({
  open,
  initialPreferences,
  catalog,
  onApplyGeneratedTrip,
  onClose,
}) {
  const [days, setDays] = useState(initialPreferences?.days || 5)
  const [tier, setTier] = useState(initialPreferences?.tier || 'value')
  const [interests, setInterests] = useState(
    initialPreferences?.interests?.length
      ? initialPreferences.interests
      : ['Sights', 'Food', 'local-go-to']
  )
  const [pace, setPace] = useState(initialPreferences?.pace || 'balanced')
  const [companions, setCompanions] = useState(initialPreferences?.companions || 'couple')
  const [startCity, setStartCity] = useState(initialPreferences?.startCity || 'Siem Reap')
  const [singleCityOnly, setSingleCityOnly] = useState(Boolean(initialPreferences?.singleCityOnly))
  const [feedback, setFeedback] = useState(null)

  if (!open) return null

  const toggleInterest = id => {
    setFeedback(null)
    setInterests(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id]
    )
  }

  const handleGenerate = event => {
    event.preventDefault()
    const preferences = {
      days,
      tier,
      interests,
      pace,
      companions,
      startCity,
      singleCityOnly,
    }
    const result = generateTripFromPreferences(preferences, catalog)
    if (!result.ok) {
      setFeedback(result)
      return
    }
    setFeedback(null)
    onApplyGeneratedTrip(result)
  }

  return (
    <div
      className="suggest-backdrop"
      onMouseDown={event => event.target === event.currentTarget && onClose()}
    >
      <section
        className="suggest-modal plan-wizard-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-wizard-title"
      >
        <header className="suggest-modal__head">
          <div>
            <p className="eyebrow">Tailored itinerary</p>
            <h3 id="plan-wizard-title">Plan my trip for me</h3>
          </div>
          <button
            type="button"
            className="sheet-close"
            onClick={onClose}
            aria-label="Close trip questionnaire"
          >
            <X size={20} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          </button>
        </header>

        <form className="suggest-modal__body suggest-form-body" onSubmit={handleGenerate}>
          <fieldset>
            <legend>
              1. How many days? <small>{days} {days === 1 ? 'day' : 'days'}</small>
            </legend>
            <div className="suggest-chips" role="group" aria-label="Trip length in days">
              {DAY_PRESETS.map(preset => (
                <button
                  type="button"
                  key={preset}
                  className={`chip${days === preset ? ' is-selected' : ''}`}
                  aria-pressed={days === preset}
                  onClick={() => { setDays(preset); setFeedback(null) }}
                >
                  {days === preset && <Check size={14} aria-hidden="true" />}
                  {preset} days
                </button>
              ))}
              <button
                type="button"
                className="chip"
                onClick={() => setDays(d => Math.max(1, d - 1))}
                aria-label="One fewer day"
              >
                −1d
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => setDays(d => Math.min(21, d + 1))}
                aria-label="One more day"
              >
                +1d
              </button>
            </div>
          </fieldset>

          <fieldset>
            <legend>2. Starting city & scope</legend>
            <div className="suggest-chips" role="group" aria-label="Starting city">
              {STARTING_CITIES.map(city => (
                <button
                  type="button"
                  key={city}
                  className={`chip${startCity === city ? ' is-selected' : ''}`}
                  aria-pressed={startCity === city}
                  onClick={() => { setStartCity(city); setFeedback(null) }}
                >
                  {startCity === city && <Check size={14} aria-hidden="true" />}
                  {city}
                </button>
              ))}
            </div>
            <div className="mt-1">
              <button
                type="button"
                className={`chip${singleCityOnly ? ' is-selected' : ''}`}
                aria-pressed={singleCityOnly}
                onClick={() => setSingleCityOnly(v => !v)}
              >
                {singleCityOnly && <Check size={14} aria-hidden="true" />}
                Stay in {startCity} only (no intercity travel)
              </button>
            </div>
          </fieldset>

          <fieldset>
            <legend>3. Budget tier</legend>
            <div className="suggest-chips" role="group" aria-label="Budget tier">
              {BUDGET_TIERS.map(option => (
                <button
                  type="button"
                  key={option.id}
                  className={`chip${tier === option.id ? ' is-selected' : ''}`}
                  aria-pressed={tier === option.id}
                  onClick={() => { setTier(option.id); setFeedback(null) }}
                >
                  {tier === option.id && <Check size={14} aria-hidden="true" />}
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend>
              4. What interests you? <small>Pick as many as you like</small>
            </legend>
            <div className="suggest-chips" role="group" aria-label="Interests">
              {INTEREST_OPTIONS.map(option => {
                const selected = interests.includes(option.id)
                return (
                  <button
                    type="button"
                    key={option.id}
                    className={`chip${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleInterest(option.id)}
                  >
                    {selected && <Check size={14} aria-hidden="true" />}
                    {option.label}
                  </button>
                )
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend>5. Pace & travel companions</legend>
            <div className="suggest-chips" role="group" aria-label="Trip pace">
              {Object.entries(PACE_CONFIG).map(([key, cfg]) => (
                <button
                  type="button"
                  key={key}
                  className={`chip${pace === key ? ' is-selected' : ''}`}
                  aria-pressed={pace === key}
                  onClick={() => { setPace(key); setFeedback(null) }}
                >
                  {pace === key && <Check size={14} aria-hidden="true" />}
                  {cfg.label} pace
                </button>
              ))}
            </div>
            <div className="suggest-chips mt-1" role="group" aria-label="Who is traveling">
              {COMPANION_OPTIONS.map(option => (
                <button
                  type="button"
                  key={option.id}
                  className={`chip${companions === option.id ? ' is-selected' : ''}`}
                  aria-pressed={companions === option.id}
                  onClick={() => { setCompanions(option.id); setFeedback(null) }}
                >
                  {companions === option.id && <Check size={14} aria-hidden="true" />}
                  {option.label}
                </button>
              ))}
            </div>
          </fieldset>

          {feedback && !feedback.ok && (
            <div className="suggest-warning" role="alert">
              <b>{feedback.message}</b>
              {feedback.suggestions?.length > 0 && (
                <ul>
                  {feedback.suggestions.map(tip => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#DCE4DA]">
            <small className="text-xs text-[#4F6358]">
              Rest days are added every 5th day on 5+ day trips and after overland legs over 5 hours.
            </small>
            <button type="submit" className="suggest-primary">
              <Sparkles size={16} aria-hidden="true" /> Build my itinerary
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
