import { CITIES, PLACES } from '../data/places'
import { getTransportOptions } from '../data/transport'
import { haversineMeters } from './geo'

export const PACE_CONFIG = {
  relaxed: { maxHoursPerDay: 4.5, maxPlacesPerDay: 2, label: 'Relaxed' },
  balanced: { maxHoursPerDay: 6.5, maxPlacesPerDay: 3, label: 'Balanced' },
  packed: { maxHoursPerDay: 8.5, maxPlacesPerDay: 4, label: 'Packed' },
}

export const INTEREST_OPTIONS = [
  { id: 'Sights', label: 'Temples & Sights', kind: 'category', matchLabel: 'temples & sights' },
  { id: 'Food', label: 'Food & Markets', kind: 'category', matchLabel: 'food & markets' },
  { id: 'Nature', label: 'Nature & Coast', kind: 'category', matchLabel: 'nature & coast' },
  { id: 'Activities', label: 'Hands-on Activities', kind: 'category', matchLabel: 'activities' },
  { id: 'historical', label: 'History & Heritage', kind: 'tag', matchLabel: 'history' },
  { id: 'hidden', label: 'Hidden Gems', kind: 'tag', matchLabel: 'hidden gems' },
  { id: 'local-go-to', label: 'Local Favourites', kind: 'tag', matchLabel: 'local favourites' },
  { id: 'culture', label: 'Arts & Culture', kind: 'tag', matchLabel: 'arts & culture' },
  { id: 'ethical-wildlife', label: 'Ethical Wildlife', kind: 'tag', matchLabel: 'ethical wildlife' },
  { id: 'viral', label: 'Iconic Highlights', kind: 'tag', matchLabel: 'iconic highlights' },
]

export const COMPANION_OPTIONS = [
  { id: 'solo', label: 'Solo', preferredTags: ['local-go-to', 'hidden', 'culture'] },
  { id: 'couple', label: 'Couple', preferredTags: ['nature', 'food', 'hidden'] },
  { id: 'family', label: 'Family', preferredTags: ['must-see', 'culture', 'ethical-wildlife'] },
  { id: 'friends', label: 'Friends', preferredTags: ['viral', 'local-go-to', 'food'] },
]

export const STARTING_CITIES = [
  'Siem Reap',
  'Phnom Penh',
  'Kampot',
  'Battambang',
  'Koh Rong',
  'Kep',
  'Kratie',
  'Mondulkiri',
]

const INTEREST_MAP = new Map(INTEREST_OPTIONS.map(opt => [opt.id, opt]))
const CITY_MAP = new Map(CITIES.map(city => [city.name, city]))

function parseHours(timeText) {
  if (!timeText || typeof timeText !== 'string') return 4
  const match = timeText.match(/(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?))?\s*h/i)
  if (!match) return 4
  const low = Number(match[1])
  const high = match[2] ? Number(match[2]) : low
  return (low + high) / 2
}

function estimateLegHours(fromCity, toCity) {
  if (!fromCity || !toCity || fromCity === toCity) return 0
  const options = getTransportOptions(fromCity, toCity)
  if (options.length > 0) return parseHours(options[0].time)
  const from = CITY_MAP.get(fromCity)
  const to = CITY_MAP.get(toCity)
  if (!from?.coords || !to?.coords) return 4.5
  const km = haversineMeters(from.coords[0], from.coords[1], to.coords[0], to.coords[1]) / 1000
  return Math.max(2, Math.round((km / 45) * 10) / 10)
}

function scorePlace(place, prefs) {
  const {
    tier = 'value',
    maxCostPerPlace,
    interests = [],
    pace = 'balanced',
    companions = 'solo',
  } = prefs || {}

  if (maxCostPerPlace != null && place.cost > maxCostPerPlace) {
    return { score: -1, matchedInterests: [], reasons: [] }
  }

  const allTags = new Set([
    ...(place.tags || []),
    ...(place.vibeTags || []),
    ...(place.dietaryTags || []),
  ])

  const matched = []
  let interestScore = 0
  for (const interest of interests) {
    const meta = INTEREST_MAP.get(interest)
    const label = meta ? meta.matchLabel : interest.toLowerCase()
    if (place.category === interest || place.category.toLowerCase() === interest.toLowerCase()) {
      interestScore += 12
      matched.push(label)
    } else if (
      allTags.has(interest) ||
      (interest === 'nature' && place.category === 'Nature') ||
      (interest === 'food' && place.category === 'Food')
    ) {
      interestScore += 10
      matched.push(label)
    }
  }

  const reasons = []
  if (matched.length > 0) {
    reasons.push(`matches: ${[...new Set(matched)].slice(0, 3).join(', ')}`)
  }

  let budgetScore = 0
  if (tier === 'value') {
    if (place.cost === 0) {
      budgetScore += 8
      reasons.push('free stop for value budget')
    } else if (place.cost <= 12) {
      budgetScore += 6
      reasons.push('budget-friendly')
    } else if (place.cost <= 25) {
      budgetScore += 2
    } else {
      budgetScore -= 6
    }
  } else if (tier === 'comfort') {
    budgetScore += place.cost <= 30 ? 5 : 2
  } else if (tier === 'flash') {
    if (place.cost >= 18) {
      budgetScore += 6
      reasons.push('signature experience')
    } else {
      budgetScore += 3
    }
  }

  let paceScore = 0
  if (pace === 'relaxed') {
    if (place.time <= 3) {
      paceScore += 4
      reasons.push('unhurried pace')
    } else if (place.time >= 6) {
      paceScore -= 3
    }
  } else if (pace === 'packed') {
    if (place.time <= 2.5) paceScore += 3
  } else {
    paceScore += 2
  }

  const companionMeta = COMPANION_OPTIONS.find(opt => opt.id === companions)
  let companionScore = 0
  if (companionMeta) {
    for (const tag of companionMeta.preferredTags) {
      if (allTags.has(tag)) companionScore += 3
    }
  }

  const mustSeeBonus = allTags.has('must-see') ? 3 : 0
  if (!matched.length && mustSeeBonus > 0) {
    reasons.push('essential regional highlight')
  }

  const totalScore = interestScore + budgetScore + paceScore + companionScore + mustSeeBonus
  const reason = reasons[0] || `great fit in ${place.city}`

  return {
    score: totalScore,
    matchedInterests: [...new Set(matched)],
    reason,
  }
}

export function orderCitiesGeographically(cities, startCity) {
  const unique = [...new Set(cities)]
  if (unique.length <= 1) return unique
  const remaining = new Set(unique)
  const ordered = []
  let current = remaining.has(startCity) ? startCity : unique[0]
  ordered.push(current)
  remaining.delete(current)

  while (remaining.size > 0) {
    const currentCoords = CITY_MAP.get(current)?.coords
    let bestCity = null
    let bestDist = Infinity
    for (const candidate of remaining) {
      const candidateCoords = CITY_MAP.get(candidate)?.coords
      let dist =
        currentCoords && candidateCoords
          ? haversineMeters(currentCoords[0], currentCoords[1], candidateCoords[0], candidateCoords[1])
          : 999999
      if (getTransportOptions(current, candidate).length > 0) dist *= 0.8
      if (dist < bestDist) {
        bestDist = dist
        bestCity = candidate
      }
    }
    ordered.push(bestCity)
    remaining.delete(bestCity)
    current = bestCity
  }

  return ordered
}

export function generateTripFromPreferences(preferences = {}, catalog = PLACES) {
  const days = Math.max(1, Math.min(21, Number(preferences.days) || 5))
  const tier = ['value', 'comfort', 'flash'].includes(preferences.tier) ? preferences.tier : 'value'
  const pace = PACE_CONFIG[preferences.pace] ? preferences.pace : 'balanced'
  const paceRules = PACE_CONFIG[pace]
  const interests = Array.isArray(preferences.interests) ? preferences.interests : []
  const companions = preferences.companions || 'solo'
  const startCity = preferences.startCity || 'Siem Reap'
  const singleCityOnly = Boolean(preferences.singleCityOnly) || days <= 2
  const maxCostPerPlace =
    preferences.maxCostPerPlace != null ? Number(preferences.maxCostPerPlace) : null
  // Soft preference: places the traveller already has are ranked after fresh alternatives (used by "Shuffle stops").
  const excludeIds = new Set(Array.isArray(preferences.excludeIds) ? preferences.excludeIds : [])

  const scored = catalog
    .map(place => {
      const result = scorePlace(place, { tier, maxCostPerPlace, interests, pace, companions })
      return { place, ...result }
    })
    .filter(entry => entry.score >= 0)

  if (scored.length === 0) {
    return {
      ok: false,
      message: 'No places matched your budget and filter constraints.',
      suggestions: [
        'Try raising your budget tier from Value to Comfort.',
        'Select broader interests such as Temples & Sights, Nature & Coast, or Local Favourites.',
      ],
      items: [],
      dayPlan: [],
      placeReasons: {},
      cities: [],
    }
  }

  const matchedInterests =
    interests.length > 0 ? scored.filter(entry => entry.matchedInterests.length > 0) : scored

  if (interests.length > 0 && matchedInterests.length === 0) {
    return {
      ok: false,
      message: 'We could not find enough places matching those exact interests.',
      suggestions: [
        'Add another interest tag (such as Local Favourites, History & Heritage, or Nature & Coast).',
        'Try starting in Siem Reap or Phnom Penh for the widest variety of stops.',
      ],
      items: [],
      dayPlan: [],
      placeReasons: {},
      cities: [],
    }
  }

  let warning = null
  if (interests.length > 0 && matchedInterests.length < Math.min(3, days)) {
    warning = `Only ${matchedInterests.length} ${matchedInterests.length === 1 ? 'place' : 'places'} matched your exact interest tags; we rounded out the rest of the route with well-matched regional highlights.`
  }

  const byCity = new Map()
  for (const entry of scored) {
    const city = entry.place.city
    if (!byCity.has(city)) byCity.set(city, [])
    byCity.get(city).push(entry)
  }
  for (const entries of byCity.values()) {
    entries.sort(
      (a, b) =>
        Number(excludeIds.has(a.place.id)) - Number(excludeIds.has(b.place.id)) ||
        b.score - a.score ||
        a.place.cost - b.place.cost
    )
  }

  const targetCityCount = singleCityOnly
    ? 1
    : days <= 4
      ? 2
      : days <= 7
        ? 3
        : days <= 11
          ? 4
          : 5

  const startCoords = CITY_MAP.get(startCity)?.coords
  const rankedCities = [...byCity.entries()].map(([city, entries]) => {
    // Rank cities on raw scores so shuffling stops never changes which cities are chosen.
    const topScore = [...entries].sort((a, b) => b.score - a.score).slice(0, 4).reduce((sum, item) => sum + item.score, 0)
    const matchCount = entries.filter(item => item.matchedInterests.length > 0).length
    const cityCoords = CITY_MAP.get(city)?.coords
    const kmFromStart =
      startCoords && cityCoords
        ? haversineMeters(startCoords[0], startCoords[1], cityCoords[0], cityCoords[1]) / 1000
        : 200
    const proximityBonus = city === startCity ? 1000 : Math.max(0, 30 - kmFromStart / 15)
    return { city, score: topScore + matchCount * 8 + proximityBonus }
  })
  rankedCities.sort((a, b) => b.score - a.score)

  const selectedCities = []
  if (byCity.has(startCity)) selectedCities.push(startCity)
  for (const entry of rankedCities) {
    if (selectedCities.length >= targetCityCount) break
    if (!selectedCities.includes(entry.city)) selectedCities.push(entry.city)
  }

  const orderedCities = orderCitiesGeographically(selectedCities, startCity)
  const dayPlan = []
  const pickedEntries = []
  const usedIds = new Set()
  const placeReasons = {}

  let cityIdx = 0
  let needsRecovery = false
  const cityBuckets = orderedCities.map(city => ({
    city,
    entries: (byCity.get(city) || []).slice(),
  }))

  for (let day = 1; day <= days; day += 1) {
    const isFifthDayRest = days >= 5 && day % 5 === 0
    const isLongTransferRecovery = needsRecovery && day < days
    if (isFifthDayRest || isLongTransferRecovery) {
      const restCity = cityBuckets[cityIdx]?.city || orderedCities[orderedCities.length - 1] || startCity
      const restReason = isLongTransferRecovery
        ? `Recovery & rest day after your long overland transfer to ${restCity}.`
        : 'Scheduled every-5th-day rest break to keep your trip sustainable.'
      dayPlan.push({
        day,
        city: restCity,
        isRestDay: true,
        restReason,
        travelLeg: null,
        hours: 0,
        cost: 0,
        places: [],
      })
      needsRecovery = false
      continue
    }

    const daysRemaining = days - day + 1
    const citiesRemaining = cityBuckets.length - 1 - cityIdx
    const currentBucket = cityBuckets[cityIdx]
    const unusedInCurrent = currentBucket
      ? currentBucket.entries.filter(entry => !usedIds.has(entry.place.id))
      : []

    let travelLeg = null
    if (
      cityIdx < cityBuckets.length - 1 &&
      day > 1 &&
      (unusedInCurrent.length === 0 || daysRemaining <= citiesRemaining + 1)
    ) {
      const fromCity = cityBuckets[cityIdx].city
      cityIdx += 1
      const toCity = cityBuckets[cityIdx].city
      const hours = estimateLegHours(fromCity, toCity)
      const options = getTransportOptions(fromCity, toCity)
      travelLeg = {
        from: fromCity,
        to: toCity,
        hours,
        mode: options[0]?.mode || 'Overland transfer',
      }
      if (hours > 5) needsRecovery = true
    }

    const activeBucket = cityBuckets[cityIdx]
    if (!activeBucket) {
      dayPlan.push({
        day,
        city: startCity,
        isRestDay: true,
        restReason: 'Open buffer day for spontaneous discoveries.',
        travelLeg: null,
        hours: 0,
        cost: 0,
        places: [],
      })
      continue
    }

    const travelPenalty = travelLeg ? Math.min(4, travelLeg.hours * 0.6) : 0
    const availableHours = Math.max(2, paceRules.maxHoursPerDay - travelPenalty)
    const dayPlaces = []
    let dayHours = 0
    let dayCost = 0

    for (const entry of activeBucket.entries) {
      if (usedIds.has(entry.place.id)) continue
      if (dayPlaces.length >= paceRules.maxPlacesPerDay) break
      if (dayPlaces.length > 0 && dayHours + entry.place.time > availableHours) continue
      if (dayPlaces.length > 0 && entry.place.coords) {
        const previous = dayPlaces[dayPlaces.length - 1]
        if (
          previous.coords &&
          haversineMeters(
            previous.coords[0],
            previous.coords[1],
            entry.place.coords[0],
            entry.place.coords[1]
          ) > 25000 &&
          dayHours + entry.place.time + 1.5 > availableHours
        ) {
          continue
        }
      }
      usedIds.add(entry.place.id)
      dayPlaces.push(entry.place)
      dayHours += entry.place.time
      dayCost += entry.place.cost
      placeReasons[entry.place.id] = entry.reason
      pickedEntries.push(entry)
    }

    if (dayPlaces.length === 0) {
      dayPlan.push({
        day,
        city: activeBucket.city,
        isRestDay: true,
        restReason: travelLeg
          ? `Travel day from ${travelLeg.from} to ${travelLeg.to} (${travelLeg.hours}h).`
          : 'Rest & slow exploration day.',
        travelLeg,
        hours: 0,
        cost: 0,
        places: [],
      })
    } else {
      dayPlan.push({
        day,
        city: activeBucket.city,
        isRestDay: false,
        restReason: null,
        travelLeg,
        hours: dayHours,
        cost: dayCost,
        places: dayPlaces,
      })
    }
  }

  const orderedItems = orderedCities.flatMap(city =>
    pickedEntries.filter(entry => entry.place.city === city).map(entry => entry.place)
  )

  if (orderedItems.length === 0) {
    return {
      ok: false,
      message: 'Could not assemble a valid day plan with those constraints.',
      suggestions: [
        'Try choosing Balanced or Packed pace.',
        'Increase your trip length or select more interest categories.',
      ],
      items: [],
      dayPlan: [],
      placeReasons: {},
      cities: [],
    }
  }

  return {
    ok: true,
    warning,
    items: orderedItems,
    dayPlan,
    placeReasons,
    cities: [...new Set(orderedItems.map(item => item.city))],
    preferences: { days, tier, pace, interests, companions, startCity, singleCityOnly: Boolean(preferences.singleCityOnly) },
  }
}
