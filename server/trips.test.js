// @vitest-environment node
import { createRequire } from 'node:module'
import { beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'

process.env.CE_DB_PATH = ':memory:'
process.env.NODE_ENV = 'test'

const require = createRequire(import.meta.url)
const app = require('./index.cjs')
const db = require('./db.cjs')

let ipCounter = 0
const nextIp = () => `10.9.0.${++ipCounter}`

function resetDb() {
  db.exec(
    'DELETE FROM notifications; DELETE FROM admin_audit_log; DELETE FROM suggestion_likes; DELETE FROM suggestions; DELETE FROM trips; DELETE FROM sessions; DELETE FROM users;'
  )
}

async function signedInAgent(username = 'traveler01') {
  const agent = request.agent(app)
  const response = await agent
    .post('/api/auth/register')
    .set('X-Forwarded-For', nextIp())
    .send({ username, email: `${username}@example.com`, password: 'hunter2hunter2' })
  expect(response.status).toBe(201)
  return { agent, user: response.body.user }
}

describe('saved trips & read-only share API', () => {
  beforeEach(resetDb)

  it('persists transport per leg, checklist completion state, and place reasons across create, get, and update', async () => {
    const { agent } = await signedInAgent('alice')

    const createRes = await agent.post('/api/trips').send({
      name: 'Angkor to Coast',
      days: 6,
      tier: 'value',
      currency: 'USD',
      partySize: 2,
      placeIds: ['angkor-wat', 'royal-palace', 'koh-rong-sanloem'],
      selectedTransport: {
        '0:Siem Reap->Phnom Penh': 'sr-pp-flight',
        '1:Phnom Penh->Koh Rong': 'pp-kr-bus-ferry',
      },
      checkedPrepIds: ['evisa', 'cash', 'sr-pass'],
      checkedPlaceIds: ['angkor-wat'],
      placeReasons: {
        'angkor-wat': 'matches: sights, historical',
        'koh-rong-sanloem': 'matches: nature, relaxed pace',
      },
    })

    expect(createRes.status).toBe(201)
    const tripId = createRes.body.trip.id
    expect(createRes.body.trip).toMatchObject({
      name: 'Angkor to Coast',
      days: 6,
      tier: 'value',
      currency: 'USD',
      partySize: 2,
      placeIds: ['angkor-wat', 'royal-palace', 'koh-rong-sanloem'],
      selectedTransport: {
        '0:Siem Reap->Phnom Penh': 'sr-pp-flight',
        '1:Phnom Penh->Koh Rong': 'pp-kr-bus-ferry',
      },
      checkedPrepIds: ['evisa', 'cash', 'sr-pass'],
      checkedPlaceIds: ['angkor-wat'],
      placeReasons: {
        'angkor-wat': 'matches: sights, historical',
        'koh-rong-sanloem': 'matches: nature, relaxed pace',
      },
    })

    // Reopen by ID (simulates browser reload on /trip/:id)
    const getRes = await agent.get(`/api/trips/${tripId}`)
    expect(getRes.status).toBe(200)
    expect(getRes.body.trip.selectedTransport).toEqual({
      '0:Siem Reap->Phnom Penh': 'sr-pp-flight',
      '1:Phnom Penh->Koh Rong': 'pp-kr-bus-ferry',
    })
    expect(getRes.body.trip.checkedPrepIds).toEqual(['evisa', 'cash', 'sr-pass'])
    expect(getRes.body.trip.checkedPlaceIds).toEqual(['angkor-wat'])

    // Update transport & checklist & rename on trip page
    const updateRes = await agent.put(`/api/trips/${tripId}`).send({
      name: 'Renamed Cambodia Route',
      days: 6,
      tier: 'value',
      currency: 'USD',
      partySize: 2,
      placeIds: ['angkor-wat', 'royal-palace', 'koh-rong-sanloem'],
      selectedTransport: {
        '0:Siem Reap->Phnom Penh': 'sr-pp-sleeper',
        '1:Phnom Penh->Koh Rong': 'pp-kr-bus-ferry',
      },
      checkedPrepIds: ['evisa', 'cash', 'sr-pass', 'sim'],
      checkedPlaceIds: ['angkor-wat', 'royal-palace'],
      placeReasons: createRes.body.trip.placeReasons,
    })

    expect(updateRes.status).toBe(200)
    expect(updateRes.body.trip.name).toBe('Renamed Cambodia Route')
    expect(updateRes.body.trip.selectedTransport['0:Siem Reap->Phnom Penh']).toBe('sr-pp-sleeper')
    expect(updateRes.body.trip.checkedPrepIds).toContain('sim')
    expect(updateRes.body.trip.checkedPlaceIds).toEqual(['angkor-wat', 'royal-palace'])
  })

  it('creates a read-only share link without exposing owner account details and allows turning it off', async () => {
    const { agent } = await signedInAgent('secretowner')

    const createRes = await agent.post('/api/trips').send({
      name: 'Shared Adventure',
      days: 4,
      tier: 'value',
      placeIds: ['angkor-wat', 'kampot-pepper'],
      selectedTransport: { '0:Siem Reap->Kampot': 1, 'Siem Reap->Kampot': 1 },
      checkedPrepIds: ['evisa'],
      checkedPlaceIds: [],
    })
    expect(createRes.status).toBe(201)
    const tripId = createRes.body.trip.id

    // Enable share link
    const enableRes = await agent.post(`/api/trips/${tripId}/share`).send({ enabled: true })
    expect(enableRes.status).toBe(200)
    expect(enableRes.body.trip.shareEnabled).toBe(true)
    const token = enableRes.body.trip.shareToken
    expect(typeof token).toBe('string')
    expect(token.length).toBeGreaterThanOrEqual(32)

    // Unauthenticated visitor fetches shared trip
    const publicRes = await request(app).get(`/api/shared-trips/${token}`)
    expect(publicRes.status).toBe(200)
    expect(publicRes.body.trip.name).toBe('Shared Adventure')
    expect(publicRes.body.trip.selectedTransport).toEqual({ '0:Siem Reap->Kampot': 1, 'Siem Reap->Kampot': 1 })
    expect(publicRes.body.trip.checkedPrepIds).toEqual(['evisa'])

    // Verify no owner details are leaked
    expect(publicRes.body.trip.user_id).toBeUndefined()
    expect(publicRes.body.trip.userId).toBeUndefined()
    expect(publicRes.body.trip.username).toBeUndefined()
    expect(publicRes.body.trip.email).toBeUndefined()
    expect(publicRes.body.trip.id).toBeUndefined()
    expect(JSON.stringify(publicRes.body)).not.toContain('secretowner')

    // Owner turns off sharing
    const disableRes = await agent.post(`/api/trips/${tripId}/share`).send({ enabled: false })
    expect(disableRes.status).toBe(200)
    expect(disableRes.body.trip.shareEnabled).toBe(false)

    // Public link is now inaccessible
    const afterDisableRes = await request(app).get(`/api/shared-trips/${token}`)
    expect(afterDisableRes.status).toBe(404)
  })
})
