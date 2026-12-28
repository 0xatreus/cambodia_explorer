import { haversineMeters } from '../lib/geo'
import { formatMoney } from './money'

// Approximate sunrise / sunset in Cambodia (~12°N, ICT / UTC+7) indexed 0 (Jan) .. 11 (Dec).
const SUN_TIMES_BY_MONTH = [
  { sunrise: '6:24 AM', sunset: '5:56 PM' },
  { sunrise: '6:16 AM', sunset: '6:07 PM' },
  { sunrise: '6:00 AM', sunset: '6:10 PM' },
  { sunrise: '5:43 AM', sunset: '6:11 PM' },
  { sunrise: '5:32 AM', sunset: '6:15 PM' },
  { sunrise: '5:31 AM', sunset: '6:24 PM' },
  { sunrise: '5:40 AM', sunset: '6:27 PM' },
  { sunrise: '5:47 AM', sunset: '6:18 PM' },
  { sunrise: '5:48 AM', sunset: '6:00 PM' },
  { sunrise: '5:50 AM', sunset: '5:43 PM' },
  { sunrise: '5:58 AM', sunset: '5:36 PM' },
  { sunrise: '6:13 AM', sunset: '5:41 PM' },
]

// Approximate dates for major lunar/movable Cambodian holidays (verify locally before booking).
const PCHUM_BEN_WINDOWS = {
  2025: ['2025-09-21', '2025-09-23'],
  2026: ['2026-10-10', '2026-10-12'],
  2027: ['2027-09-29', '2027-10-01'],
  2028: ['2028-09-18', '2028-09-20'],
  2029: ['2029-10-06', '2029-10-08'],
  2030: ['2030-09-25', '2030-09-27'],
}

const WATER_FESTIVAL_WINDOWS = {
  2025: ['2025-11-04', '2025-11-06'],
  2026: ['2026-11-23', '2026-11-25'],
  2027: ['2027-11-12', '2027-11-14'],
  2028: ['2028-11-01', '2028-11-03'],
  2029: ['2029-11-20', '2029-11-22'],
  2030: ['2030-11-09', '2030-11-11'],
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export function addDaysIso(startDate, offsetDays) {
  if (!isValidIsoDate(startDate)) return null
  const [y, m, d] = startDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + offsetDays))
  return date.toISOString().slice(0, 10)
}

export function formatDayDate(isoDate) {
  if (!isValidIsoDate(isoDate)) return null
  const [y, m, d] = isoDate.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function getHolidayForDate(isoDate) {
  const year = Number(isoDate.slice(0, 4))
  const mmdd = isoDate.slice(5)
  if (mmdd >= '04-13' && mmdd <= '04-16') {
    return { name: 'Khmer New Year', note: 'Expect festive closures, busy buses, and higher hotel rates.' }
  }
  if (mmdd === '11-09') {
    return { name: 'Independence Day', note: 'Ceremonies and extra traffic in Phnom Penh.' }
  }
  if (mmdd === '05-14') {
    return { name: "King's Birthday", note: 'Public holiday; some government offices and banks close.' }
  }
  const pchum = PCHUM_BEN_WINDOWS[year]
  if (pchum && isoDate >= pchum[0] && isoDate <= pchum[1]) {
    return { name: 'Pchum Ben (approx.)', note: 'Major family holiday — many city shops close while pagodas are busy.' }
  }
  const water = WATER_FESTIVAL_WINDOWS[year]
  if (water && isoDate >= water[0] && isoDate <= water[1]) {
    return { name: 'Water Festival (approx.)', note: 'Huge riverfront crowds in Phnom Penh; book transport and hotels early.' }
  }
  return null
}

function getSeasonForMonths(months) {
  const hasRainy = months.some(m => m >= 4 && m <= 9)
  const hasPeakRain = months.some(m => m >= 7 && m <= 9)
  const hasHot = months.some(m => m === 2 || m === 3)
  const hasDryCool = months.some(m => m === 10 || m === 11 || m === 0 || m === 1)
  if (hasPeakRain) {
    return { id: 'rainy', label: 'Peak rainy season', note: 'Lush green temples and fewer crowds; pack a rain layer and expect afternoon downpours.' }
  }
  if (hasRainy) {
    return { id: 'rainy', label: 'Rainy season', note: 'Short afternoon showers are common. Mornings are usually bright and ideal for sightseeing.' }
  }
  if (hasHot) {
    return { id: 'hot', label: 'Hot dry season', note: 'Peak heat (often 35°C+). Start early, take midday breaks, and carry plenty of water.' }
  }
  if (hasDryCool) {
    return { id: 'dry', label: 'Cool dry season', note: 'Best overall weather and peak season — book popular stays and Angkor tours ahead.' }
  }
  return { id: 'mixed', label: 'Transitional weather', note: 'Check local forecasts closer to departure.' }
}

export function getDateRangeInfo(startDate, days = 1) {
  if (!isValidIsoDate(startDate)) return null
  const count = Math.max(1, Math.min(21, Number(days) || 1))
  const dayMeta = []
  const months = new Set()
  const holidaysMap = new Map()

  for (let i = 0; i < count; i += 1) {
    const iso = addDaysIso(startDate, i)
    const month = Number(iso.slice(5, 7)) - 1
    months.add(month)
    const sun = SUN_TIMES_BY_MONTH[month]
    const holiday = getHolidayForDate(iso)
    if (holiday && !holidaysMap.has(holiday.name)) {
      holidaysMap.set(holiday.name, { ...holiday, date: formatDayDate(iso) })
    }
    dayMeta.push({
      iso,
      label: formatDayDate(iso),
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      holiday,
    })
  }

  return {
    season: getSeasonForMonths([...months]),
    holidays: [...holidaysMap.values()],
    firstDaySun: SUN_TIMES_BY_MONTH[Number(startDate.slice(5, 7)) - 1],
    dayMeta,
  }
}

export function googleMapsUrl(place) {
  if (!place) return 'https://www.google.com/maps/search/?api=1&query=Cambodia'
  const lat = place.lat ?? place.coords?.[0]
  const lng = place.lng ?? place.coords?.[1]
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name}, ${place.city || place.province || ''}, Cambodia`)}`
}

export function formatDistanceKm(meters) {
  if (!Number.isFinite(meters) || meters <= 0) return null
  if (meters < 1000) return `${Math.round(meters / 50) * 50 || 50} m`
  const km = meters / 1000
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`
}

export function stopDistanceFromPrevious(prevPlace, currPlace) {
  if (!prevPlace?.coords || !currPlace?.coords) return null
  const [aLat, aLng] = prevPlace.coords
  const [bLat, bLng] = currPlace.coords
  if (![aLat, aLng, bLat, bLng].every(Number.isFinite)) return null
  const meters = haversineMeters(aLat, aLng, bLat, bLng)
  if (meters < 50) return null
  const km = meters / 1000
  const roadKm = km * 1.25
  const approxDriveMin = Math.max(3, Math.round((roadKm / (km < 5 ? 20 : 35)) * 60))
  return {
    meters,
    label: formatDistanceKm(meters),
    approxDriveMin,
  }
}

// Khmer script names for all 25 provinces, key islands, and signature sights.
const KHMER_CITIES = {
  'Banteay Meanchey': 'បន្ទាយមានជ័យ',
  Battambang: 'បាត់ដំបង',
  'Kampong Cham': 'កំពង់ចាម',
  'Kampong Chhnang': 'កំពង់ឆ្នាំង',
  'Kampong Speu': 'កំពង់ស្ពឺ',
  'Kampong Thom': 'កំពង់ធំ',
  Kampot: 'កំពត',
  Kandal: 'កណ្តាល',
  Kep: 'កែប',
  'Koh Kong': 'កោះកុង',
  'Koh Rong': 'កោះរ៉ុង',
  Kratie: 'ក្រចេះ',
  Mondulkiri: 'មណ្ឌលគិរី',
  'Oddar Meanchey': 'ឧត្តរមានជ័យ',
  Pailin: 'ប៉ៃលិន',
  'Phnom Penh': 'ភ្នំពេញ',
  'Preah Sihanouk': 'ព្រះសីហនុ',
  'Preah Vihear': 'ព្រះវិហារ',
  'Prey Veng': 'ព្រៃវែង',
  Pursat: 'ពោធិ៍សាត់',
  Ratanakiri: 'រតនគិរី',
  'Siem Reap': 'សៀមរាប',
  'Stung Treng': 'ស្ទឹងត្រែង',
  'Svay Rieng': 'ស្វាយរៀង',
  Takeo: 'តាកែវ',
  'Tboung Khmum': 'ត្បូងឃ្មុំ',
}

const KHMER_PLACES = {
  'angkor-wat': 'ប្រាសាទអង្គរវត្ត',
  'bayon-temple': 'ប្រាសាទបាយ័ន',
  'bayon': 'ប្រាសាទបាយ័ន',
  'ta-prohm': 'ប្រាសាទតាព្រហ្ម',
  'banteay-srei': 'ប្រាសាទបន្ទាយស្រី',
  'beng-mealea': 'ប្រាសាទបឹងមាលា',
  'royal-palace': 'ព្រះបរមរាជវាំង',
  'national-museum': 'សារមន្ទីរជាតិ',
  'tuol-sleng': 'សារមន្ទីរទួលស្លែង',
  'choeung-ek': 'ជើងឯក',
  'killing-fields': 'ជើងឯក',
  'central-market': 'ផ្សារធំថ្មី',
  'russian-market': 'ផ្សារទួលទំពូង',
  'pub-street': 'ផាប់ស្ទ្រីត',
  'old-market': 'ផ្សារចាស់',
  'phnom-bakheng': 'ភ្នំបាខែង',
  'phnom-penh-wat-phnom': 'វត្តភ្នំ',
  'wat-phnom': 'វត្តភ្នំ',
  'banteay-chhmar': 'ប្រាសាទបន្ទាយឆ្មារ',
  'preah-vihear-temple': 'ប្រាសាទព្រះវិហារ',
  'kep-crab-market': 'ផ្សារក្តាមកែប',
  'kampot-pepper-farm': 'ចម្ការម្រេចកំពត',
  'bokor-hill': 'ភ្នំបូកគោ',
  'bamboo-train': 'ឡូរី',
  'phnom-sampeau': 'ភ្នំសំពៅ',
  'koh-rong-sanloem': 'កោះរ៉ុងសន្លឹម',
  'sambor-prei-kuk': 'សំបូរព្រៃគុក',
  'tonle-sap': 'បឹងទន្លេសាប',
}

export function getDriverCard(place) {
  const cityKey = place?.city || place?.province || ''
  const cityKm = KHMER_CITIES[cityKey] || KHMER_CITIES[place?.province] || ''
  const normalizedId = String(place?.id || '').toLowerCase()
  const titleKm = KHMER_PLACES[normalizedId] || ''
  return {
    phraseKm: 'សូមនាំខ្ញុំទៅ',
    phraseEn: 'Please take me to',
    titleEn: place?.name || '',
    titleKm,
    cityEn: cityKey,
    cityKm,
    waitKm: 'សូមរង់ចាំបន្តិចបានទេ?',
    waitEn: 'Can you wait for me here?',
    costKm: 'តម្លៃប៉ុន្មាន?',
    costEn: 'How much does it cost?',
    coordsLabel:
      Number.isFinite(place?.lat) && Number.isFinite(place?.lng)
        ? `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}`
        : null,
  }
}

export function getPlaceInsights(place) {
  const nameLower = String(place?.name || '').toLowerCase()
  const tags = new Set([...(place?.tags || []), ...(place?.vibeTags || [])])
  const category = place?.category || 'Sights'

  let bestTime = 'Morning (7:30–10:30 AM) or late afternoon for softer light and cooler air.'
  if (nameLower.includes('sunrise') || nameLower.includes('angkor wat')) {
    bestTime = 'Before sunrise (5:00–5:30 AM) for cooler temperatures and iconic light.'
  } else if (nameLower.includes('sunset') || nameLower.includes('bakheng') || nameLower.includes('bat')) {
    bestTime = 'Late afternoon (4:30–6:00 PM) to catch sunset or dusk activity.'
  } else if (nameLower.includes('market') || nameLower.includes('night')) {
    bestTime = nameLower.includes('night') ? 'Evening (6:00–9:00 PM) when stalls are liveliest.' : 'Early morning (7:00–10:00 AM) before midday heat.'
  } else if (category === 'Food') {
    bestTime = 'Lunch (11:30 AM–1:30 PM) or early dinner (6:00–8:00 PM).'
  } else if (category === 'Nature') {
    bestTime = 'Early morning (6:30–9:30 AM) for wildlife and cooler walking trails.'
  }

  let typicalHours = 'Typically open daily (often 7:30 AM–5:30 PM) — confirm locally before heading out.'
  if (category === 'Food' || nameLower.includes('night')) {
    typicalHours = 'Typically open daily for meal hours — hours vary by venue and holidays.'
  } else if (nameLower.includes('museum') || nameLower.includes('palace')) {
    typicalHours = 'Most museums & palaces keep morning and afternoon sessions — verify entry cutoff times.'
  } else if (nameLower.includes('island') || nameLower.includes('beach')) {
    typicalHours = 'Open access all day; check last ferry or boat return times before sunset.'
  }

  let gettingThere = 'Use a local tuk-tuk / PassApp / Grab in town; agree on return price beforehand for remote stops.'
  if (tags.has('hidden') || (place?.city && ['Mondulkiri', 'Ratanakiri', 'Preah Vihear', 'Koh Kong', 'Stung Treng'].includes(place.city))) {
    gettingThere = 'Best reached by private driver, guided tour, or local moto/remork — roads can be slow in rain.'
  } else if (place?.city === 'Koh Rong' || nameLower.includes('island')) {
    gettingThere = 'Speed ferry from Sihanoukville pier, then boat taxi or walk along the beach.'
  }

  return { bestTime, typicalHours, gettingThere }
}

function escapeIcsText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

function toIcsDate(isoDate) {
  return isoDate.replace(/-/g, '')
}

export function buildTripIcs({
  name = 'My Cambodia trip',
  startDate,
  dayPlans = [],
  currency = 'USD',
  tier = 'value',
}) {
  if (!isValidIsoDate(startDate)) return null
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cambodia Explorer//Trip Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(name)}`,
  ]

  dayPlans.forEach((day, index) => {
    const dayIso = addDaysIso(startDate, index)
    const nextIso = addDaysIso(startDate, index + 1)
    const summary = day.places.length
      ? `${name} · Day ${index + 1}${day.city ? ` (${day.city})` : ''}`
      : `${name} · Day ${index + 1} (Rest day)`
    const descParts = []
    if (day.travelNote) descParts.push(`Transfer: ${day.travelNote}`)
    if (day.places.length === 0) {
      descParts.push(day.restReason || 'Open rest day for recovery or spontaneous stops.')
    } else {
      day.places.forEach(place => {
        descParts.push(`• ${place.name} (${formatMoney(place.cost, currency)}, ${place.time}h)`)
        if (place.tip) descParts.push(`  Tip: ${place.tip}`)
        descParts.push(`  Map: ${googleMapsUrl(place)}`)
      })
    }
    descParts.push(`Budget tier: ${tier}`)
    lines.push(
      'BEGIN:VEVENT',
      `UID:cambodia-explorer-${toIcsDate(dayIso)}-day-${index + 1}@cambodia-explorer.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(dayIso)}`,
      `DTEND;VALUE=DATE:${toIcsDate(nextIso)}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      ...(day.city ? [`LOCATION:${escapeIcsText(`${day.city}, Cambodia`)}`] : []),
      `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
      'END:VEVENT'
    )
  })

  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}
