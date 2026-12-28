import { describe, expect, it } from 'vitest'
import {
  buildTripIcs,
  formatDayDate,
  getDateRangeInfo,
  getDriverCard,
  getPlaceInsights,
  googleMapsUrl,
  isValidIsoDate,
  stopDistanceFromPrevious,
} from './travelInfo'
import { buildDays } from '../lib/tripPlanFormat'

describe('travelInfo helpers', () => {
  it('validates ISO dates and flags Khmer New Year and rainy season', () => {
    expect(isValidIsoDate('2026-04-14')).toBe(true)
    expect(isValidIsoDate('2026-02-31')).toBe(false)
    expect(formatDayDate('2026-04-14')).toContain('Apr 14')

    const newYear = getDateRangeInfo('2026-04-13', 4)
    expect(newYear.holidays.some(h => h.name === 'Khmer New Year')).toBe(true)
    expect(newYear.firstDaySun.sunrise).toBeTruthy()

    const rainy = getDateRangeInfo('2026-08-01', 5)
    expect(rainy.season.id).toBe('rainy')
  })

  it('builds Google Maps links, distances, Khmer driver cards, and insights', () => {
    const angkor = { id: 'angkor-wat', name: 'Angkor Wat', city: 'Siem Reap', category: 'Sights', lat: 13.4125, lng: 103.867, coords: [13.4125, 103.867] }
    const bayon = { id: 'bayon', name: 'Bayon', city: 'Siem Reap', category: 'Sights', lat: 13.4412, lng: 103.8588, coords: [13.4412, 103.8588] }

    expect(googleMapsUrl(angkor)).toContain('13.4125')
    const dist = stopDistanceFromPrevious(angkor, bayon)
    expect(dist.label).toBe('3.3 km')
    expect(dist.approxDriveMin).toBeGreaterThan(0)

    const driver = getDriverCard(angkor)
    expect(driver.titleKm).toBe('ប្រាសាទអង្គរវត្ត')
    expect(driver.cityKm).toBe('សៀមរាប')

    const insights = getPlaceInsights(angkor)
    expect(insights.bestTime).toMatch(/sunrise/i)
  })

  it('exports a valid ICS calendar and supports custom day assignments + overload detection', () => {
    const places = [
      { id: 'a', name: 'Place A', city: 'Siem Reap', cost: 10, time: 4, coords: [13.41, 103.86], tip: 'Early.' },
      { id: 'b', name: 'Place B', city: 'Siem Reap', cost: 15, time: 5, coords: [13.44, 103.86], tip: 'Water.' },
    ]
    const days = buildDays(places, 3, { dayAssignments: { a: 1, b: 1 }, startDate: '2026-12-01' })
    expect(days[0].places).toHaveLength(2)
    expect(days[0].overloaded).toBe(true)
    expect(days[0].distances[1]).not.toBeNull()
    expect(days[0].dateIso).toBe('2026-12-01')

    const ics = buildTripIcs({ name: 'Siem Reap Run', startDate: '2026-12-01', dayPlans: days })
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261201')
    expect(ics).toContain('Place A')
    expect(ics).toContain('END:VCALENDAR')
  })
})
