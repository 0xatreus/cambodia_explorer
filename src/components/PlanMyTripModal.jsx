import { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Calendar, Check, Sparkles, X } from 'lucide-react'
import {
  COMPANION_OPTIONS,
  generateTripFromPreferences,
  INTEREST_OPTIONS,
  PACE_CONFIG,
  STARTING_CITIES,
} from '../lib/tripGenerator'
import { calculateTripTotal } from '../lib/tripBudget'
import { formatMoney, PRICE_FRESHNESS_NOTE } from '../data/money'

const DAY_PRESETS = [2, 3, 5, 7, 10, 14]
const BUDGET_TIERS = [
  { id: 'value', label: '$ Value', desc: 'Guesthouses, local buses & street food' },
  { id: 'comfort', label: '$$ Comfort', desc: 'Boutique stays & flexible transfers' },
  { id: 'flash', label: '$$$ Splash', desc: 'Private drivers & standout dining' },
]
const WIZARD_STEPS = [
  { id: 1, title: 'Length' },
  { id: 2, title: 'Start' },
  { id: 3, title: 'Budget' },
  { id: 4, title: 'Interests' },
  { id: 5, title: 'Pace' },
]

export default function PlanMyTripModal({
  open,
  initialPreferences,
  catalog,
  currency = 'USD',
  partySize = 1,
  initialStartDate = '',
  onApplyGeneratedTrip,
  onClose,
}) {
  const [step, setStep] = useState(1)
  const [days, setDays] = useState(initialPreferences?.days || 5)
  const [startDate, setStartDate] = useState(initialStartDate || '')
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

  const preview = useMemo(() => {
    const result = generateTripFromPreferences(
      { days, tier, interests, pace, companions, startCity, singleCityOnly },
      catalog
    )
    if (!result.ok) {
      return { ok: false, total: null, avgHours: 0, cities: [], stopCount: 0 }
    }
    const budget = calculateTripTotal({
      items: result.items,
      tier,
      days,
      partySize,
      selectedTransport: {},
    })
    const activeDays = result.dayPlan.filter(d => d.places.length > 0)
    const avgHours = activeDays.length
      ? (activeDays.reduce((s, d) => s + d.hours, 0) / activeDays.length).toFixed(1)
      : '0'
    return {
      ok: true,
      result,
      groupTotal: budget.groupTotal,
      perPerson: budget.total,
      avgHours,
      cities: result.cities,
      stopCount: result.items.length,
    }
  }, [days, tier, interests, pace, companions, startCity, singleCityOnly, catalog, partySize])

  if (!open) return null

  const toggleInterest = id => {
    setFeedback(null)
    setInterests(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id]
    )
  }

  const handleGenerate = event => {
    event.preventDefault()
    if (step < 5) {
      setStep(current => Math.min(5, current + 1))
      return
    }
    if (!preview.ok) {
      const result = generateTripFromPreferences(
        { days, tier, interests, pace, companions, startCity, singleCityOnly },
        catalog
      )
      setFeedback(result)
      return
    }
    setFeedback(null)
    onApplyGeneratedTrip({ ...preview.result, startDate: startDate || '' })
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
            <p className="eyebrow">Step {step} of 5 · Tailored itinerary</p>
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

        <nav className="wizard-steps" aria-label="Wizard steps">
          {WIZARD_STEPS.map(item => (
            <button
              type="button"
              key={item.id}
              className={`wizard-step${step === item.id ? ' is-current' : ''}${item.id < step ? ' is-done' : ''}`}
              aria-current={step === item.id ? 'step' : undefined}
              onClick={() => setStep(item.id)}
            >
              <span>{item.id < step ? <Check size={12} strokeWidth={3} /> : item.id}</span>
              <em>{item.title}</em>
            </button>
          ))}
        </nav>

        <div className="wizard-preview-strip" role="status" aria-live="polite">
          {preview.ok ? (
            <>
              <div>
                <strong>{formatMoney(preview.groupTotal, currency)}</strong>
                <small>est. · {preview.stopCount} stops · {preview.cities.length} {preview.cities.length === 1 ? 'city' : 'cities'}</small>
              </div>
              <div className="wizard-preview-strip__right">
                <span>~{preview.avgHours}h/active day</span>
                <small>{PRICE_FRESHNESS_NOTE}</small>
              </div>
            </>
          ) : (
            <p>Adjust your filters to see an estimated route &amp; cost.</p>
          )}
        </div>

        <form className="suggest-modal__body suggest-form-body" onSubmit={handleGenerate}>
          {step === 1 && (
            <fieldset>
              <legend>
                How many days? <small>{days} {days === 1 ? 'day' : 'days'}</small>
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
              <label className="wizard-date-field">
                <span><Calendar size={14} aria-hidden="true" /> Start date (optional — adds season &amp; holiday notes)</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={event => setStartDate(event.target.value)}
                />
              </label>
            </fieldset>
          )}

          {step === 2 && (
            <fieldset>
              <legend>Starting city &amp; scope</legend>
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
              <div className="mt-2">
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
          )}

          {step === 3 && (
            <fieldset>
              <legend>Budget tier</legend>
              <div className="wizard-tier-grid" role="group" aria-label="Budget tier">
                {BUDGET_TIERS.map(option => (
                  <button
                    type="button"
                    key={option.id}
                    className={`wizard-tier-card${tier === option.id ? ' is-selected' : ''}`}
                    aria-pressed={tier === option.id}
                    onClick={() => { setTier(option.id); setFeedback(null) }}
                  >
                    <strong>{option.label}</strong>
                    <span>{option.desc}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {step === 4 && (
            <fieldset>
              <legend>
                What interests you? <small>Pick as many as you like</small>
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
          )}

          {step === 5 && (
            <fieldset>
              <legend>Pace &amp; travel companions</legend>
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
              <div className="suggest-chips mt-2" role="group" aria-label="Who is traveling">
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
              <small className="block mt-3 text-xs text-[#4F6358]">
                Rest days are added every 5th day on 5+ day trips and after overland legs over 5 hours.
              </small>
            </fieldset>
          )}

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

          <div className="wizard-nav-footer">
            <button
              type="button"
              className="suggest-secondary"
              disabled={step === 1}
              onClick={() => setStep(current => Math.max(1, current - 1))}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Back
            </button>
            <div className="flex items-center gap-2">
              {step < 5 && (
                <button
                  type="button"
                  className="plan-stop-action"
                  onClick={() => {
                    if (!preview.ok) {
                      setFeedback(generateTripFromPreferences({ days, tier, interests, pace, companions, startCity, singleCityOnly }, catalog))
                      return
                    }
                    onApplyGeneratedTrip({ ...preview.result, startDate: startDate || '' })
                  }}
                >
                  Skip to plan
                </button>
              )}
              <button type="submit" className="suggest-primary">
                {step < 5 ? (
                  <>Next <ArrowRight size={16} aria-hidden="true" /></>
                ) : (
                  <><Sparkles size={16} aria-hidden="true" /> Build my itinerary</>
                )}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}
