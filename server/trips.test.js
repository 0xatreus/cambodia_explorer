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
    'DELETE FROM funnel_events; DELETE FROM notifications; DELETE FROM admin_audit_log; DELETE FROM suggestion_likes; DELETE FROM suggestions; DELETE FROM trips; DELETE FROM sessions; DELETE FROM users;'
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

  it('persists startDate and dayAssignments and renders Open Graph metadata for shared trips', async () => {
    const { agent } = await signedInAgent('planner_dates')
    const createRes = await agent.post('/api/trips').send({
      name: 'Khmer New Year Run',
      days: 4,
      tier: 'comfort',
      startDate: '2026-04-13',
      dayAssignments: { 'angkor-wat': 2 },
      placeIds: ['angkor-wat'],
    })
    expect(createRes.status).toBe(201)
    expect(createRes.body.trip.startDate).toBe('2026-04-13')
    expect(createRes.body.trip.dayAssignments).toEqual({ 'angkor-wat': 2 })

    const shareRes = await agent.post(`/api/trips/${createRes.body.trip.id}/share`).send({ enabled: true })
    const html = app.renderSharedTripHtml(
      shareRes.body.trip.shareToken,
      '<html><head><title>Default</title></head><body></body></html>',
      'https://example.com'
    )
    expect(html).toContain('og:title')
    expect(html).toContain('Khmer New Year Run')
  })

  it('supports email verification, password reset, and DNT-respecting funnel analytics', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('X-Forwarded-For', nextIp())
      .send({ username: 'verifyme', email: 'verifyme@example.com', password: 'oldpassword123' })
    expect(reg.status).toBe(201)
    expect(reg.body.user.emailVerified).toBe(false)
    expect(reg.body.devVerificationToken).toBeTruthy()

    const verifyRes = await request(app)
      .post('/api/auth/verify-email')
      .set('X-Forwarded-For', nextIp())
      .send({ token: reg.body.devVerificationToken })
    expect(verifyRes.status).toBe(200)
    expect(verifyRes.body.user.emailVerified).toBe(true)

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'verifyme@example.com' })
    expect(forgotRes.status).toBe(200)
    expect(forgotRes.body.devResetToken).toBeTruthy()

    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .set('X-Forwarded-For', nextIp())
      .send({ token: forgotRes.body.devResetToken, password: 'newpassword123' })
    expect(resetRes.status).toBe(200)

    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: 'verifyme@example.com', password: 'newpassword123' })
    expect(loginRes.status).toBe(200)

    // Analytics: normal event recorded, DNT event skipped
    const okEv = await request(app).post('/api/analytics/event').send({ event: 'place_added' })
    expect(okEv.status).toBe(204)
    const dntEv = await request(app).post('/api/analytics/event').set('DNT', '1').send({ event: 'trip_saved' })
    expect(dntEv.status).toBe(204)
    const rows = db.prepare('SELECT event FROM funnel_events').all()
    expect(rows.map(r => r.event)).toEqual(['place_added'])
  })

  it('blocks cross-origin mutations, sets no-store on private routes, and filters invalid placeIds', async () => {
    const blocked = await request(app)
      .post('/api/analytics/event')
      .set('Origin', 'https://evil.example')
      .send({ event: 'place_added' })
    expect(blocked.status).toBe(403)

    const meRes = await request(app).get('/api/auth/me')
    expect(meRes.headers['cache-control']).toBe('no-store')

    const { agent } = await signedInAgent('sec_tester')
    const tripRes = await agent.post('/api/trips').send({
      name: 'Safe Trip',
      days: 3,
      tier: 'value',
      placeIds: ['angkor-wat', '<script>alert(1)</script>', 'bayon-temple'],
    })
    expect(tripRes.status).toBe(201)
    expect(tripRes.headers['cache-control']).toBe('no-store')
    expect(tripRes.body.trip.placeIds).toEqual(['angkor-wat', 'bayon-temple'])
  })
})
