import { GENERAL_CHECKLIST, LOCATION_CHECKLISTS } from '../data/checklists'
import { getTransportOptions } from '../data/transport'
import { formatMoney, PRICE_FRESHNESS_NOTE } from '../data/money'
import { formatDayDate, addDaysIso, getDateRangeInfo, googleMapsUrl, isValidIsoDate, stopDistanceFromPrevious } from '../data/travelInfo'
import { calculateTripTotal } from './tripBudget'

function primaryCity(places) {
  if (!places.length) return null
  const counts = new Map()
  for (const place of places) counts.set(place.city, (counts.get(place.city) || 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

function decorateDays(rawDays, { startDate, maxHours = 7 } = {}) {
  const dateInfo = isValidIsoDate(startDate) ? getDateRangeInfo(startDate, rawDays.length) : null
  let prevCity = null

  return rawDays.map((day, idx) => {
    const city = day.city ?? primaryCity(day.places)
    const hours = day.places.reduce((sum, p) => sum + (Number(p.time) || 0), 0)
    const cost = day.places.reduce((sum, p) => sum + (Number(p.cost) || 0), 0)
    let travelNote = day.travelNote || null
    if (!travelNote && day.places.length > 0 && prevCity && city && prevCity !== city) {
      const opts = getTransportOptions(prevCity, city)
      if (opts[0]) {
        travelNote = `${prevCity} → ${city} (${opts[0].mode}, ${opts[0].time})`
      }
    }
    if (day.places.length > 0 && city) prevCity = city
    const distances = day.places.map((place, pIdx) =>
      pIdx === 0 ? null : stopDistanceFromPrevious(day.places[pIdx - 1], place)
    )
    const meta = dateInfo?.dayMeta[idx] || null
    return {
      ...day,
      city,
      hours: Number(hours.toFixed(1)),
      cost: Number(cost.toFixed(2)),
      travelNote,
      distances,
      overloaded: hours > maxHours,
      overloadLimit: maxHours,
      dateIso: meta?.iso || (isValidIsoDate(startDate) ? addDaysIso(startDate, idx) : null),
      dateLabel: meta?.label || (isValidIsoDate(startDate) ? formatDayDate(addDaysIso(startDate, idx)) : null),
      sunrise: meta?.sunrise || null,
      sunset: meta?.sunset || null,
      holiday: meta?.holiday || null,
    }
  })
}

export function buildDays(items, tripDays, { dayAssignments = {}, startDate = null, maxHours = 7 } = {}) {
  const validDays = Math.max(1, Number(tripDays) || 1)
  const hasAssignments =
    dayAssignments &&
    typeof dayAssignments === 'object' &&
    items.some(place => Number.isInteger(dayAssignments[place.id]) && dayAssignments[place.id] >= 1)

  if (!hasAssignments) {
    const days = items.reduce((plan, place) => {
      const currentDay = plan[plan.length - 1]
      const nextDayNum = plan.length + 1
      // Insert a rest day on every 5th day on trips >= 5 days when advancing to a new day
      if (
        validDays >= 5 &&
        currentDay &&
        (currentDay.city !== place.city || currentDay.hours + place.time > 7) &&
        nextDayNum % 5 === 0 &&
        plan.length < validDays - 1
      ) {
        plan.push({
          city: currentDay.city,
          hours: 0,
          cost: 0,
          places: [],
          isRestDay: true,
          restReason: 'Scheduled every-5th-day rest break to keep your trip sustainable.',
        })
      }

      const latestDay = plan[plan.length - 1]
      if (!latestDay || latestDay.isRestDay || latestDay.city !== place.city || latestDay.hours + place.time > 7) {
        let travelNote = null
        if (latestDay && latestDay.city && latestDay.city !== place.city) {
          const opts = getTransportOptions(latestDay.city, place.city)
          if (opts[0]) {
            travelNote = `${latestDay.city} → ${place.city} (${opts[0].mode}, ${opts[0].time})`
          }
        }
        plan.push({
          city: place.city,
          hours: place.time,
          cost: place.cost,
          places: [place],
          travelNote,
        })
      } else {
        latestDay.hours += place.time
        latestDay.cost += place.cost
        latestDay.places.push(place)
      }
      return plan
    }, [])
    while (days.length < validDays) {
      days.push({ city: null, hours: 0, cost: 0, places: [], isRestDay: true })
    }
    return decorateDays(days, { startDate, maxHours })
  }

  // Custom day assignment mode: respect every explicit day placement and fill remaining items cleanly.
  const maxAssigned = items.reduce((max, place) => {
    const d = dayAssignments[place.id]
    return Number.isInteger(d) && d >= 1 ? Math.max(max, Math.min(21, d)) : max
  }, 1)
  const bucketCount = Math.max(validDays, maxAssigned)
  const buckets = Array.from({ length: bucketCount }, () => ({
    city: null,
    hours: 0,
    cost: 0,
    places: [],
    isRestDay: false,
  }))
  const unassigned = []

  for (const place of items) {
    const assigned = dayAssignments[place.id]
    if (Number.isInteger(assigned) && assigned >= 1) {
      const idx = Math.min(bucketCount - 1, assigned - 1)
      buckets[idx].places.push(place)
    } else {
      unassigned.push(place)
    }
  }

  for (const place of unassigned) {
    const sameCityIdx = buckets.findIndex(
      b => b.places.some(p => p.city === place.city) && b.places.reduce((s, p) => s + p.time, 0) + place.time <= maxHours
    )
    const emptyIdx = buckets.findIndex(b => b.places.length === 0)
    const targetIdx = sameCityIdx >= 0 ? sameCityIdx : emptyIdx >= 0 ? emptyIdx : buckets.length - 1
    buckets[targetIdx].places.push(place)
  }

  for (const bucket of buckets) {
    if (bucket.places.length === 0) bucket.isRestDay = true
  }

  return decorateDays(buckets, { startDate, maxHours })
}

export function formatTripAsText({
  name = 'My Cambodia trip',
  items = [],
  days = 5,
  tier = 'value',
  currency = 'USD',
  partySize = 1,
  startDate = null,
  dayAssignments = {},
  selectedTransport = {},
  checkedPrepIds = new Set(),
  checkedPlaceIds = new Set(),
  placeReasons = {},
}) {
  const prepSet = checkedPrepIds instanceof Set ? checkedPrepIds : new Set(checkedPrepIds)
  const placeSet = checkedPlaceIds instanceof Set ? checkedPlaceIds : new Set(checkedPlaceIds)
  const locations = [...new Set(items.map(place => place.city))]
  const budget = calculateTripTotal({ items, tier, days, partySize, selectedTransport })
  const dayPlans = buildDays(items, days, { dayAssignments, startDate })

  const lines = []
  lines.push(`==================================================`)
  lines.push(`${name.toUpperCase()} — CAMBODIA EXPLORER ITINERARY`)
  lines.push(`==================================================`)
  lines.push(`Duration: ${days} days${isValidIsoDate(startDate) ? ` (starting ${formatDayDate(startDate)})` : ''}`)
  lines.push(`Travellers: ${partySize} ${partySize === 1 ? 'person' : 'people'} · Tier: ${tier}`)
  lines.push(`Route: ${locations.length ? locations.join(' -> ') : 'No stops selected'}`)
  lines.push('')
  lines.push(`BUDGET SUMMARY (${currency} · ${PRICE_FRESHNESS_NOTE})`)
  lines.push(`- Daily basics (${days}d): ${formatMoney(budget.daily * days * partySize, currency)}`)
  lines.push(`- Selected places: ${formatMoney(budget.activityCost * partySize, currency)}`)
  lines.push(`- Intercity transport: ${formatMoney(budget.transportCost * partySize, currency)}`)
  lines.push(`- Estimated Group Total: ${formatMoney(budget.groupTotal, currency)} (${formatMoney(budget.total, currency)} per person)`)
  lines.push('')

  lines.push(`DAY-BY-DAY PLAN`)
  dayPlans.forEach((day, idx) => {
    const datePart = day.dateLabel ? ` · ${day.dateLabel}` : ''
    lines.push(`Day ${idx + 1}${datePart}${day.city ? ` (${day.city})` : ''}:`)
    if (day.holiday) lines.push(`  [Holiday] ${day.holiday.name} — ${day.holiday.note}`)
    if (day.travelNote) lines.push(`  [Transfer] ${day.travelNote}`)
    if (day.places.length === 0) {
      lines.push(`  Rest day. ${day.restReason || 'Leave room for weather, laundry, or spontaneous stops.'}`)
    } else {
      day.places.forEach((place, pIdx) => {
        const mark = placeSet.has(place.id) ? '[x]' : '[ ]'
        const reason = placeReasons[place.id] ? ` (${placeReasons[place.id]})` : ''
        const dist = day.distances?.[pIdx] ? ` · ${day.distances[pIdx].label} from previous` : ''
        lines.push(`  ${mark} ${place.name} — ${place.city} · ${formatMoney(place.cost, currency)} · ${place.time}h${dist}${reason}`)
        if (place.tip) lines.push(`      Tip: ${place.tip}`)
        lines.push(`      Map: ${googleMapsUrl(place)}`)
      })
    }
  })
  lines.push('')

  if (locations.length > 1) {
    lines.push(`INTERCITY TRANSPORT LEGS (${PRICE_FRESHNESS_NOTE})`)
    locations.slice(0, -1).forEach((from, idx) => {
      const to = locations[idx + 1]
      const options = getTransportOptions(from, to)
      const selectedIdx = selectedTransport[`${from}-${to}`] ?? selectedTransport[`${to}-${from}`] ?? 0
      const chosen = options[selectedIdx] || options[0]
      if (chosen) {
        lines.push(`- ${from} to ${to}: ${chosen.mode} — ${chosen.title} (${chosen.time}, ${chosen.cost})`)
      } else {
        lines.push(`- ${from} to ${to}: Arrange local overland transfer`)
      }
    })
    lines.push('')
  }

  lines.push(`PREPARATION CHECKLIST`)
  lines.push(`Every Cambodia trip:`)
  GENERAL_CHECKLIST.forEach(item => {
    lines.push(`  ${prepSet.has(item.id) ? '[x]' : '[ ]'} ${item.label}`)
  })
  locations.forEach(city => {
    const cityItems = LOCATION_CHECKLISTS[city] || []
    if (cityItems.length) {
      lines.push(`${city}:`)
      cityItems.forEach(item => {
        lines.push(`  ${prepSet.has(item.id) ? '[x]' : '[ ]'} ${item.label}`)
      })
    }
  })

  return lines.join('\n')
}
