const crypto = require('node:crypto')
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
const DUMMY_HASH = bcrypt.hashSync('cambodia-explorer-timing-safe-placeholder', 12)

app.set('trust proxy', 1)
app.disable('x-powered-by')
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com', 'https://*.tile.openstreetmap.org'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
}))
app.use(express.json({ limit: '32kb' }))

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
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
  }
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
    SELECT users.id, users.username, users.email, users.role, users.is_admin, users.disabled_at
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
  const placeIds = Array.isArray(input.placeIds) ? [...new Set(input.placeIds.filter(id => typeof id === 'string'))] : []
  const currency = typeof input.currency === 'string' && allowedCurrencies.has(input.currency) ? input.currency : 'USD'
  const rawPartySize = Number(input.partySize)
  const partySize = Number.isInteger(rawPartySize) && rawPartySize >= 1 && rawPartySize <= 20 ? rawPartySize : 1
  const selectedTransport = sanitizeTransportMap(input.selectedTransport)
  const checkedPrepIds = sanitizeStringArray(input.checkedPrepIds, 200)
  const checkedPlaceIds = sanitizeStringArray(input.checkedPlaceIds, 200)
  const placeReasons = sanitizePlaceReasons(input.placeReasons)
  if (!name || name.length > 80) return { error: 'Trip name must be between 1 and 80 characters.' }
  if (!Number.isInteger(days) || days < 1 || days > 21) return { error: 'Trip length must be between 1 and 21 days.' }
  if (!allowedTiers.has(tier)) return { error: 'Choose a valid budget tier.' }
  if (placeIds.length > 100) return { error: 'A trip can contain at most 100 places.' }
  return { name, days, tier, placeIds, currency, partySize, selectedTransport, checkedPrepIds, checkedPlaceIds, placeReasons }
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
    const result = db.prepare('INSERT INTO users (username, email, password_hash, role, is_admin) VALUES (?, ?, ?, ?, ?)').run(username, email, passwordHash, role, isAdmin ? 1 : 0)
    const user = db.prepare('SELECT id, username, email, role, is_admin FROM users WHERE id = ?').get(result.lastInsertRowid)
    setSessionCookie(response, createSession(user.id))
    return response.status(201).json({ user: publicUser(user) })
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return response.status(409).json({ error: 'That username or email is already registered.' })
    throw error
  }
})

app.post('/api/auth/login', authRateLimit, async (request, response) => {
  const body = request.body || {}
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const user = db.prepare('SELECT id, username, email, role, is_admin, disabled_at, password_hash FROM users WHERE email = ?').get(email)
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

const tripColumns = 'id, name, days, tier, place_ids, selected_transport, checked_prep_ids, checked_place_ids, currency, party_size, place_reasons, share_token, share_enabled, created_at, updated_at'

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

app.post('/api/trips', requireAuth, (request, response) => {
  const trip = validateTrip(request.body || {})
  if (trip.error) return response.status(400).json({ error: trip.error })
  const result = db.prepare(`
    INSERT INTO trips (
      user_id, name, days, tier, place_ids,
      selected_transport, checked_prep_ids, checked_place_ids,
      currency, party_size, place_reasons, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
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
    JSON.stringify(trip.placeReasons)
  )
  const savedTrip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(result.lastInsertRowid, request.user.id)
  return response.status(201).json({ trip: serializeTrip(savedTrip) })
})

app.put('/api/trips/:id', requireAuth, (request, response) => {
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
  }
  const trip = validateTrip(mergedInput)
  if (trip.error) return response.status(400).json({ error: trip.error })
  db.prepare(`
    UPDATE trips
    SET name = ?, days = ?, tier = ?, place_ids = ?,
        selected_transport = ?, checked_prep_ids = ?, checked_place_ids = ?,
        currency = ?, party_size = ?, place_reasons = ?, updated_at = CURRENT_TIMESTAMP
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
    id,
    request.user.id
  )
  const savedTrip = db.prepare(`SELECT ${tripColumns} FROM trips WHERE id = ? AND user_id = ?`).get(id, request.user.id)
  return response.json({ trip: serializeTrip(savedTrip) })
})

app.post('/api/trips/:id/share', requireAuth, (request, response) => {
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

app.delete('/api/trips/:id', requireAuth, (request, response) => {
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
    updatedAt: trip.updated_at,
  }
}

app.use('/api', createPlacesRouter())
app.use('/api', createSuggestionsRouter({ requireAuth, requireAdmin, getAuthenticatedUser }))
app.use('/api', createNotificationsRouter({ requireAuth }))
app.use('/api/admin', createAdminRouter({ requireAdmin }))
app.use('/uploads', express.static(uploadDir, { index: false, dotfiles: 'deny', setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }))
app.use('/images/places', express.static(placesImageDir, { index: false, dotfiles: 'deny', maxAge: '7d', setHeaders: res => res.setHeader('X-Content-Type-Options', 'nosniff') }))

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

module.exports = app
