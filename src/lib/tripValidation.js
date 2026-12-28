import { PLACES } from '../data/places'
import { CURRENCIES } from '../data/money'
import { isValidIsoDate } from '../data/travelInfo'

// Mirrors server/index.cjs's validateTrip limits (allowedTiers, days 1-21, name
// length, placeIds capped at 100). The server stays CommonJS and this stays
// ESM, so these are two files sharing the same literal limits, not a single
// shared module across the Node/browser boundary — keep them in sync by hand.
export const ALLOWED_TIERS = new Set(['value', 'comfort', 'flash'])
// Approved community picks (ids like community-12) are loaded from the API after startup, so they pass here and are resolved later.
const COMMUNITY_ID = /^community-\d+$/
const PLACES_BY_ID = new Map(PLACES.map(place => [place.id, place]))

export function parseTrip(raw) {
  if (!raw || typeof raw !== 'object') return null
  const days = Number(raw.days)
  const partySize = Number(raw.partySize)
  const placeIds = Array.isArray(raw.placeIds)
    ? [...new Set(raw.placeIds.filter(id => typeof id === 'string' && (PLACES_BY_ID.has(id) || COMMUNITY_ID.test(id))))].slice(0, 100)
    : []
  const result = {
    placeIds,
    days: Number.isInteger(days) && days >= 1 && days <= 21 ? days : 5,
    tier: ALLOWED_TIERS.has(raw.tier) ? raw.tier : 'value',
    currency: typeof raw.currency === 'string' && CURRENCIES[raw.currency] ? raw.currency : 'USD',
    partySize: Number.isInteger(partySize) && partySize >= 1 && partySize <= 20 ? partySize : 1,
  }
  if (isValidIsoDate(raw.startDate)) result.startDate = raw.startDate
  if (raw.dayAssignments && typeof raw.dayAssignments === 'object' && !Array.isArray(raw.dayAssignments)) {
    const clean = {}
    for (const [key, val] of Object.entries(raw.dayAssignments).slice(0, 100)) {
      const dayNum = Number(val)
      if (Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 21) clean[key] = dayNum
    }
    if (Object.keys(clean).length) result.dayAssignments = clean
  }
  return result
}

export function placesFromIds(placeIds) {
  return placeIds.map(id => PLACES_BY_ID.get(id)).filter(Boolean)
}
