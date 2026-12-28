const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const express = require('express')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const bcrypt = require('bcryptjs')
const db = require('./db.cjs')
const { createSuggestionsRouter, uploadDir } = require('./suggestions.cjs')
const { createAdminRouter } = require('./admin.cjs')
const { createNotificationsRouter } = require('./notifications.cjs')
const { createPlacesRouter, placesImageDir } = require('./places.cjs')

const app = express()
const port = Number(process.env.PORT || 8787)
const isProduction = process.env.NODE_ENV === 'production'
const host = isProduction ? '0.0.0.0' : '127.0.0.1'
const sessionMaxAge = 1000 * 60 * 60 * 24 * 30
const cookieName = 'ce_session'
const allowedTiers = new Set(['value', 'comfort', 'flash'])
const allowedCurrencies = new Set(['USD', 'KHR', 'EUR', 'GBP'])
const allowedFunnelEvents = new Set(['explore_filter', 'place_added', 'plan_reviewed', 'trip_saved', 'trip_shared'])
const DUMMY_HASH = bcrypt.hashSync('cambodia-explorer-timing-safe-placeholder', 12)
const exposeDevAuthTokens = !isProduction || process.env.CE_EXPOSE_DEV_AUTH_TOKENS === '1'

app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet({
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com', 'https://*.tile.openstreetmap.org'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      ...(isProduction ? { upgradeInsecureRequests: [] } : {}),
    },
  },
}))
app.use(express.json({ limit: '32kb' }))

const allowedOrigins = new Set(
  (process.env.CE_ALLOWED_ORIGINS || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
)

// CSRF defense-in-depth alongside SameSite=Lax cookies: reject cross-origin mutating API requests.
app.use('/api', (request, response, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return next()
  const origin = request.headers.origin
  if (!origin) return next()
  const normalizedOrigin = origin.replace(/\/+$/, '')
  if (allowedOrigins.has(normalizedOrigin)) return next()
  try {
    const parsed = new URL(normalizedOrigin)
    const requestHost = String(request.headers['x-forwarded-host'] || request.get('host') || '').split(',')[0].trim()
    if (parsed.host === requestHost) return next()
    // Allow local Vite dev proxy (browser Origin localhost:5174 -> proxied Host 127.0.0.1:8787) outside production.
    if (!isProduction && ['localhost', '127.0.0.1'].includes(parsed.hostname)) return next()
  } catch { /* fall through to reject */ }
  return response.status(403).json({ error: 'Cross-origin request blocked.' })
})

// Prevent browsers and proxies from caching authenticated or personal API responses.
app.use(['/api/auth', '/api/trips', '/api/admin', '/api/notifications', '/api/suggestions/mine'], (request, response, next) => {
  response.setHeader('Cache-Control', 'no-store')
  next()
})

const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down and try again.' },
})
app.use('/api', apiRateLimit)

const tripWriteLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many trip updates. Please wait a moment and try again.' },
})

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
})

const analyticsRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: false,
  legacyHeaders: false,
})

function toSqliteDatetime(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

function cleanupExpiredSessions() {
  db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run()
}

function parseCookies(request) {
  return Object.fromEntries((request.headers.cookie || '').split(';').filter(Boolean).map(cookie => {
    const separator = cookie.indexOf('=')
    const key = cookie.slice(0, separator).trim()
    try {
      return [key, decodeURIComponent(cookie.slice(separator + 1).trim())]
    } catch {
      return [key, '']
    }
  }))
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function setSessionCookie(response, token) {
  response.setHeader('Set-Cookie', `${cookieName}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${sessionMaxAge / 1000}${isProduction ? '; Secure' : ''}`)
}

function clearSessionCookie(response) {
  response.setHeader('Set-Cookie', `${cookieName}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${isProduction ? '; Secure' : ''}`)
}

function normalizeUserRole(user) {
  const isAdmin = user.role === 'admin' || Boolean(user.is_admin)
  return { ...user, role: isAdmin ? 'admin' : 'user', is_admin: isAdmin ? 1 : 0 }
}

function publicUser(user) {
  const normalized = normalizeUserRole(user)
  return {
    id: normalized.id,
    username: normalized.username,
    email: normalized.email,
    role: normalized.role,
    isAdmin: normalized.role === 'admin',
    emailVerified: Boolean(normalized.email_verified),
  }
}

function issueEmailVerifyToken(userId) {
  const token = crypto.randomBytes(24).toString('hex')
  const expiresAt = toSqliteDatetime(new Date(Date.now() + 1000 * 60 * 60 * 48))
  db.prepare('UPDATE users SET email_verify_token_hash = ?, email_verify_expires_at = ? WHERE id = ?').run(hashToken(token), expiresAt, userId)
  return token
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

function sanitizeDayAssignments(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [key, value] of Object.entries(raw).slice(0, 100)) {
    const dayNum = Number(value)
    if (typeof key === 'string' && key.length <= 80 && Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= 21) {
      out[key] = dayNum
    }
  }
  return out
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = toSqliteDatetime(new Date(Date.now() + sessionMaxAge))
  db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)').run(userId, hashToken(token), expiresAt)
  return token
}

function getAuthenticatedUser(request) {
  const token = parseCookies(request)[cookieName]
  if (!token) return null
  const row = db.prepare(`
    SELECT users.id, users.username, users.email, users.role, users.is_admin, users.email_verified, users.disabled_at
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > datetime('now') AND users.disabled_at IS NULL
  `).get(hashToken(token))
  return row ? normalizeUserRole(row) : null
}

function requireAuth(request, response, next) {
  const user = getAuthenticatedUser(request)
  if (!user) return response.status(401).json({ error: 'Please sign in to continue.' })
  request.user = user
  return next()
}

function requireAdmin(request, response, next) {
  const user = request.user || getAuthenticatedUser(request)
  if (!user) return response.status(401).json({ error: 'Please sign in to continue.' })
  request.user = user
  if (user.role !== 'admin') return response.status(403).json({ error: 'Admin access required.' })
  return next()
}

function sanitizeTransportMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [key, value] of Object.entries(raw).slice(0, 60)) {
    if (typeof key !== 'string' || key.length > 80) continue
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20) {
      out[key] = value
    } else if (typeof value === 'string' && value.length <= 80) {
      out[key] = value.trim()
    }
  }
  return out
}

function sanitizeStringArray(raw, maxLen = 200) {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter(item => typeof item === 'string' && item.length <= 100))].slice(0, maxLen)
}

function sanitizePlaceReasons(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [key, value] of Object.entries(raw).slice(0, 100)) {
    if (typeof key === 'string' && key.length <= 80 && typeof value === 'string' && value.length <= 160) {
      out[key] = value.trim()
    }
  }
  return out
}

function validateTrip(input) {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const days = Number(input.days)
  const tier = input.tier
  const placeIds = Array.isArray(input.placeIds)
    ? [...new Set(input.placeIds.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 80 && /^[a-zA-Z0-9_-]+$/.test(id)))]
    : []
  const currency = typeof input.currency === 'string' && allowedCurrencies.has(input.currency) ? input.currency : 'USD'
  const rawPartySize = Number(input.partySize)
  const partySize = Number.isInteger(rawPartySize) && rawPartySize >= 1 && rawPartySize <= 20 ? rawPartySize : 1
  const selectedTransport = sanitizeTransportMap(input.selectedTransport)
  const checkedPrepIds = sanitizeStringArray(input.checkedPrepIds, 200)
  const checkedPlaceIds = sanitizeStringArray(input.checkedPlaceIds, 200)
  const placeReasons = sanitizePlaceReasons(input.placeReasons)
  const startDate = input.startDate ? (isValidIsoDate(input.startDate) ? input.startDate : null) : null
  const dayAssignments = sanitizeDayAssignments(input.dayAssignments)
  if (input.startDate && !startDate) return { error: 'Start date must be a valid YYYY-MM-DD date.' }
  if (!name || name.length > 80) return { error: 'Trip name must be between 1 and 80 characters.' }
  if (!Number.isInteger(days) || days < 1 || days > 21) return { error: 'Trip length must be between 1 and 21 days.' }
  if (!allowedTiers.has(tier)) return { error: 'Choose a valid budget tier.' }
  if (placeIds.length > 100) return { error: 'A trip can contain at most 100 places.' }
  return { name, days, tier, placeIds, currency, partySize, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons, startDate, dayAssignments }
}

app.get('/api/health', (request, response) => response.json({ ok: true }))

app.post('/api/auth/register', authRateLimit, async (request, response) => {
  const body = request.body || {}
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) return response.status(400).json({ error: 'Username must be 3-24 letters, numbers, or underscores.' })
  if (!/^\S+@\S+\.\S+$/.test(email)) return response.status(400).json({ error: 'Enter a valid email address.' })
  if (password.length < 8 || password.length > 128) return response.status(400).json({ error: 'Password must be 8-128 characters.' })
  try {
    const passwordHash = await bcrypt.hash(password, 12)
    const isAdmin = db.isEnvAdminEmail(email)
    const role = isAdmin ? 'admin' : 'user'
    const result = db.prepare('INSERT INTO users (username, email, password_hash, role, is_admin, email_verified) VALUES (?, ?, ?, ?, ?, 0)').run(username, email, passwordHash, role, isAdmin ? 1 : 0)
    const verifyToken = issueEmailVerifyToken(result.lastInsertRowid)
    const user = db.prepare('SELECT id, username, email, role, is_admin, email_verified FROM users WHERE id = ?').get(result.lastInsertRowid)
    setSessionCookie(response, createSession(user.id))
    const payload = { user: publicUser(user) }
    if (exposeDevAuthTokens) payload.devVerificationToken = verifyToken
    return response.status(201).json(payload)
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return response.status(409).json({ error: 'That username or email is already registered.' })
    throw error
  }
})

app.post('/api/auth/login', authRateLimit, async (request, response) => {
  const body = request.body || {}
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const user = db.prepare('SELECT id, username, email, role, is_admin, email_verified, disabled_at, password_hash FROM users WHERE email = ?').get(email)
  const passwordMatches = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH)
  if (!user || !passwordMatches) return response.status(401).json({ error: 'Email or password is incorrect.' })
  if (user.disabled_at) return response.status(403).json({ error: 'This account has been disabled.' })
  if (db.isEnvAdminEmail(email) && user.role !== 'admin') {
    db.prepare("UPDATE users SET role = 'admin', is_admin = 1 WHERE id = ?").run(user.id)
    user.role = 'admin'
    user.is_admin = 1
  }
  cleanupExpiredSessions()
  setSessionCookie(response, createSession(user.id))
  return response.json({ user: publicUser(user) })
})

app.post('/api/auth/logout', (request, response) => {
  const token = parseCookies(request)[cookieName]
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  clearSessionCookie(response)
  return response.status(204).end()
})

app.get('/api/auth/me', (request, response) => {
  const user = getAuthenticatedUser(request)
  return response.json({ user: user ? publicUser(user) : null })
})

app.post('/api/auth/verify-email', authRateLimit, (request, response) => {
  const token = typeof request.body?.token === 'string' ? request.body.token.trim() : ''
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return response.status(400).json({ error: 'Verification link is invalid or expired.' })
  const user = db.prepare(`
    SELECT id, username, email, role, is_admin, email_verified
    FROM users
    WHERE email_verify_token_hash = ? AND email_verify_expires_at > datetime('now') AND disabled_at IS NULL
  `).get(hashToken(token))
  if (!user) return response.status(400).json({ error: 'Verification link is invalid or expired.' })
  db.prepare('UPDATE users SET email_verified = 1, email_verify_token_hash = NULL, email_verify_expires_at = NULL WHERE id = ?').run(user.id)
  user.email_verified = 1
  return response.json({ ok: true, user: publicUser(user) })
})

app.post('/api/auth/resend-verification', requireAuth, authRateLimit, (request, response) => {
  if (request.user.email_verified) return response.json({ ok: true, message: 'Your email is already verified.' })
  const verifyToken = issueEmailVerifyToken(request.user.id)
  const payload = { ok: true, message: 'Verification link prepared. Email delivery is not configured on this server yet.' }
  if (exposeDevAuthTokens) {
    payload.devVerificationToken = verifyToken
    payload.message = 'Verification link ready (dev mode — no email server configured).'
  }
  return response.json(payload)
})

app.post('/api/auth/forgot-password', authRateLimit, (request, response) => {
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const generic = { ok: true, message: 'If an account matches that email, a password reset link has been prepared.' }
  if (!/^\S+@\S+\.\S+$/.test(email)) return response.json(generic)
  const user = db.prepare('SELECT id FROM users WHERE email = ? AND disabled_at IS NULL').get(email)
  if (!user) return response.json(generic)
  const resetToken = crypto.randomBytes(24).toString('hex')
  const expiresAt = toSqliteDatetime(new Date(Date.now() + 1000 * 60 * 60))
  db.prepare('UPDATE users SET reset_token_hash = ?, reset_expires_at = ? WHERE id = ?').run(hashToken(resetToken), expiresAt, user.id)
  if (exposeDevAuthTokens) {
    return response.json({ ...generic, devResetToken: resetToken })
  }
  return response.json(generic)
})

app.post('/api/auth/reset-password', authRateLimit, async (request, response) => {
  const token = typeof request.body?.token === 'string' ? request.body.token.trim() : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return response.status(400).json({ error: 'Reset link is invalid or expired.' })
  if (password.length < 8 || password.length > 128) return response.status(400).json({ error: 'Password must be 8-128 characters.' })
  const user = db.prepare(`
    SELECT id, username, email, role, is_admin, email_verified
    FROM users
    WHERE reset_token_hash = ? AND reset_expires_at > datetime('now') AND disabled_at IS NULL
  `).get(hashToken(token))
  if (!user) return response.status(400).json({ error: 'Reset link is invalid or expired.' })
  const passwordHash = await bcrypt.hash(password, 12)
  db.prepare('UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires_at = NULL WHERE id = ?').run(passwordHash, user.id)
  // Revoke older sessions after a password reset, then start a clean session for this browser.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id)
  setSessionCookie(response, createSession(user.id))
  return response.json({ ok: true, user: publicUser(user) })
})

app.post('/api/analytics/event', analyticsRateLimit, (request, response) => {
  if (request.headers.dnt === '1' || request.headers['sec-gpc'] === '1') return response.status(204).end()
  const event = typeof request.body?.event === 'string' ? request.body.event.trim() : ''
  if (!allowedFunnelEvents.has(event)) return response.status(400).json({ error: 'Unknown event.' })
  db.prepare('INSERT INTO funnel_events (event) VALUES (?)').run(event)
  return response.status(204).end()
})

const tripColumns = 'id, name, days, tier, place_ids, selected_transport, checked_prep_ids, checked_place_ids, currency, party_size, place_reasons, start_date, day_assignments, share_token, share_enabled, created_at, updated_at'

app.get('/api/trips', requireAuth, (request, response) => {
  const trips = db.prepare(`SELECT ${tripColumns} FROM trips WHERE user_id = ? ORDER BY updated_at DESC`).all(request.user.id)
  return response.json({ trips: trips.map(row => serializeTrip(row)) })
})

app.get('/api/trips/:id', requireAuth, (request, response) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return response.status(404).json({ error: 'Trip not found.' })
  const trip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  if (!trip) return response.status(404).json({ error: 'Trip not found.' })
  return response.json({ trip: serializeTrip(trip) })
})

app.post('/api/trips', requireAuth, tripWriteLimit, (request, response) => {
  const trip = validateTrip(request.body || {})
  if (trip.error) return response.status(400).json({ error: trip.error })
  const result = db.prepare(`
    INSERT INTO trips (
      user_id, name, days, tier, place_ids,
      selected_transport, checked_prep_ids, checked_place_ids,
      currency, party_size, place_reasons, start_date, day_assignments, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `).run(
    request.user.id,
    trip.name,
    trip.days,
    trip.tier,
    JSON.stringify(trip.placeIds),
    JSON.stringify(trip.selectedTransport),
    JSON.stringify(trip.checkedPrepIds),
    JSON.stringify(trip.checkedPlaceIds),
    trip.currency,
    trip.partySize,
    JSON.stringify(trip.placeReasons),
    trip.startDate,
    JSON.stringify(trip.dayAssignments)
  )
  const savedTrip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(result.lastInsertRowid, request.user.id)
  return response.status(201).json({ trip: serializeTrip(savedTrip) })
})

app.put('/api/trips/:id', requireAuth, tripWriteLimit, (request, response) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return response.status(404).json({ error: 'Trip not found.' })
  const existing = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  if (!existing) return response.status(404).json({ error: 'Trip not found.' })
  const body = request.body || {}
  const mergedInput = {
    name: body.name !== undefined ? body.name : existing.name,
    days: body.days !== undefined ? body.days : existing.days,
    tier: body.tier !== undefined ? body.tier : existing.tier,
    placeIds: body.placeIds !== undefined ? body.placeIds : safeJsonParse(existing.place_ids, []),
    currency: body.currency !== undefined ? body.currency : existing.currency,
    partySize: body.partySize !== undefined ? body.partySize : existing.party_size,
    selectedTransport: body.selectedTransport !== undefined ? body.selectedTransport : safeJsonParse(existing.selected_transport, {}),
    checkedPrepIds: body.checkedPrepIds !== undefined ? body.checkedPrepIds : safeJsonParse(existing.checked_prep_ids, []),
    checkedPlaceIds: body.checkedPlaceIds !== undefined ? body.checkedPlaceIds : safeJsonParse(existing.checked_place_ids, []),
    placeReasons: body.placeReasons !== undefined ? body.placeReasons : safeJsonParse(existing.place_reasons, {}),
    startDate: body.startDate !== undefined ? body.startDate : existing.start_date,
    dayAssignments: body.dayAssignments !== undefined ? body.dayAssignments : safeJsonParse(existing.day_assignments, {}),
  }
  const trip = validateTrip(mergedInput)
  if (trip.error) return response.status(400).json({ error: trip.error })
  db.prepare(`
    UPDATE trips
    SET name = ?, days = ?, tier = ?, place_ids = ?,
        selected_transport = ?, checked_prep_ids = ?, checked_place_ids = ?,
        currency = ?, party_size = ?, place_reasons = ?, start_date = ?, day_assignments = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND user_id = ?
  `).run(
    trip.name,
    trip.days,
    trip.tier,
    JSON.stringify(trip.placeIds),
    JSON.stringify(trip.selectedTransport),
    JSON.stringify(trip.checkedPrepIds),
    JSON.stringify(trip.checkedPlaceIds),
    trip.currency,
    trip.partySize,
    JSON.stringify(trip.placeReasons),
    trip.startDate,
    JSON.stringify(trip.dayAssignments),
    id,
    request.user.id
  )
  const savedTrip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  return response.json({ trip: serializeTrip(savedTrip) })
})

app.post('/api/trips/:id/share', requireAuth, tripWriteLimit, (request, response) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return response.status(404).json({ error: 'Trip not found.' })
  const existing = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  if (!existing) return response.status(404).json({ error: 'Trip not found.' })
  const enabled = Boolean(request.body?.enabled)
  if (enabled) {
    const token = existing.share_token || crypto.randomBytes(24).toString('hex')
    db.prepare('UPDATE trips SET share_token = ?, share_enabled = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').run(token, id, request.user.id)
  } else {
    db.prepare('UPDATE trips SET share_enabled = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').run(id, request.user.id)
  }
  const savedTrip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  return response.json({ trip: serializeTrip(savedTrip) })
})

app.get('/api/shared-trips/:token', (request, response) => {
  const token = typeof request.params.token === 'string' ? request.params.token.trim() : ''
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return response.status(404).json({ error: 'Shared trip not found or sharing was turned off.' })
  const trip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE share_token = ? AND share_enabled = 1`).get(token)
  if (!trip) return response.status(404).json({ error: 'Shared trip not found or sharing was turned off.' })
  return response.json({ trip: serializePublicSharedTrip(trip) })
})

app.delete('/api/trips/:id', requireAuth, tripWriteLimit, (request, response) => {
  const result = db.prepare('DELETE FROM trips WHERE id = ? AND user_id = ?').run(request.params.id, request.user.id)
  if (!result.changes) return response.status(404).json({ error: 'Trip not found.' })
  return response.status(204).end()
})

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback
  try {
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function serializeTrip(trip) {
  const shareEnabled = Boolean(trip.share_enabled) && Boolean(trip.share_token)
  return {
    id: trip.id,
    name: trip.name,
    days: trip.days,
    tier: trip.tier,
    placeIds: safeJsonParse(trip.place_ids, []),
    selectedTransport: safeJsonParse(trip.selected_transport, {}),
    checkedPrepIds: safeJsonParse(trip.checked_prep_ids, []),
    checkedPlaceIds: safeJsonParse(trip.checked_place_ids, []),
    currency: trip.currency || 'USD',
    partySize: Number(trip.party_size) || 1,
    placeReasons: safeJsonParse(trip.place_reasons, {}),
    startDate: trip.start_date || null,
    dayAssignments: safeJsonParse(trip.day_assignments, {}),
    shareToken: shareEnabled ? trip.share_token : null,
    shareEnabled,
    createdAt: trip.created_at,
    updatedAt: trip.updated_at,
  }
}

function serializePublicSharedTrip(trip) {
  return {
    name: trip.name,
    days: trip.days,
    tier: trip.tier,
    placeIds: safeJsonParse(trip.place_ids, []),
    selectedTransport: safeJsonParse(trip.selected_transport, {}),
    checkedPrepIds: safeJsonParse(trip.checked_prep_ids, []),
    checkedPlaceIds: safeJsonParse(trip.checked_place_ids, []),
    currency: trip.currency || 'USD',
    partySize: Number(trip.party_size) || 1,
    placeReasons: safeJsonParse(trip.place_reasons, {}),
    startDate: trip.start_date || null,
    dayAssignments: safeJsonParse(trip.day_assignments, {}),
    updatedAt: trip.updated_at,
  }
}

app.use('/api', createPlacesRouter())
app.use('/api', createSuggestionsRouter({ requireAuth, requireAdmin, getAuthenticatedUser }))
app.use('/api', createNotificationsRouter({ requireAuth }))
app.use('/api/admin', createAdminRouter({ requireAdmin }))
function renderSharedTripHtml(token, templateHtml, origin = '') {
  if (!/^[a-f0-9]{32,64}$/i.test(token)) return null
  const trip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE share_token = ? AND share_enabled = 1`).get(token)
  if (!trip) return null
  const placeIds = safeJsonParse(trip.place_ids, [])
  const title = `${trip.name} · ${trip.days}-day Cambodia itinerary`
  const description = `${trip.days} ${trip.days === 1 ? 'day' : 'days'} and ${placeIds.length} ${placeIds.length === 1 ? 'stop' : 'stops'} planned on Cambodia Explorer (${trip.tier} tier).`
  let ogImage = ''
  for (const id of placeIds) {
    if (typeof id !== 'string') continue
    const row = db.prepare('SELECT image_url FROM places WHERE id = ? AND needs_review = 0').get(id)
    if (row?.image_url) {
      ogImage = row.image_url.startsWith('http') ? row.image_url : `${origin}${row.image_url}`
      break
    }
  }
  const shareUrl = `${origin}/shared/${encodeURIComponent(token)}`
  const metaTags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${escapeHtml(shareUrl)}" />`,
    ...(ogImage ? [`<meta property="og:image" content="${escapeHtml(ogImage)}" />`, `<meta name="twitter:card" content="summary_large_image" />`] : []),
  ].join('\n    ')
  return templateHtml
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+(?:name="description"|property="og:(?:title|description|url|image)")[^>]*>\s*/gi, '')
    .replace('</head>', `    ${metaTags}\n  </head>`)
}

app.use('/uploads', express.static(uploadDir, { index: false, dotfiles: 'deny', setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }))
app.use('/images/places', express.static(placesImageDir, { index: false, dotfiles: 'deny', maxAge: '7d', setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }))

function resolveSafeOrigin(request) {
  if (process.env.CE_PUBLIC_ORIGIN) return process.env.CE_PUBLIC_ORIGIN.replace(/\/+$/, '')
  const rawHost = String(request.get('host') || '').trim()
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : `127.0.0.1:${port}`
  const protocol = request.protocol === 'https' ? 'https' : 'http'
  return `${protocol}://${safeHost}`
}

const distIndexPath = path.join(__dirname, '..', 'dist', 'index.html')
app.get('/shared/:token', (request, response, next) => {
  if (!fs.existsSync(distIndexPath)) return next()
  const templateHtml = fs.readFileSync(distIndexPath, 'utf8')
  const origin = resolveSafeOrigin(request)
  const rendered = renderSharedTripHtml(String(request.params.token || '').trim(), templateHtml, origin)
  if (!rendered) return response.status(404).type('html').send(templateHtml)
  return response.type('html').send(rendered)
})

app.use((error, request, response, next) => {
  // Body-parser and similar middleware attach a 4xx status; don't report those as server faults.
  if (error.status >= 400 && error.status < 500) return response.status(error.status).json({ error: error.type === 'entity.too.large' ? 'That upload is too large.' : 'The request could not be read.' })
  console.error(error)
  response.status(500).json({ error: 'Something went wrong on the server.' })
})

if (require.main === module) {
  cleanupExpiredSessions()
  app.listen(port, host, () => console.log(`Cambodia Explorer API listening on http://${host}:${port}`))
}

app.renderSharedTripHtml = renderSharedTripHtml
module.exports = app
