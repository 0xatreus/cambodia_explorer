import { GENERAL_CHECKLIST, LOCATION_CHECKLISTS } from '../data/checklists'
import { getTransportOptions } from '../data/transport'
import { formatMoney } from '../data/money'
import { calculateTripTotal } from './tripBudget'

export function buildDays(items, tripDays) {
  const days = items.reduce((plan, place) => {
    const currentDay = plan[plan.length - 1]
    const nextDayNum = plan.length + 1
    // Insert a rest day on every 5th day on trips >= 5 days when advancing to a new day
    if (
      tripDays >= 5 &&
      currentDay &&
      (currentDay.city !== place.city || currentDay.hours + place.time > 7) &&
      nextDayNum % 5 === 0 &&
      plan.length < tripDays - 1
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
      // Check if previous city to this place's city was a long overland transfer (>5h)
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
  while (days.length < tripDays) {
    days.push({ city: null, hours: 0, cost: 0, places: [], isRestDay: true })
  }
  return days
}

export function formatTripAsText({
  name = 'My Cambodia trip',
  items = [],
  days = 5,
  tier = 'value',
  currency = 'USD',
  partySize = 1,
  selectedTransport = {},
  checkedPrepIds = new Set(),
  checkedPlaceIds = new Set(),
  placeReasons = {},
}) {
  const prepSet = checkedPrepIds instanceof Set ? checkedPrepIds : new Set(checkedPrepIds)
  const placeSet = checkedPlaceIds instanceof Set ? checkedPlaceIds : new Set(checkedPlaceIds)
  const locations = [...new Set(items.map(place => place.city))]
  const budget = calculateTripTotal({ items, tier, days, partySize, selectedTransport })
  const dayPlans = buildDays(items, days)

  const lines = []
  lines.push(`==================================================`)
  lines.push(`${name.toUpperCase()} — CAMBODIA EXPLORER ITINERARY`)
  lines.push(`==================================================`)
  lines.push(`Duration: ${days} days`)
  lines.push(`Travellers: ${partySize} ${partySize === 1 ? 'person' : 'people'} · Tier: ${tier}`)
  lines.push(`Route: ${locations.length ? locations.join(' -> ') : 'No stops selected'}`)
  lines.push('')
  lines.push(`BUDGET SUMMARY (${currency})`)
  lines.push(`- Daily basics (${days}d): ${formatMoney(budget.daily * days * partySize, currency)}`)
  lines.push(`- Selected places: ${formatMoney(budget.activityCost * partySize, currency)}`)
  lines.push(`- Intercity transport: ${formatMoney(budget.transportCost * partySize, currency)}`)
  lines.push(`- Estimated Group Total: ${formatMoney(budget.groupTotal, currency)} (${formatMoney(budget.total, currency)} per person)`)
  lines.push('')

  if (locations.length > 1) {
    lines.push(`INTERCITY TRANSPORT LEGS`)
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

  lines.push(`DAY-BY-DAY PLAN`)
  dayPlans.forEach((day, idx) => {
    lines.push(`Day ${idx + 1}${day.city ? ` (${day.city})` : ''}:`)
    if (day.travelNote) {
      lines.push(`  [Transfer] ${day.travelNote}`)
    }
    if (day.places.length === 0) {
      lines.push(`  Rest day. ${day.restReason || 'Leave room for weather, laundry, or spontaneous stops.'}`)
    } else {
      day.places.forEach(place => {
        const mark = placeSet.has(place.id) ? '[x]' : '[ ]'
        const reason = placeReasons[place.id] ? ` (${placeReasons[place.id]})` : ''
        lines.push(`  ${mark} ${place.name} — ${place.city} · ${formatMoney(place.cost, currency)} · ${place.time}h${reason}`)
        if (place.tip) lines.push(`      Tip: ${place.tip}`)
      })
    }
  })
  lines.push('')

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
