const path = require('node:path')
const express = require('express')
const db = require('./db.cjs')

const placesImageDir = process.env.CE_PLACES_IMAGE_DIR || path.join(__dirname, '..', 'public', 'images', 'places')

function safeParseArray(raw) {
  if (!raw || typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function buildCredit(row) {
  if (!row.image_author && !row.image_license && !row.image_source_url) return null
  return {
    author: row.image_author || 'Wikimedia Commons contributor',
    license: row.image_license || 'CC BY-SA',
    licenseUrl: row.image_license_url || null,
    sourceUrl: row.image_source_url || null,
  }
}

function serializeGallery(row, verifiedImage, verifiedThumb) {
  if (row.needs_review) return []
  const raw = safeParseArray(row.gallery)
  const cleaned = raw
    .filter(item => item && typeof item.imageUrl === 'string' && item.imageUrl.trim())
    .map(item => ({
      imageUrl: item.imageUrl,
      thumbUrl: item.thumbUrl || item.imageUrl,
      credit: item.credit || null,
    }))
  if (cleaned.length > 0) return cleaned
  if (verifiedImage) {
    return [
      {
        imageUrl: verifiedImage,
        thumbUrl: verifiedThumb || verifiedImage,
        credit: buildCredit(row),
      },
    ]
  }
  return []
}

function serializePlaceRow(row) {
  const tags = safeParseArray(row.tags)
  const vibeTags = safeParseArray(row.vibe_tags)
  const dietaryTags = safeParseArray(row.dietary_tags)
  const verifiedImage = !row.needs_review && row.image_url ? row.image_url : ''
  const verifiedThumb = !row.needs_review && row.thumb_url ? row.thumb_url : verifiedImage
  const gallery = serializeGallery(row, verifiedImage, verifiedThumb)
  return {
    id: row.id,
    externalId: row.external_id || null,
    name: row.name,
    province: row.province,
    city: row.city || row.province,
    category: row.category,
    coords: [row.lat, row.lng],
    lat: row.lat,
    lng: row.lng,
    cost: Number(row.cost || 0),
    time: Number(row.time || 2),
    description: row.description || '',
    tip: row.tip || '',
    tag: row.tag || null,
    tags,
    vibeTags: vibeTags.length ? vibeTags : tags,
    dietaryTags,
    safetyNote: row.safety_note || undefined,
    icon: row.icon || '✦',
    communityPick: Boolean(row.community_pick),
    image: verifiedImage,
    imageUrl: verifiedImage || null,
    thumbUrl: verifiedThumb || null,
    credit: verifiedImage ? buildCredit(row) : null,
    gallery,
    wikidataQid: row.wikidata_qid || null,
    wikipediaUrl: row.wikipedia_url || null,
    wikivoyageUrl: row.wikivoyage_url || null,
    osmId: row.osm_id || null,
    matchConfidence: Number(row.match_confidence || 0),
    needsReview: Boolean(row.needs_review),
  }
}

function serializeSlideRow(row) {
  return {
    id: row.id,
    name: row.name,
    province: row.province,
    city: row.city || row.province,
    category: row.category,
    imageUrl: row.image_url,
    thumbUrl: row.thumb_url || row.image_url,
    credit: buildCredit(row),
  }
}

function serializePlaceGallerySlides(row) {
  const verifiedImage = !row.needs_review && row.image_url ? row.image_url : ''
  const verifiedThumb = !row.needs_review && row.thumb_url ? row.thumb_url : verifiedImage
  const gallery = serializeGallery(row, verifiedImage, verifiedThumb)
  return gallery.map((item, idx) => ({
    id: `${row.id}:${idx}`,
    placeId: row.id,
    name: row.name,
    province: row.province,
    city: row.city || row.province,
    category: row.category,
    imageUrl: item.imageUrl,
    thumbUrl: item.thumbUrl || item.imageUrl,
    credit: item.credit || null,
  }))
}

function shuffleInPlace(array) {
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = array[i]
    array[i] = array[j]
    array[j] = temp
  }
  return array
}

function createPlacesRouter() {
  const router = express.Router()

  router.get('/places', (request, response) => {
    const province = typeof request.query.province === 'string' ? request.query.province.trim() : ''
    const category = typeof request.query.category === 'string' ? request.query.category.trim() : ''
    const clauses = []
    const params = []
    if (province && province !== 'All') {
      clauses.push('province = ?')
      params.push(province)
    }
    if (category && category !== 'All') {
      clauses.push('category = ?')
      params.push(category)
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = db.prepare(`SELECT * FROM places ${whereSql} ORDER BY province ASC, name ASC`).all(...params)
    return response.json({ places: rows.map(serializePlaceRow) })
  })

  router.get('/places/slideshow', (request, response) => {
    const placeId = typeof request.query.placeId === 'string' ? request.query.placeId.trim() : ''
    if (placeId) {
      const row = db.prepare('SELECT * FROM places WHERE id = ?').get(placeId)
      if (!row) return response.status(404).json({ error: 'Place not found.' })
      return response.json({ slides: serializePlaceGallerySlides(row) })
    }

    const province = typeof request.query.province === 'string' ? request.query.province.trim() : ''
    const category = typeof request.query.category === 'string' ? request.query.category.trim() : ''
    const clauses = [
      'needs_review = 0',
      "image_url IS NOT NULL AND image_url != ''",
    ]
    const params = []
    if (province && province !== 'All') {
      clauses.push('province = ?')
      params.push(province)
    }
    if (category && category !== 'All') {
      clauses.push('category = ?')
      params.push(category)
    }
    const whereSql = `WHERE ${clauses.join(' AND ')}`
    const rows = db.prepare(`
      SELECT id, name, province, city, category, image_url, thumb_url,
             image_author, image_license, image_license_url, image_source_url
      FROM places
      ${whereSql}
    `).all(...params)
    const slides = shuffleInPlace(rows.map(serializeSlideRow))
    return response.json({ slides })
  })

  router.get('/places/:id/slideshow', (request, response) => {
    const id = typeof request.params.id === 'string' ? request.params.id.trim() : ''
    const row = db.prepare('SELECT * FROM places WHERE id = ?').get(id)
    if (!row) return response.status(404).json({ error: 'Place not found.' })
    return response.json({ slides: serializePlaceGallerySlides(row) })
  })

  return router
}

module.exports = {
  createPlacesRouter,
  placesImageDir,
  serializePlaceRow,
  serializeSlideRow,
  serializePlaceGallerySlides,
}
