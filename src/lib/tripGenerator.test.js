import { describe, expect, it } from 'vitest'
import { generateTripFromPreferences, orderCitiesGeographically } from './tripGenerator'

describe('tripGenerator', () => {
  it('generates a valid short trip (2 days) focused on the starting city', () => {
    const result = generateTripFromPreferences({
      days: 2,
      tier: 'value',
      interests: ['Sights', 'historical'],
      pace: 'balanced',
      companions: 'solo',
      startCity: 'Siem Reap',
    })
    expect(result.ok).toBe(true)
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.cities).toEqual(['Siem Reap'])
    expect(result.dayPlan).toHaveLength(2)
    for (const item of result.items) {
      expect(result.placeReasons[item.id]).toBeTruthy()
    }
  })

  it('respects one-city trips when singleCityOnly is true or days <= 2', () => {
    const result = generateTripFromPreferences({
      days: 5,
      tier: 'comfort',
      interests: ['Food', 'local-go-to'],
      pace: 'relaxed',
      companions: 'couple',
      startCity: 'Phnom Penh',
      singleCityOnly: true,
    })
    expect(result.ok).toBe(true)
    expect(result.cities).toEqual(['Phnom Penh'])
    expect(result.dayPlan).toHaveLength(5)
    // Day 5 should be a scheduled 5th-day rest break
    expect(result.dayPlan[4].isRestDay).toBe(true)
  })

  it('handles a very low budget (e.g. maxCostPerPlace = 0) or returns a clear explanation if impossible', () => {
    const freeOnly = generateTripFromPreferences({
      days: 3,
      tier: 'value',
      maxCostPerPlace: 0,
      interests: ['Sights', 'Nature'],
      pace: 'relaxed',
      companions: 'solo',
      startCity: 'Siem Reap',
    })
    expect(freeOnly.ok).toBe(true)
    expect(freeOnly.items.every(place => place.cost === 0)).toBe(true)

    const impossible = generateTripFromPreferences({
      days: 3,
      tier: 'value',
      maxCostPerPlace: -5,
      interests: ['Sights'],
      pace: 'balanced',
      startCity: 'Siem Reap',
    })
    expect(impossible.ok).toBe(false)
    expect(impossible.message).toMatch(/No places matched/i)
    expect(impossible.suggestions.length).toBeGreaterThan(0)
  })

  it('handles an interest with few matching places or no matches gracefully', () => {
    // 'ethical-wildlife' has only a few places in the catalog
    const sparse = generateTripFromPreferences({
      days: 6,
      tier: 'comfort',
      interests: ['ethical-wildlife'],
      pace: 'balanced',
      companions: 'family',
      startCity: 'Mondulkiri',
    })
    expect(sparse.ok).toBe(true)
    expect(sparse.items.some(p => p.tags?.includes('ethical-wildlife'))).toBe(true)

    // Non-existent interest tag returns ok: false with plain explanation and suggestions
    const noMatch = generateTripFromPreferences({
      days: 4,
      tier: 'value',
      interests: ['non-existent-tag-xyz'],
      pace: 'balanced',
      startCity: 'Siem Reap',
    })
    expect(noMatch.ok).toBe(false)
    expect(noMatch.message).toMatch(/could not find enough places/i)
    expect(noMatch.suggestions.length).toBeGreaterThan(0)
  })

  it('inserts rest days on every 5th day on 5+ day trips and after long overland legs (>5h)', () => {
    const longTrip = generateTripFromPreferences({
      days: 7,
      tier: 'comfort',
      interests: ['Sights', 'Nature', 'Food', 'local-go-to'],
      pace: 'balanced',
      companions: 'friends',
      startCity: 'Siem Reap',
    })
    expect(longTrip.ok).toBe(true)
    expect(longTrip.dayPlan).toHaveLength(7)
    // Day 5 (index 4) is always a scheduled rest day on 5+ day trips
    expect(longTrip.dayPlan[4].isRestDay).toBe(true)
    expect(longTrip.dayPlan[4].restReason).toBeTruthy()
  })

  it('orders cities geographically starting from startCity', () => {
    const ordered = orderCitiesGeographically(['Koh Rong', 'Phnom Penh', 'Kampot'], 'Phnom Penh')
    expect(ordered[0]).toBe('Phnom Penh')
    expect(ordered).toEqual(['Phnom Penh', 'Kampot', 'Koh Rong'])
  })

  it('produces distinct, sensible plans for three different preference sets', () => {
    const templeSolo = generateTripFromPreferences({
      days: 4,
      tier: 'value',
      interests: ['Sights', 'historical'],
      pace: 'packed',
      companions: 'solo',
      startCity: 'Siem Reap',
    })
    const coastCouple = generateTripFromPreferences({
      days: 5,
      tier: 'comfort',
      interests: ['Nature', 'Food'],
      pace: 'relaxed',
      companions: 'couple',
      startCity: 'Kampot',
    })
    const highlandFamily = generateTripFromPreferences({
      days: 6,
      tier: 'flash',
      interests: ['ethical-wildlife', 'Nature'],
      pace: 'balanced',
      companions: 'family',
      startCity: 'Mondulkiri',
    })

    expect(templeSolo.ok && coastCouple.ok && highlandFamily.ok).toBe(true)
    expect(templeSolo.cities[0]).toBe('Siem Reap')
    expect(coastCouple.cities[0]).toBe('Kampot')
    expect(highlandFamily.cities[0]).toBe('Mondulkiri')
    expect(templeSolo.items.map(i => i.id)).not.toEqual(coastCouple.items.map(i => i.id))
    expect(coastCouple.items.map(i => i.id)).not.toEqual(highlandFamily.items.map(i => i.id))
  })

  it('keeps singleCityOnly in the returned preferences so "Adjust preferences" can restore it', () => {
    const result = generateTripFromPreferences({ days: 4, singleCityOnly: true, startCity: 'Siem Reap', interests: ['Sights'] })
    expect(result.ok).toBe(true)
    expect(result.preferences.singleCityOnly).toBe(true)
  })

  it('prefers fresh places over excluded ones without changing the cities', () => {
    const base = { days: 3, tier: 'value', interests: ['Sights'], pace: 'relaxed', companions: 'solo', startCity: 'Siem Reap' }
    const first = generateTripFromPreferences(base)
    const shuffled = generateTripFromPreferences({ ...base, excludeIds: first.items.map(item => item.id) })
    expect(shuffled.ok).toBe(true)
    expect(shuffled.cities).toEqual(first.cities)
    const firstIds = new Set(first.items.map(item => item.id))
    expect(shuffled.items.some(item => !firstIds.has(item.id))).toBe(true)
  })
})
