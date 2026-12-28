const fs = require('node:fs')
const path = require('node:path')
const Database = require('better-sqlite3')

const dataDirectory = path.join(__dirname, '..', 'data')
const dbPath = process.env.CE_DB_PATH || path.join(dataDirectory, 'cambodia-explorer.sqlite')
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true })

const db = new Database(dbPath)
if (dbPath !== ':memory:') db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    days INTEGER NOT NULL DEFAULT 5,
    tier TEXT NOT NULL DEFAULT 'value',
    place_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS sessions_token_hash_idx ON sessions(token_hash);
  CREATE INDEX IF NOT EXISTS trips_user_id_idx ON trips(user_id);
`)

// --- Migrations & additional tables ------------------------------------------
// CREATE TABLE IF NOT EXISTS covers fresh and existing database files alike; the
// helper below adds columns that were introduced after a table first shipped.
function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some(existing => existing.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

addColumnIfMissing('users', 'is_admin', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('users', 'role', "TEXT NOT NULL DEFAULT 'user'")
addColumnIfMissing('users', 'disabled_at', 'TEXT')
addColumnIfMissing('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('users', 'email_verify_token_hash', 'TEXT')
addColumnIfMissing('users', 'email_verify_expires_at', 'TEXT')
addColumnIfMissing('users', 'reset_token_hash', 'TEXT')
addColumnIfMissing('users', 'reset_expires_at', 'TEXT')

addColumnIfMissing('trips', 'selected_transport', "TEXT NOT NULL DEFAULT '{}'")
addColumnIfMissing('trips', 'checked_prep_ids', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('trips', 'checked_place_ids', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('trips', 'currency', "TEXT NOT NULL DEFAULT 'USD'")
addColumnIfMissing('trips', 'party_size', 'INTEGER NOT NULL DEFAULT 1')
addColumnIfMissing('trips', 'place_reasons', "TEXT NOT NULL DEFAULT '{}'")
addColumnIfMissing('trips', 'share_token', 'TEXT')
addColumnIfMissing('trips', 'share_enabled', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('trips', 'start_date', 'TEXT')
addColumnIfMissing('trips', 'day_assignments', "TEXT NOT NULL DEFAULT '{}'")

db.exec('CREATE UNIQUE INDEX IF NOT EXISTS trips_share_token_idx ON trips(share_token) WHERE share_token IS NOT NULL')

// Keep legacy is_admin and the canonical role column in sync on existing DB files.
db.exec("UPDATE users SET role = 'admin' WHERE is_admin = 1 AND role != 'admin'")
db.exec("UPDATE users SET is_admin = 1 WHERE role = 'admin' AND is_admin = 0")

db.exec(`
  CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    province TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    photo_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    review_note TEXT,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    deleted_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS suggestion_likes (
    suggestion_id INTEGER NOT NULL REFERENCES suggestions(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (suggestion_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS admin_audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    admin_username TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    suggestion_id INTEGER REFERENCES suggestions(id) ON DELETE SET NULL,
    email_sent INTEGER NOT NULL DEFAULT 0,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS places (
    id TEXT PRIMARY KEY,
    external_id TEXT,
    name TEXT NOT NULL,
    province TEXT NOT NULL,
    city TEXT NOT NULL,
    category TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    time REAL NOT NULL DEFAULT 2,
    description TEXT NOT NULL DEFAULT '',
    tip TEXT NOT NULL DEFAULT '',
    tag TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    vibe_tags TEXT NOT NULL DEFAULT '[]',
    dietary_tags TEXT NOT NULL DEFAULT '[]',
    safety_note TEXT,
    icon TEXT,
    community_pick INTEGER NOT NULL DEFAULT 0,
    wikidata_qid TEXT,
    wikipedia_url TEXT,
    wikivoyage_url TEXT,
    osm_id TEXT,
    source_urls TEXT NOT NULL DEFAULT '[]',
    image_url TEXT,
    thumb_url TEXT,
    image_source_url TEXT,
    image_author TEXT,
    image_license TEXT,
    image_license_url TEXT,
    image_width INTEGER,
    image_height INTEGER,
    gallery TEXT NOT NULL DEFAULT '[]',
    match_confidence REAL NOT NULL DEFAULT 0,
    needs_review INTEGER NOT NULL DEFAULT 0,
    review_reason TEXT,
    is_user_submitted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS suggestions_user_idx ON suggestions(user_id, created_at);
  CREATE INDEX IF NOT EXISTS suggestions_status_idx ON suggestions(status);
  CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log(created_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS funnel_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS funnel_events_event_idx ON funnel_events(event, created_at);
`)

// Migrations for places table columns (supports existing DB files that had an older places schema)
addColumnIfMissing('places', 'external_id', 'TEXT')
addColumnIfMissing('places', 'city', "TEXT NOT NULL DEFAULT ''")
addColumnIfMissing('places', 'cost', 'REAL NOT NULL DEFAULT 0')
addColumnIfMissing('places', 'time', 'REAL NOT NULL DEFAULT 2')
addColumnIfMissing('places', 'tip', "TEXT NOT NULL DEFAULT ''")
addColumnIfMissing('places', 'tag', 'TEXT')
addColumnIfMissing('places', 'tags', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('places', 'vibe_tags', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('places', 'dietary_tags', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('places', 'safety_note', 'TEXT')
addColumnIfMissing('places', 'icon', 'TEXT')
addColumnIfMissing('places', 'community_pick', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('places', 'wikidata_qid', 'TEXT')
addColumnIfMissing('places', 'wikipedia_url', 'TEXT')
addColumnIfMissing('places', 'wikivoyage_url', 'TEXT')
addColumnIfMissing('places', 'osm_id', 'TEXT')
addColumnIfMissing('places', 'source_urls', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('places', 'image_url', 'TEXT')
addColumnIfMissing('places', 'thumb_url', 'TEXT')
addColumnIfMissing('places', 'image_source_url', 'TEXT')
addColumnIfMissing('places', 'image_author', 'TEXT')
addColumnIfMissing('places', 'image_license', 'TEXT')
addColumnIfMissing('places', 'image_license_url', 'TEXT')
addColumnIfMissing('places', 'image_width', 'INTEGER')
addColumnIfMissing('places', 'image_height', 'INTEGER')
addColumnIfMissing('places', 'gallery', "TEXT NOT NULL DEFAULT '[]'")
addColumnIfMissing('places', 'match_confidence', 'REAL NOT NULL DEFAULT 0')
addColumnIfMissing('places', 'needs_review', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('places', 'review_reason', 'TEXT')
addColumnIfMissing('places', 'is_user_submitted', 'INTEGER NOT NULL DEFAULT 0')
addColumnIfMissing('places', 'updated_at', 'TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')

db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS places_external_id_idx ON places(external_id) WHERE external_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS places_province_idx ON places(province);
  CREATE INDEX IF NOT EXISTS places_category_idx ON places(category);
  CREATE INDEX IF NOT EXISTS places_slideshow_idx ON places(needs_review, province, category);
`)

function hydratePlacesIfEmpty() {
  if (dbPath === ':memory:') return
  const count = db.prepare('SELECT COUNT(*) AS count FROM places').get().count
  if (count > 0) return
  const seededPath = path.join(__dirname, '..', 'src', 'data', 'seededPlaces.json')
  if (!fs.existsSync(seededPath)) return
  try {
    const items = JSON.parse(fs.readFileSync(seededPath, 'utf8'))
    if (!Array.isArray(items) || !items.length) return
    const insert = db.prepare(`
      INSERT OR IGNORE INTO places (
        id, external_id, name, province, city, category, lat, lng,
        cost, time, description, tip, tag, tags, vibe_tags, dietary_tags,
        safety_note, icon, community_pick,
        wikidata_qid, wikipedia_url, wikivoyage_url, osm_id,
        image_url, thumb_url, image_source_url, image_author, image_license, image_license_url,
        gallery, match_confidence, needs_review, is_user_submitted
      ) VALUES (
        @id, @externalId, @name, @province, @city, @category, @lat, @lng,
        @cost, @time, @description, @tip, @tag, @tags, @vibeTags, @dietaryTags,
        @safetyNote, @icon, @communityPick,
        @wikidataQid, @wikipediaUrl, @wikivoyageUrl, @osmId,
        @imageUrl, @thumbUrl, @imageSourceUrl, @imageAuthor, @imageLicense, @imageLicenseUrl,
        @gallery, @matchConfidence, @needsReview, 0
      )
    `)
    const tx = db.transaction(list => {
      for (const p of list) {
        insert.run({
          id: p.id,
          externalId: p.externalId || `catalog:${p.id}`,
          name: p.name,
          province: p.province,
          city: p.city || p.province,
          category: p.category,
          lat: p.lat ?? p.coords?.[0] ?? 0,
          lng: p.lng ?? p.coords?.[1] ?? 0,
          cost: Number(p.cost || 0),
          time: Number(p.time || 2),
          description: p.description || '',
          tip: p.tip || '',
          tag: p.tag || null,
          tags: JSON.stringify(p.tags || []),
          vibeTags: JSON.stringify(p.vibeTags || p.tags || []),
          dietaryTags: JSON.stringify(p.dietaryTags || []),
          safetyNote: p.safetyNote || null,
          icon: p.icon || '✦',
          communityPick: p.communityPick ? 1 : 0,
          wikidataQid: p.wikidataQid || null,
          wikipediaUrl: p.wikipediaUrl || null,
          wikivoyageUrl: p.wikivoyageUrl || null,
          osmId: p.osmId || null,
          imageUrl: p.imageUrl || null,
          thumbUrl: p.thumbUrl || null,
          imageSourceUrl: p.credit?.sourceUrl || null,
          imageAuthor: p.credit?.author || null,
          imageLicense: p.credit?.license || null,
          imageLicenseUrl: p.credit?.licenseUrl || null,
          gallery: JSON.stringify(Array.isArray(p.gallery) ? p.gallery : []),
          matchConfidence: Number(p.matchConfidence || 0),
          needsReview: p.needsReview ? 1 : 0,
        })
      }
    })
    tx(items)
  } catch {
    // Ignore malformed snapshot; npm run seed:places can repopulate
  }
}

hydratePlacesIfEmpty()

function parseAdminEmails() {
  return (process.env.CE_ADMIN_EMAILS || '')
    .split(',')
    .map(email => email.trim().toLowerCase())
    .filter(Boolean)
}

function syncEnvAdmins() {
  const emails = parseAdminEmails()
  if (!emails.length) return
  const promote = db.prepare("UPDATE users SET role = 'admin', is_admin = 1 WHERE lower(email) = ?")
  for (const email of emails) promote.run(email)
}

syncEnvAdmins()

db.syncEnvAdmins = syncEnvAdmins
db.isEnvAdminEmail = email => parseAdminEmails().includes(String(email || '').trim().toLowerCase())

module.exports = db
