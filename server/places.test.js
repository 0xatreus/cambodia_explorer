// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import request from 'supertest'

process.env.CE_DB_PATH = ':memory:'
process.env.NODE_ENV = 'test'

const require = createRequire(import.meta.url)
const app = require('./index.cjs')
const db = require('./db.cjs')

function resetPlaces() {
  db.exec('DELETE FROM places;')
}

function insertPlace(overrides = {}) {
  const base = {
    id: 'angkor-wat',
    external_id: 'wikidata:Q43473:angkor-wat',
    name: 'Angkor Wat at sunrise',
    province: 'Siem Reap',
    city: 'Siem Reap',
    category: 'Sights',
    lat: 13.4125,
    lng: 103.8667,
    cost: 37,
    time: 4,
    description: 'Built in the early twelfth century under King Suryavarman II.',
    tip: 'Arrive by 5:15am.',
    tag: 'First-timer favourite',
    tags: JSON.stringify(['historical', 'must-see']),
    vibe_tags: JSON.stringify(['must-see']),
    dietary_tags: JSON.stringify([]),
    safety_note: null,
    icon: '☼',
    community_pick: 0,
    wikidata_qid: 'Q43473',
    wikipedia_url: 'https://en.wikipedia.org/wiki/Angkor_Wat',
    wikivoyage_url: 'https://en.wikivoyage.org/wiki/Angkor_Archaeological_Park',
    osm_id: 'relation/2200123',
    source_urls: JSON.stringify(['https://www.wikidata.org/wiki/Q43473']),
    image_url: '/images/places/angkor-wat.webp',
    thumb_url: '/images/places/angkor-wat-thumb.webp',
    image_source_url: 'https://commons.wikimedia.org/wiki/File:Angkor_Wat.jpg',
    image_author: 'Bjørn Christian Tørrissen',
    image_license: 'CC BY-SA 4.0',
    image_license_url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    image_width: 1600,
    image_height: 1067,
    gallery: JSON.stringify([]),
    match_confidence: 0.98,
    needs_review: 0,
    review_reason: null,
    is_user_submitted: 0,
    ...overrides,
  }
  db.prepare(`
    INSERT INTO places (
      id, external_id, name, province, city, category, lat, lng,
      cost, time, description, tip, tag, tags, vibe_tags, dietary_tags,
      safety_note, icon, community_pick,
      wikidata_qid, wikipedia_url, wikivoyage_url, osm_id, source_urls,
      image_url, thumb_url, image_source_url, image_author, image_license, image_license_url,
      image_width, image_height, gallery, match_confidence, needs_review, review_reason, is_user_submitted
    ) VALUES (
      @id, @external_id, @name, @province, @city, @category, @lat, @lng,
      @cost, @time, @description, @tip, @tag, @tags, @vibe_tags, @dietary_tags,
      @safety_note, @icon, @community_pick,
      @wikidata_qid, @wikipedia_url, @wikivoyage_url, @osm_id, @source_urls,
      @image_url, @thumb_url, @image_source_url, @image_author, @image_license, @image_license_url,
      @image_width, @image_height, @gallery, @match_confidence, @needs_review, @review_reason, @is_user_submitted
    )
  `).run(base)
}

describe('GET /api/places and /api/places/slideshow', () => {
  beforeEach(resetPlaces)

  it('returns seeded places and hides unverified images when needs_review = 1', async () => {
    insertPlace({ id: 'angkor-wat', needs_review: 0 })
    insertPlace({
      id: 'low-conf-spot',
      external_id: 'catalog:low-conf-spot',
      name: 'Low Confidence Spot',
      province: 'Kampot',
      city: 'Kampot',
      category: 'Nature',
      image_url: '/images/places/low-conf-spot.webp',
      thumb_url: '/images/places/low-conf-spot-thumb.webp',
      match_confidence: 0.58,
      needs_review: 1,
      review_reason: 'low_image_confidence',
    })

    const res = await request(app).get('/api/places')
    expect(res.status).toBe(200)
    expect(res.body.places).toHaveLength(2)

    const angkor = res.body.places.find(p => p.id === 'angkor-wat')
    expect(angkor.imageUrl).toBe('/images/places/angkor-wat.webp')
    expect(angkor.credit).toMatchObject({
      author: 'Bjørn Christian Tørrissen',
      license: 'CC BY-SA 4.0',
    })

    const lowConf = res.body.places.find(p => p.id === 'low-conf-spot')
    expect(lowConf.needsReview).toBe(true)
    expect(lowConf.imageUrl).toBeNull()
    expect(lowConf.image).toBe('')
  })

  it('GET /api/places/slideshow returns only verified places (needs_review = 0) and respects province/category filters', async () => {
    insertPlace({ id: 'angkor-wat', province: 'Siem Reap', category: 'Sights', needs_review: 0 })
    insertPlace({
      id: 'bokor-national-park',
      external_id: 'wikidata:Q1142891:bokor',
      name: 'Bokor National Park',
      province: 'Kampot',
      city: 'Kampot',
      category: 'Nature',
      image_url: '/images/places/bokor-national-park.webp',
      thumb_url: '/images/places/bokor-national-park-thumb.webp',
      needs_review: 0,
    })
    insertPlace({
      id: 'needs-review-kampot',
      external_id: 'catalog:needs-review-kampot',
      name: 'Needs Review Spot',
      province: 'Kampot',
      city: 'Kampot',
      category: 'Nature',
      image_url: '/images/places/needs-review-kampot.webp',
      needs_review: 1,
    })

    const allSlides = await request(app).get('/api/places/slideshow')
    expect(allSlides.status).toBe(200)
    expect(allSlides.body.slides.map(s => s.id).sort()).toEqual(['angkor-wat', 'bokor-national-park'])

    const kampotOnly = await request(app).get('/api/places/slideshow?province=Kampot')
    expect(kampotOnly.body.slides).toHaveLength(1)
    expect(kampotOnly.body.slides[0].id).toBe('bokor-national-park')

    const sightsOnly = await request(app).get('/api/places/slideshow?category=Sights')
    expect(sightsOnly.body.slides).toHaveLength(1)
    expect(sightsOnly.body.slides[0].id).toBe('angkor-wat')
  })

  it('GET /api/places/:id/slideshow returns only that specific place gallery photos', async () => {
    const gallery = [
      {
        imageUrl: '/images/places/angkor-wat.webp',
        thumbUrl: '/images/places/angkor-wat-thumb.webp',
        credit: { author: 'Photographer A', license: 'CC BY-SA 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Angkor_1.jpg' },
      },
      {
        imageUrl: '/images/places/angkor-wat-2.webp',
        thumbUrl: '/images/places/angkor-wat-2.webp',
        credit: { author: 'Photographer B', license: 'CC BY 4.0', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Angkor_2.jpg' },
      },
    ]
    insertPlace({ id: 'angkor-wat', gallery: JSON.stringify(gallery), needs_review: 0 })
    insertPlace({
      id: 'bayon-temple',
      external_id: 'wikidata:Q43474:bayon',
      name: 'Bayon Temple',
      province: 'Siem Reap',
      city: 'Siem Reap',
      category: 'Sights',
      image_url: '/images/places/bayon-temple.webp',
      needs_review: 0,
    })

    const res = await request(app).get('/api/places/angkor-wat/slideshow')
    expect(res.status).toBe(200)
    expect(res.body.slides).toHaveLength(2)
    expect(res.body.slides.every(s => s.placeId === 'angkor-wat')).toBe(true)
    expect(res.body.slides.map(s => s.imageUrl)).toEqual([
      '/images/places/angkor-wat.webp',
      '/images/places/angkor-wat-2.webp',
    ])
  })
})
