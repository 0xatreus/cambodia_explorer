#!/usr/bin/env node
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')
const db = require('../server/db.cjs')
const { serializePlaceRow } = require('../server/places.cjs')
const { haversineMeters, locate, namesSimilar } = require('../server/geo.cjs')
const filterOptions = require('../src/data/filterOptions.json')
const { PROVINCE_DEFINITIONS, CURATED_CANDIDATES } = require('./province-catalog.cjs')

let extraCandidates = []
try {
  extraCandidates = require('./province-catalog-rest.cjs').EXTRA_CANDIDATES || []
} catch {
  extraCandidates = []
}

const ALL_CANDIDATES = [...CURATED_CANDIDATES, ...extraCandidates]
const USER_AGENT = 'CambodiaExplorerSeedBot/1.0 (https://github.com/cambodia-explorer; open-data-seed@cambodia-explorer.org) Node.js'
const CACHE_DIR = path.join(__dirname, '..', 'data', 'cache')
const IMAGE_OUT_DIR = path.join(__dirname, '..', 'public', 'images', 'places')
const REPORT_CSV_PATH = path.join(__dirname, '..', 'data', 'review-report.csv')
const CATALOG_SUMMARY_PATH = path.join(__dirname, '..', 'src', 'data', 'catalogSummary.json')
const SEEDED_PLACES_PATH = path.join(__dirname, '..', 'src', 'data', 'seededPlaces.json')
const VALID_CATEGORIES = new Set(filterOptions.categories)
const VALID_VIBE_TAGS = new Set(filterOptions.vibeTags.map(t => t.id))

fs.mkdirSync(CACHE_DIR, { recursive: true })
fs.mkdirSync(IMAGE_OUT_DIR, { recursive: true })

function parseArgs(argv) {
  const opts = {
    provinces: null,
    dryRun: false,
    writeReport: false,
    syncOnly: false,
  }
  for (const arg of argv) {
    if (arg === '--dry-run') opts.dryRun = true
    else if (arg === '--report') opts.writeReport = true
    else if (arg === '--sync-only') opts.syncOnly = true
    else if (arg.startsWith('--province=')) {
      const raw = arg.slice('--province='.length).trim()
      if (raw) {
        opts.provinces = raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
      }
    }
  }
  return opts
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function cacheKey(prefix, identifier) {
  const hash = crypto.createHash('sha1').update(String(identifier)).digest('hex')
  return path.join(CACHE_DIR, `${prefix}-${hash}.json`)
}

async function fetchJsonCached(prefix, url, { ttlMs = 30 * 24 * 3600 * 1000, delayMs = 150, timeoutMs = 15000, maxAttempts = 3, cacheNull = false } = {}) {
  const file = cacheKey(prefix, url)
  if (fs.existsSync(file)) {
    const stat = fs.statSync(file)
    if (Date.now() - stat.mtimeMs < ttlMs) {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        // corrupt cache, refetch
      }
    }
  }
  await sleep(delayMs)
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (response.status === 429 || response.status >= 500) {
        if (attempt < maxAttempts) await sleep(attempt * 1000)
        continue
      }
      if (!response.ok) {
        if (cacheNull) fs.writeFileSync(file, 'null')
        return null
      }
      const data = await response.json()
      fs.writeFileSync(file, JSON.stringify(data))
      return data
    } catch {
      if (attempt < maxAttempts) await sleep(attempt * 600)
    }
  }
  if (cacheNull) fs.writeFileSync(file, 'null')
  return null
}

function stripHtml(raw) {
  if (!raw || typeof raw !== 'string') return ''
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeLicense(extmeta = {}) {
  const shortName = stripHtml(extmeta.LicenseShortName?.value || '')
  const usage = stripHtml(extmeta.UsageTerms?.value || '')
  const licenseCode = stripHtml(extmeta.License?.value || '')
  const licenseUrl = stripHtml(extmeta.LicenseUrl?.value || '')
  const combined = `${shortName} ${usage} ${licenseCode}`.toLowerCase()

  if (/\b(nc|nd|non-?commercial|no-?deriv|fair\s*use|all\s*rights\s*reserved|copyrighted\s*free\s*use\s*provided)\b/i.test(combined)) {
    return null
  }
  if (/\bcc0\b/i.test(combined)) {
    return { license: 'CC0 1.0', licenseUrl: licenseUrl || 'https://creativecommons.org/publicdomain/zero/1.0/' }
  }
  if (/\b(public\s*domain|pd-|cc-pd)\b/i.test(combined)) {
    return { license: 'Public domain', licenseUrl: licenseUrl || 'https://creativecommons.org/publicdomain/mark/1.0/' }
  }
  const bySaMatch = combined.match(/cc[\s-]*by[\s-]*sa(?:[\s-]*(\d\.\d))?/i)
  if (bySaMatch) {
    const ver = bySaMatch[1] || '4.0'
    return { license: `CC BY-SA ${ver}`, licenseUrl: licenseUrl || `https://creativecommons.org/licenses/by-sa/${ver}/` }
  }
  const byMatch = combined.match(/cc[\s-]*by(?!\s*-?\s*sa)(?:[\s-]*(\d\.\d))?/i)
  if (byMatch) {
    const ver = byMatch[1] || '4.0'
    return { license: `CC BY ${ver}`, licenseUrl: licenseUrl || `https://creativecommons.org/licenses/by/${ver}/` }
  }
  return null
}

function extractAuthor(extmeta = {}) {
  const rawArtist = stripHtml(extmeta.Artist?.value || '')
  const rawCredit = stripHtml(extmeta.Credit?.value || '')
  let author = rawArtist || rawCredit || 'Wikimedia Commons contributor'
  author = author
    .replace(/^Own work\s*/i, '')
    .replace(/\bUser:\s*/gi, '')
    .replace(/\s*\(talk\s*\|?\s*contribs?\)/gi, '')
    .trim()
  if (!author || /^own work$/i.test(author)) author = 'Wikimedia Commons contributor'
  if (author.length > 90) author = `${author.slice(0, 87)}...`
  return author
}

// Resolve verified Wikidata QIDs from English Wikipedia titles
async function resolveWikipediaToQids(titles = []) {
  const unique = [...new Set(titles.filter(Boolean))]
  const titleToQid = new Map()
  for (let i = 0; i < unique.length; i += 25) {
    const batch = unique.slice(i, i + 25)
    const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(batch.join('|'))}&prop=pageprops&redirects=1&format=json`
    const data = await fetchJsonCached('wp-qids', url)
    const redirects = new Map()
    for (const r of data?.query?.redirects || []) {
      redirects.set(r.to, r.from)
    }
    const normalized = new Map()
    for (const n of data?.query?.normalized || []) {
      normalized.set(n.to, n.from)
    }
    for (const page of Object.values(data?.query?.pages || {})) {
      const qid = page?.pageprops?.wikibase_item
      if (!qid) continue
      const canonical = page.title
      const origFromRedirect = redirects.get(canonical) || canonical
      const origFromNorm = normalized.get(origFromRedirect) || origFromRedirect
      titleToQid.set(canonical.toLowerCase(), qid)
      titleToQid.set(origFromRedirect.toLowerCase(), qid)
      titleToQid.set(origFromNorm.toLowerCase(), qid)
    }
  }
  return titleToQid
}

// Parse Wikivoyage listings ({{see|...}}, {{do|...}}, {{eat|...}}) for a province's pages
async function fetchWikivoyageListings(pages = []) {
  const listings = []
  for (const page of pages) {
    const url = `https://en.wikivoyage.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json`
    const data = await fetchJsonCached('wikivoyage', url)
    const wikitext = data?.parse?.wikitext?.['*']
    if (!wikitext) continue
    const templateRegex = /\{\{(see|do|eat|buy|listing)\b([\s\S]*?)\}\}/gi
    let match
    while ((match = templateRegex.exec(wikitext)) !== null) {
      const type = match[1].toLowerCase()
      const body = match[2]
      const fields = {}
      for (const part of body.split('|')) {
        const eq = part.indexOf('=')
        if (eq === -1) continue
        const k = part.slice(0, eq).trim().toLowerCase()
        const v = part.slice(eq + 1).trim()
        fields[k] = v
      }
      if (fields.name) {
        listings.push({
          page,
          type,
          name: fields.name.replace(/\[\[|\]\]/g, ''),
          lat: fields.lat ? Number(fields.lat) : null,
          lng: fields.long ? Number(fields.long) : null,
          wikidata: fields.wikidata || null,
          wikipedia: fields.wikipedia || null,
          image: fields.image || null,
          url: `https://en.wikivoyage.org/wiki/${encodeURIComponent(page)}`,
        })
      }
    }
  }
  return listings
}

// Fetch Wikidata entity metadata in batches and verify Cambodia (P17 = Q424 or Cambodia coords)
async function fetchWikidataEntities(qids = []) {
  const unique = [...new Set(qids.filter(Boolean))]
  const out = new Map()
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40)
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${batch.join('|')}&props=claims|sitelinks|labels|descriptions&languages=en&format=json`
    const data = await fetchJsonCached('wikidata-entities', url)
    const entities = data?.entities || {}
    for (const [qid, entity] of Object.entries(entities)) {
      if (!entity || entity.missing !== undefined) continue
      const countries = (entity.claims?.P17 || [])
        .map(c => c?.mainsnak?.datavalue?.value?.id)
        .filter(Boolean)
      const coordVal = entity.claims?.P625?.[0]?.mainsnak?.datavalue?.value || null
      const coords = coordVal ? [coordVal.latitude, coordVal.longitude] : null
      const desc = (entity.descriptions?.en?.value || '').toLowerCase()
      const label = (entity.labels?.en?.value || '').toLowerCase()

      const isInCambodia =
        countries.includes('Q424') ||
        (coords && !locate(coords[0], coords[1]).error) ||
        desc.includes('cambodia') ||
        desc.includes('khmer') ||
        desc.includes('angkor') ||
        label.includes('cambodia') ||
        label.includes('kampot')

      if (!isInCambodia) {
        continue
      }

      const p18 = entity.claims?.P18?.[0]?.mainsnak?.datavalue?.value || null
      const p373 = entity.claims?.P373?.[0]?.mainsnak?.datavalue?.value || null
      const sitelinkCount = Object.keys(entity.sitelinks || {}).length
      const enwiki = entity.sitelinks?.enwiki?.title || null
      const enwikivoyage = entity.sitelinks?.enwikivoyage?.title || null
      out.set(qid, {
        qid,
        label: entity.labels?.en?.value || null,
        description: entity.descriptions?.en?.value || null,
        p18,
        p373,
        coords,
        sitelinkCount,
        enwiki,
        enwikivoyage,
      })
    }
  }
  return out
}

// Query Overpass API for notable OSM features around the province
async function fetchOverpassSignals(provinceDef) {
  const delta = 0.45
  const minLat = (provinceDef.lat - delta).toFixed(3)
  const maxLat = (provinceDef.lat + delta).toFixed(3)
  const minLng = (provinceDef.lng - delta).toFixed(3)
  const maxLng = (provinceDef.lng + delta).toFixed(3)
  const query = `[out:json][timeout:15];(nwr["wikidata"](${minLat},${minLng},${maxLat},${maxLng});nwr["tourism"~"attraction|museum|viewpoint"](${minLat},${minLng},${maxLat},${maxLng});nwr["historic"~"temple|ruins|archaeological_site|monument|memorial"](${minLat},${minLng},${maxLat},${maxLng});nwr["natural"~"waterfall|beach|cave_entrance"](${minLat},${minLng},${maxLat},${maxLng}););out center 150;`
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`
  const data = await fetchJsonCached(`overpass-${provinceDef.slug}`, url, { delayMs: 200, timeoutMs: 6000, maxAttempts: 1, cacheNull: true })
  if (!data?.elements) return []
  return data.elements.map(el => ({
    osmId: `${el.type}/${el.id}`,
    name: el.tags?.['name:en'] || el.tags?.name || '',
    wikidata: el.tags?.wikidata || null,
    wikipedia: el.tags?.wikipedia || null,
    tourism: el.tags?.tourism || null,
    historic: el.tags?.historic || null,
    natural: el.tags?.natural || null,
    lat: el.lat ?? el.center?.lat ?? null,
    lng: el.lon ?? el.center?.lon ?? null,
  })).filter(el => el.lat && el.lng)
}

async function fetchCommonsCategoryFiles(categoryName, limit = 30) {
  if (!categoryName) return []
  const cleanCat = categoryName.replace(/^Category:/i, '').trim()
  const url = `https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=${encodeURIComponent(`Category:${cleanCat}`)}&cmtype=file&cmlimit=${limit}&format=json`
  const data = await fetchJsonCached('commons-cat', url)
  return (data?.query?.categorymembers || []).map(m => m.title).filter(Boolean)
}

async function fetchWikipediaPageImages(title) {
  if (!title) return []
  const cleanTitle = title.replace(/^en:/i, '').trim()
  const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(cleanTitle)}&prop=pageimages|pageprops|images&piprop=name|original&imlimit=15&format=json`
  const data = await fetchJsonCached('wp-images', url)
  const pages = Object.values(data?.query?.pages || {})
  const files = []
  for (const p of pages) {
    if (p.pageprops?.page_image_free) files.push(`File:${p.pageprops.page_image_free}`)
    if (p.pageimage) files.push(`File:${p.pageimage}`)
    for (const img of p.images || []) {
      if (img.title) files.push(img.title)
    }
  }
  return [...new Set(files)]
}

async function fetchCommonsGeosearchFiles(lat, lng, radiusMeters = 1500, limit = 20) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gsprimary=all&gsnamespace=6&gscoord=${lat}|${lng}&gsradius=${radiusMeters}&gslimit=${limit}&format=json`
  const data = await fetchJsonCached('commons-geo', url)
  return (data?.query?.geosearch || []).map(item => ({
    title: item.title,
    dist: item.dist,
  }))
}

async function fetchCommonsSearchFiles(searchQuery, limit = 15) {
  if (!searchQuery) return []
  const url = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srnamespace=6&srsearch=${encodeURIComponent(searchQuery)}&srlimit=${limit}&format=json`
  const data = await fetchJsonCached('commons-search', url)
  return (data?.query?.search || []).map(item => item.title).filter(Boolean)
}

async function fetchCommonsFileMetadata(fileTitles = []) {
  const normalized = [...new Set(fileTitles.map(t => (t.startsWith('File:') ? t : `File:${t.replace(/^Image:/i, '')}`)))].slice(0, 50)
  const results = new Map()
  for (let i = 0; i < normalized.length; i += 20) {
    const batch = normalized.slice(i, i + 20)
    const url = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(batch.join('|'))}&prop=imageinfo|categories&cllimit=25&iiprop=url|size|extmetadata|mime&iiurlwidth=1600&format=json`
    const data = await fetchJsonCached('commons-fileinfo', url)
    for (const page of Object.values(data?.query?.pages || {})) {
      if (!page || page.missing !== undefined || !page.imageinfo?.length) continue
      const ii = page.imageinfo[0]
      const cats = (page.categories || []).map(c => c.title.replace(/^Category:/i, ''))
      results.set(page.title, {
        title: page.title,
        width: ii.width,
        height: ii.height,
        mime: ii.mime,
        url: ii.url,
        thumbUrl1600: ii.thumburl || ii.url,
        descriptionUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
        extmetadata: ii.extmetadata || {},
        categories: cats,
      })
    }
  }
  return results
}

const MAX_GALLERY_IMAGES = 4
const BANNED_IMAGE_PATTERN = /massage|\b(map|locator|location_map|diagram|floor_?plan|schematic|chart|graph|coat_of_arms|flag_of|logo|icon|emblem|seal|stamp|postage|coin|banknote|currency|signature|autograph|plaque|signboard|information_board|ticket|receipt|menu|poster|pagebanner|wikivoyage_banner|banner|collage|montage|portrait_of|selfie|headshot|specimen|herbarium|holotype|taxonomy|pdf|svg|ausaid|usaid|usmc|navy|corpsman|defense\.gov|military|soldier|blood_?pressure|hospital_?ship|pacific_?partnership|humanitarian|embassy|ambassador|election|register_?to_?vote|commune_?office|bus_?stop|railway_?station|train_?station|university)\b/i

function scoreCommonsCandidate(place, candidateEntry, fileMeta, usedFiles) {
  if (!fileMeta) return null
  const canonicalTitle = fileMeta.title.toLowerCase()
  if (usedFiles.has(canonicalTitle)) return null

  // 1. Format check
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff'])
  if (!allowedMimes.has(fileMeta.mime)) return null
  if (/\.(svg|gif|pdf|ogg|ogv|webm|xcf|djvu)$/i.test(fileMeta.title)) return null

  // 2. Orientation & resolution check
  const { width, height } = fileMeta
  if (!width || !height || width <= height) return null
  const aspect = width / height
  if (aspect < 1.15 || aspect > 3.1) return null
  if (width < 1000 || height < 600) return null

  // 3. License check
  const licenseInfo = normalizeLicense(fileMeta.extmetadata)
  if (!licenseInfo) return null

  // 4. Reject maps, flags, logos, diagrams, banners, plaques, portraits
  const descText = stripHtml(fileMeta.extmetadata.ImageDescription?.value || '')
  const objName = stripHtml(fileMeta.extmetadata.ObjectName?.value || '')
  const catText = fileMeta.categories.join(' ')
  const fullText = `${fileMeta.title.replace(/_/g, ' ')} ${objName} ${descText} ${catText}`.toLowerCase()
  if (BANNED_IMAGE_PATTERN.test(fullText)) return null

  // Special disambiguation between Bokor National Park landscape and Bokor Church
  if (place.id === 'bokor-national-park' && /\b(church|catholic|casino)\b/i.test(fileMeta.title)) {
    return null
  }

  // 5. Check relevance to place
  const keywords = (place.matchKeywords || [place.name])
    .map(k => k.toLowerCase().trim())
    .filter(Boolean)
  const provinceLower = place.province.toLowerCase()
  const specificKeywords = keywords.filter(
    kw => kw !== provinceLower && kw !== `${provinceLower} province` && kw !== 'cambodia'
  )

  const titleAndDesc = `${fileMeta.title.replace(/_/g, ' ')} ${objName} ${descText}`.toLowerCase()
  const hasSpecificKeyword = specificKeywords.some(kw => titleAndDesc.includes(kw))
  const hasTitleOrDescKeyword = hasSpecificKeyword || keywords.some(kw => titleAndDesc.includes(kw))
  const hasExactKeyword = hasTitleOrDescKeyword || keywords.some(kw => fullText.includes(kw))
  const hasCambodiaInTitleOrDesc =
    titleAndDesc.includes('cambodia') ||
    titleAndDesc.includes('camboya') ||
    titleAndDesc.includes('cambodge') ||
    titleAndDesc.includes('kambodscha') ||
    titleAndDesc.includes('khmer') ||
    titleAndDesc.includes('angkor') ||
    titleAndDesc.includes(provinceLower)
  const hasCambodiaOrProvince =
    hasCambodiaInTitleOrDesc ||
    fullText.includes('cambodia') ||
    fullText.includes('khmer') ||
    fullText.includes('angkor') ||
    fullText.includes(provinceLower)

  // Never accept an image whose title/description neither matches a place keyword nor mentions Cambodia/province
  if (candidateEntry.sourceType !== 'curated_commons' && !hasTitleOrDescKeyword && !hasCambodiaInTitleOrDesc) {
    return null
  }

  let confidence = 0
  let isPlaceSpecific = false
  if (candidateEntry.sourceType === 'curated_commons') {
    confidence = 0.96
    isPlaceSpecific = true
  } else if (candidateEntry.sourceType === 'wikidata_p18') {
    confidence = hasSpecificKeyword ? 0.96 : hasTitleOrDescKeyword ? 0.88 : 0.78
    isPlaceSpecific = true
  } else if (candidateEntry.sourceType === 'wikivoyage_image') {
    confidence = hasSpecificKeyword ? 0.92 : 0.84
    isPlaceSpecific = true
  } else if (candidateEntry.sourceType === 'commons_category' && candidateEntry.isDedicatedCategory) {
    confidence = hasSpecificKeyword ? 0.95 : hasTitleOrDescKeyword ? 0.90 : 0.82
    isPlaceSpecific = true
  } else if (candidateEntry.sourceType === 'wikipedia_article' && candidateEntry.isDedicatedArticle) {
    if (hasSpecificKeyword) {
      confidence = 0.92
      isPlaceSpecific = true
    } else if (hasExactKeyword && hasCambodiaInTitleOrDesc) {
      confidence = 0.82
      isPlaceSpecific = hasTitleOrDescKeyword
    } else {
      return null
    }
  } else if (candidateEntry.sourceType === 'commons_geosearch') {
    // Geosearch MUST match a place keyword in its title/description
    if (hasSpecificKeyword) {
      confidence = candidateEntry.dist <= 800 ? 0.90 : 0.85
      isPlaceSpecific = true
    } else if (hasTitleOrDescKeyword && candidateEntry.dist <= 600) {
      confidence = 0.80
      isPlaceSpecific = false
    } else {
      return null
    }
  } else {
    // Broad category or Commons search
    if (hasSpecificKeyword && hasCambodiaOrProvince) {
      confidence = 0.88
      isPlaceSpecific = true
    } else if (hasSpecificKeyword) {
      confidence = 0.80
      isPlaceSpecific = true
    } else if (hasTitleOrDescKeyword && hasCambodiaOrProvince) {
      confidence = 0.78
      isPlaceSpecific = false
    } else if (candidateEntry.sourceType === 'commons_category' && hasCambodiaInTitleOrDesc) {
      // Topic/province fallback category only -> low confidence, needs_review = true
      confidence = 0.65
      isPlaceSpecific = false
    } else {
      return null
    }
  }

  // Penalize if the image title explicitly names a different Cambodian province
  const otherProvinces = PROVINCE_DEFINITIONS
    .map(p => p.name.toLowerCase())
    .filter(n => n !== place.province.toLowerCase())
  const fileTitleLower = fileMeta.title.replace(/_/g, ' ').toLowerCase()
  if (otherProvinces.some(op => fileTitleLower.includes(op))) {
    confidence = Math.min(confidence, 0.68)
  }

  // Resolution bonus / penalty (target >= 1600x900)
  if (width >= 1600 && height >= 900) {
    confidence = Math.min(0.98, confidence + 0.02)
  } else if (width >= 1280 && height >= 800) {
    confidence -= 0.03
  } else {
    confidence -= 0.09
  }

  confidence = Math.round(confidence * 100) / 100
  if (confidence < 0.55) return null

  return {
    fileTitle: fileMeta.title,
    downloadUrl: width > 1920 ? fileMeta.thumbUrl1600 : fileMeta.url,
    fallbackUrl: fileMeta.url,
    sourceUrl: fileMeta.descriptionUrl,
    author: extractAuthor(fileMeta.extmetadata),
    license: licenseInfo.license,
    licenseUrl: licenseInfo.licenseUrl,
    width,
    height,
    confidence,
    isPlaceSpecific,
    sourceType: candidateEntry.sourceType,
    needsReview: confidence < 0.75,
  }
}

async function resolveGalleryForPlace(place, wdEntity, wvMatch, usedFiles, maxPhotos = MAX_GALLERY_IMAGES) {
  const rawCandidates = []
  const addCandidate = (title, sourceType, baseConfidence, extra = {}) => {
    if (!title) return
    const formatted = title.startsWith('File:') ? title : `File:${title.replace(/^Image:/i, '')}`
    if (!rawCandidates.some(c => c.title.toLowerCase() === formatted.toLowerCase())) {
      rawCandidates.push({ title: formatted, sourceType, baseConfidence, ...extra })
    }
  }

  // 0. Explicitly curated & verified Wikimedia Commons file overrides
  if (place.commonsFile) {
    addCandidate(place.commonsFile, 'curated_commons', 0.96, { isDedicatedCategory: true })
  }
  for (const extraFile of place.commonsFiles || []) {
    addCandidate(extraFile, 'curated_commons', 0.96, { isDedicatedCategory: true })
  }

  // 1. Wikidata P18
  if (wdEntity?.p18) {
    addCandidate(wdEntity.p18, 'wikidata_p18', 0.96)
  }
  if (wvMatch?.image) {
    addCandidate(wvMatch.image, 'wikivoyage_image', 0.90, { isDedicatedArticle: true })
  }

  // 2. Place's Wikimedia Commons category (P373 or place.commonsCategory)
  const genericCategories = new Set([
    'cuisine of cambodia',
    'markets in siem reap',
    'siem reap province',
    'countryside of cambodia',
    'kampot province',
    'kampot',
    'streets in phnom penh',
    'boats in phnom penh',
    'salt evaporation ponds in cambodia',
    'pepper plantations in kampot province',
    'silk in cambodia',
    'elephants in cambodia',
    'birds of cambodia',
    'ancient bridges in cambodia',
    'rubber plantations in cambodia',
    'banteay meanchey province',
    'kampong cham province',
    'kampong chhnang province',
    'kampong speu province',
    'kampong thom province',
    'kandal province',
    'kep province',
    'koh kong province',
    'kratié province',
    'kratie province',
    'mondulkiri province',
    'oddar meanchey province',
    'pailin province',
    'phnom penh',
    'preah sihanouk province',
    'preah vihear province',
    'prey veng province',
    'pursat province',
    'ratanakiri province',
    'stung treng province',
    'svay rieng province',
    'takeo province',
    'tboung khmum province',
  ])
  const catNames = [...new Set([wdEntity?.p373, place.commonsCategory].filter(Boolean))]
  for (const catName of catNames) {
    const isDedicated = !genericCategories.has(catName.toLowerCase().trim())
    const catFiles = await fetchCommonsCategoryFiles(catName, 30)
    for (const fileTitle of catFiles) {
      addCandidate(fileTitle, 'commons_category', isDedicated ? 0.90 : 0.65, { isDedicatedCategory: isDedicated })
    }
  }

  // 3. Wikipedia article images
  const wpTitle = wdEntity?.enwiki || place.wikipediaTitle
  if (wpTitle) {
    const lowerWp = wpTitle.toLowerCase()
    const isDedicatedArticle =
      !lowerWp.includes('province') &&
      !lowerWp.includes('district') &&
      !['kampot (city)', 'tonlé sap river', 'cambodian cuisine', 'kep', 'kratié', 'pailin', 'pursat', 'banlung', 'phnom penh', 'siem reap', 'battambang', 'sihanoukville'].includes(lowerWp)
    const wpFiles = await fetchWikipediaPageImages(wpTitle)
    for (const fileTitle of wpFiles) {
      addCandidate(fileTitle, 'wikipedia_article', isDedicatedArticle ? 0.88 : 0.72, { isDedicatedArticle })
    }
  }

  // 4. Commons Geosearch near coordinates
  const geoFiles = await fetchCommonsGeosearchFiles(place.lat, place.lng, 1500, 20)
  for (const gf of geoFiles) {
    addCandidate(gf.title, 'commons_geosearch', 0.82, { dist: gf.dist })
  }

  // 5. Commons targeted search for each matchKeyword
  const searchTerms = (place.matchKeywords || [place.name]).slice(0, 3)
  for (const term of searchTerms) {
    const sq = term.toLowerCase().includes('cambodia') || term.toLowerCase().includes(place.province.toLowerCase())
      ? term
      : `${term} Cambodia`
    const found = await fetchCommonsSearchFiles(sq, 12)
    for (const fileTitle of found) {
      addCandidate(fileTitle, 'commons_search', 0.80)
    }
  }

  if (!rawCandidates.length) return []

  const metaMap = await fetchCommonsFileMetadata(rawCandidates.map(c => c.title))
  const scored = []
  for (const cand of rawCandidates) {
    const fileMeta = metaMap.get(cand.title) || [...metaMap.values()].find(m => m.title.toLowerCase() === cand.title.toLowerCase())
    const evaluation = scoreCommonsCandidate(place, cand, fileMeta, usedFiles)
    if (evaluation) scored.push(evaluation)
  }

  if (!scored.length) return []

  scored.sort((a, b) => {
    if (a.isPlaceSpecific !== b.isPlaceSpecific) return a.isPlaceSpecific ? -1 : 1
    const aHiRes = a.width >= 1600 && a.height >= 900 ? 1 : 0
    const bHiRes = b.width >= 1600 && b.height >= 900 ? 1 : 0
    if (Math.abs(a.confidence - b.confidence) <= 0.06 && aHiRes !== bHiRes) {
      return bHiRes - aHiRes
    }
    if (b.confidence !== a.confidence) return b.confidence - a.confidence
    return b.width * b.height - a.width * a.height
  })

  const chosen = [scored[0]]
  const chosenTitles = new Set([scored[0].fileTitle.toLowerCase()])
  if (!scored[0].needsReview) {
    for (let i = 1; i < scored.length && chosen.length < maxPhotos; i += 1) {
      const candidate = scored[i]
      const key = candidate.fileTitle.toLowerCase()
      if (chosenTitles.has(key)) continue
      if (candidate.needsReview || candidate.confidence < 0.78 || !candidate.isPlaceSpecific) continue
      chosenTitles.add(key)
      chosen.push(candidate)
    }
  }

  return chosen
}

async function downloadAndOptimizeImage(placeId, imageCandidate) {
  const fullPath = path.join(IMAGE_OUT_DIR, `${placeId}.webp`)
  const thumbPath = path.join(IMAGE_OUT_DIR, `${placeId}-thumb.webp`)
  const metaCachePath = path.join(CACHE_DIR, `img-meta-${placeId}.json`)

  if (fs.existsSync(fullPath) && fs.existsSync(thumbPath) && fs.existsSync(metaCachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(metaCachePath, 'utf8'))
      if (cached.fileTitle === imageCandidate.fileTitle) {
        return {
          imageUrl: `/images/places/${placeId}.webp`,
          thumbUrl: `/images/places/${placeId}-thumb.webp`,
          bytesAdded: fs.statSync(fullPath).size + fs.statSync(thumbPath).size,
          width: cached.width,
          height: cached.height,
        }
      }
    } catch {
      // regenerate
    }
  }

  const urlsToTry = [imageCandidate.downloadUrl, imageCandidate.fallbackUrl].filter(Boolean)
  let buffer = null
  for (const url of urlsToTry) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await sleep(220)
        const response = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(30000),
        })
        if (response.status === 429 || response.status >= 500) {
          await sleep(attempt * 1500)
          continue
        }
        if (!response.ok) break
        const arrayBuf = await response.arrayBuffer()
        buffer = Buffer.from(arrayBuf)
        break
      } catch {
        await sleep(attempt * 1000)
      }
    }
    if (buffer && buffer.length > 1024) break
  }

  if (!buffer || buffer.length <= 1024) {
    throw new Error(`Failed to download image for ${placeId}`)
  }

  const fullInfo = await sharp(buffer)
    .rotate()
    .resize({ width: 1600, withoutEnlargement: true })
    .webp({ quality: 74, effort: 5 })
    .toFile(fullPath)

  await sharp(buffer)
    .rotate()
    .resize({ width: 400, withoutEnlargement: true })
    .webp({ quality: 70, effort: 5 })
    .toFile(thumbPath)

  const bytesAdded = fs.statSync(fullPath).size + fs.statSync(thumbPath).size
  fs.writeFileSync(
    metaCachePath,
    JSON.stringify({
      fileTitle: imageCandidate.fileTitle,
      width: fullInfo.width,
      height: fullInfo.height,
    })
  )

  return {
    imageUrl: `/images/places/${placeId}.webp`,
    thumbUrl: `/images/places/${placeId}-thumb.webp`,
    bytesAdded,
    width: fullInfo.width,
    height: fullInfo.height,
  }
}

async function downloadAndOptimizeGalleryPhoto(placeId, slotNumber, imageCandidate) {
  const filename = `${placeId}-${slotNumber}.webp`
  const fullPath = path.join(IMAGE_OUT_DIR, filename)
  const metaCachePath = path.join(CACHE_DIR, `img-meta-${placeId}-${slotNumber}.json`)

  if (fs.existsSync(fullPath) && fs.existsSync(metaCachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(metaCachePath, 'utf8'))
      if (cached.fileTitle === imageCandidate.fileTitle) {
        return {
          imageUrl: `/images/places/${filename}`,
          thumbUrl: `/images/places/${filename}`,
          bytesAdded: fs.statSync(fullPath).size,
          width: cached.width,
          height: cached.height,
        }
      }
    } catch {
      // regenerate
    }
  }

  const urlsToTry = [imageCandidate.downloadUrl, imageCandidate.fallbackUrl].filter(Boolean)
  let buffer = null
  for (const url of urlsToTry) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await sleep(180)
        const response = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(25000),
        })
        if (response.status === 429 || response.status >= 500) {
          await sleep(attempt * 1400)
          continue
        }
        if (!response.ok) break
        const arrayBuf = await response.arrayBuffer()
        buffer = Buffer.from(arrayBuf)
        break
      } catch {
        await sleep(attempt * 800)
      }
    }
    if (buffer && buffer.length > 1024) break
  }

  if (!buffer || buffer.length <= 1024) {
    throw new Error(`Failed to download gallery image #${slotNumber} for ${placeId}`)
  }

  const info = await sharp(buffer)
    .rotate()
    .resize({ width: 1280, withoutEnlargement: true })
    .webp({ quality: 72, effort: 4 })
    .toFile(fullPath)

  const bytesAdded = fs.statSync(fullPath).size
  fs.writeFileSync(
    metaCachePath,
    JSON.stringify({
      fileTitle: imageCandidate.fileTitle,
      width: info.width,
      height: info.height,
    })
  )

  return {
    imageUrl: `/images/places/${filename}`,
    thumbUrl: `/images/places/${filename}`,
    bytesAdded,
    width: info.width,
    height: info.height,
  }
}

function writeReviewReportCsv(records) {
  const header = [
    'id',
    'name',
    'province',
    'category',
    'wikidata_qid',
    'osm_id',
    'match_confidence',
    'needs_review',
    'review_reason',
    'image_license',
    'image_author',
    'image_source_url',
  ]
  const escapeCsv = val => {
    const str = val === null || val === undefined ? '' : String(val)
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`
    return str
  }
  const lines = [header.join(',')]
  for (const r of records.filter(item => item.needsReview)) {
    lines.push(
      [
        r.id,
        r.name,
        r.province,
        r.category,
        r.wikidataQid || '',
        r.osmId || '',
        r.matchConfidence,
        r.needsReview ? 'true' : 'false',
        r.reviewReason || '',
        r.imageLicense || '',
        r.imageAuthor || '',
        r.imageSourceUrl || '',
      ]
        .map(escapeCsv)
        .join(',')
    )
  }
  fs.writeFileSync(REPORT_CSV_PATH, `${lines.join('\n')}\n`, 'utf8')
}

function syncStaticCatalogFiles() {
  const allRows = db.prepare('SELECT * FROM places ORDER BY province ASC, name ASC').all()
  const summary = allRows.map(row => ({
    id: row.id,
    name: row.name,
    province: row.province,
    city: row.city || row.province,
    category: row.category,
    lat: row.lat,
    lng: row.lng,
  }))
  fs.writeFileSync(CATALOG_SUMMARY_PATH, `${JSON.stringify(summary, null, 2)}\n`, 'utf8')

  const serialized = allRows.map(serializePlaceRow)
  fs.writeFileSync(SEEDED_PLACES_PATH, `${JSON.stringify(serialized, null, 2)}\n`, 'utf8')

  const reviewRows = allRows
    .filter(r => r.needs_review === 1)
    .map(r => ({
      id: r.id,
      name: r.name,
      province: r.province,
      category: r.category,
      wikidataQid: r.wikidata_qid,
      osmId: r.osm_id,
      matchConfidence: r.match_confidence,
      needsReview: true,
      reviewReason: r.review_reason,
      imageLicense: r.image_license,
      imageAuthor: r.image_author,
      imageSourceUrl: r.image_source_url,
    }))
  writeReviewReportCsv(reviewRows)
  console.log(
    `[seed:places] Synced ${allRows.length} places to catalogSummary.json & seededPlaces.json, and ${reviewRows.length} review row(s) to data/review-report.csv`
  )
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.syncOnly) {
    syncStaticCatalogFiles()
    return
  }
  const selectedProvinces = opts.provinces
    ? PROVINCE_DEFINITIONS.filter(
        p => opts.provinces.includes(p.slug) || opts.provinces.includes(p.name.toLowerCase())
      )
    : PROVINCE_DEFINITIONS

  if (!selectedProvinces.length) {
    console.error('No matching provinces found for --province filter.')
    process.exit(1)
  }

  console.log(
    `[seed:places] Starting (${opts.dryRun ? 'DRY RUN' : 'LIVE'}) for ${selectedProvinces.length} province(s): ${selectedProvinces.map(p => p.name).join(', ')}`
  )

  const usedCommonsFiles = new Set()
  const allProcessed = []
  let totalBytesOnDisk = 0

  for (const provDef of selectedProvinces) {
    console.log(`\n=== Processing ${provDef.name} (${provDef.slug}) ===`)
    const candidates = ALL_CANDIDATES.filter(c => c.province === provDef.name).map(c => ({ ...c }))

    // 1. Resolve Wikidata QIDs from English Wikipedia titles first
    const wpTitlesToLookup = candidates.map(c => c.wikipediaTitle).filter(Boolean)
    const wpQidMap = await resolveWikipediaToQids(wpTitlesToLookup)
    for (const cand of candidates) {
      if (!cand.wikidataQid && cand.wikipediaTitle) {
        const resolved = wpQidMap.get(cand.wikipediaTitle.toLowerCase())
        if (resolved) cand.wikidataQid = resolved
      }
    }

    // 2. Fetch open-data signals: Wikivoyage & Overpass
    const wvListings = await fetchWikivoyageListings(provDef.wikivoyagePages)
    const overpassItems = await fetchOverpassSignals(provDef)

    for (const cand of candidates) {
      const wvHit = wvListings.find(
        w =>
          (cand.wikidataQid && w.wikidata === cand.wikidataQid) ||
          namesSimilar(cand.name, w.name) ||
          (cand.matchKeywords || []).some(kw => namesSimilar(kw, w.name))
      )
      if (wvHit) {
        cand._wvMatch = wvHit
        if (!cand.wikidataQid && wvHit.wikidata) cand.wikidataQid = wvHit.wikidata
      }

      const osmHit = overpassItems.find(
        o =>
          (cand.wikidataQid && o.wikidata === cand.wikidataQid) ||
          (haversineMeters(cand.lat, cand.lng, o.lat, o.lng) <= 1500 &&
            (namesSimilar(cand.name, o.name) ||
              (cand.matchKeywords || []).some(kw => namesSimilar(kw, o.name))))
      )
      if (osmHit) {
        cand._osmMatch = osmHit
        if (!cand.wikidataQid && osmHit.wikidata) cand.wikidataQid = osmHit.wikidata
      }
    }

    const qids = candidates.map(c => c.wikidataQid).filter(Boolean)
    const wdMap = await fetchWikidataEntities(qids)

    // Clear any candidate QID that did not pass the Cambodia check in fetchWikidataEntities
    for (const cand of candidates) {
      if (cand.wikidataQid && !wdMap.has(cand.wikidataQid)) {
        cand.wikidataQid = null
      }
    }

    const seenInProvince = []
    for (const cand of candidates) {
      if (!VALID_CATEGORIES.has(cand.category)) {
        throw new Error(`Invalid category ${cand.category} on ${cand.id}`)
      }
      const locCheck = locate(cand.lat, cand.lng)
      if (locCheck.error) {
        throw new Error(`Coordinate sanity check failed for ${cand.id} (${cand.lat}, ${cand.lng}): ${locCheck.error}`)
      }
      const distFromProvinceCenterKm =
        haversineMeters(cand.lat, cand.lng, provDef.lat, provDef.lng) / 1000
      if (distFromProvinceCenterKm > 115) {
        throw new Error(
          `Place ${cand.id} is too far (${Math.round(distFromProvinceCenterKm)} km) from ${provDef.name}`
        )
      }
      const dup = seenInProvince.find(
        other =>
          other.id === cand.id ||
          (haversineMeters(cand.lat, cand.lng, other.lat, other.lng) < 200 &&
            namesSimilar(cand.name, other.name))
      )
      if (dup) {
        console.warn(`[warn] Skipping duplicate candidate ${cand.id} (matches ${dup.id})`)
        continue
      }
      seenInProvince.push(cand)

      const wdEntity = cand.wikidataQid ? wdMap.get(cand.wikidataQid) : null
      const wvMatch = cand._wvMatch || null
      const osmMatch = cand._osmMatch || null

      const wikipediaTitle = wdEntity?.enwiki || cand.wikipediaTitle || null
      const wikipediaUrl = wikipediaTitle
        ? `https://en.wikipedia.org/wiki/${encodeURIComponent(wikipediaTitle.replace(/ /g, '_'))}`
        : null
      const wikivoyageUrl =
        wvMatch?.url ||
        (wdEntity?.enwikivoyage
          ? `https://en.wikivoyage.org/wiki/${encodeURIComponent(wdEntity.enwikivoyage.replace(/ /g, '_'))}`
          : `https://en.wikivoyage.org/wiki/${encodeURIComponent(provDef.wikivoyagePages[0])}`)
      const osmId = osmMatch?.osmId || cand.osmId || null
      const externalId = cand.wikidataQid
        ? `wikidata:${cand.wikidataQid}:${cand.id}`
        : osmId
          ? `osm:${osmId}:${cand.id}`
          : `catalog:${cand.id}`

      const sourceUrls = [
        cand.wikidataQid ? `https://www.wikidata.org/wiki/${cand.wikidataQid}` : null,
        wikipediaUrl,
        wikivoyageUrl,
        osmId ? `https://www.openstreetmap.org/${osmId}` : null,
      ].filter(Boolean)

      const galleryCandidates = await resolveGalleryForPlace(cand, wdEntity, wvMatch, usedCommonsFiles)
      const bestImage = galleryCandidates[0] || null
      let imageUrl = null
      let thumbUrl = null
      let imageWidth = null
      let imageHeight = null
      let matchConfidence = 0
      let needsReview = 1
      let reviewReason = 'missing_image'
      let imageAuthor = null
      let imageLicense = null
      let imageLicenseUrl = null
      let imageSourceUrl = null
      let commonsFileTitle = null
      const gallery = []

      if (bestImage) {
        usedCommonsFiles.add(bestImage.fileTitle.toLowerCase())
        commonsFileTitle = bestImage.fileTitle
        matchConfidence = bestImage.confidence
        imageAuthor = bestImage.author
        imageLicense = bestImage.license
        imageLicenseUrl = bestImage.licenseUrl
        imageSourceUrl = bestImage.sourceUrl
        imageWidth = bestImage.width
        imageHeight = bestImage.height
        needsReview = bestImage.needsReview ? 1 : 0
        reviewReason = bestImage.needsReview ? 'low_image_confidence' : null

        if (!opts.dryRun) {
          try {
            const downloaded = await downloadAndOptimizeImage(cand.id, bestImage)
            imageUrl = downloaded.imageUrl
            thumbUrl = downloaded.thumbUrl
            totalBytesOnDisk += downloaded.bytesAdded
            if (!needsReview) {
              gallery.push({
                imageUrl,
                thumbUrl,
                credit: {
                  author: bestImage.author,
                  license: bestImage.license,
                  licenseUrl: bestImage.licenseUrl,
                  sourceUrl: bestImage.sourceUrl,
                },
              })
            }
          } catch (err) {
            console.warn(`[warn] Image download failed for ${cand.id}: ${err.message}`)
            imageUrl = null
            thumbUrl = null
            needsReview = 1
            reviewReason = 'download_failed'
          }
        } else {
          imageUrl = `/images/places/${cand.id}.webp`
          thumbUrl = `/images/places/${cand.id}-thumb.webp`
          if (!needsReview) {
            gallery.push({
              imageUrl,
              thumbUrl,
              credit: {
                author: bestImage.author,
                license: bestImage.license,
                licenseUrl: bestImage.licenseUrl,
                sourceUrl: bestImage.sourceUrl,
              },
            })
          }
        }

        // Download up to MAX_GALLERY_IMAGES - 1 additional strictly relevant photos for this place
        if (!needsReview && imageUrl && galleryCandidates.length > 1) {
          const extras = galleryCandidates.slice(1)
          for (const extra of extras) usedCommonsFiles.add(extra.fileTitle.toLowerCase())
          if (!opts.dryRun) {
            const results = await Promise.all(
              extras.map(async (extra, offset) => {
                const slotNumber = offset + 2
                try {
                  const dl = await downloadAndOptimizeGalleryPhoto(cand.id, slotNumber, extra)
                  return {
                    bytesAdded: dl.bytesAdded,
                    entry: {
                      imageUrl: dl.imageUrl,
                      thumbUrl: dl.thumbUrl,
                      credit: {
                        author: extra.author,
                        license: extra.license,
                        licenseUrl: extra.licenseUrl,
                        sourceUrl: extra.sourceUrl,
                      },
                    },
                  }
                } catch (err) {
                  console.warn(`[warn] Extra gallery photo #${slotNumber} failed for ${cand.id}: ${err.message}`)
                  return null
                }
              })
            )
            for (const res of results) {
              if (!res) continue
              totalBytesOnDisk += res.bytesAdded
              gallery.push(res.entry)
            }
          } else {
            extras.forEach((extra, offset) => {
              const slotNumber = offset + 2
              gallery.push({
                imageUrl: `/images/places/${cand.id}-${slotNumber}.webp`,
                thumbUrl: `/images/places/${cand.id}-${slotNumber}.webp`,
                credit: {
                  author: extra.author,
                  license: extra.license,
                  licenseUrl: extra.licenseUrl,
                  sourceUrl: extra.sourceUrl,
                },
              })
            })
          }
        }
      }

      if (!cand.wikidataQid && !osmId && !needsReview && matchConfidence < 0.80) {
        needsReview = 1
        reviewReason = 'thin_source_metadata'
      }

      const vibeTags = (cand.vibeTags || cand.tags || []).filter(t => VALID_VIBE_TAGS.has(t))
      const record = {
        id: cand.id,
        externalId,
        name: cand.name,
        province: cand.province,
        city: cand.city || cand.province,
        category: cand.category,
        lat: cand.lat,
        lng: cand.lng,
        cost: cand.cost ?? 0,
        time: cand.time ?? 2,
        description: cand.description,
        tip: cand.tip || '',
        tag: cand.tag || null,
        tags: cand.tags || [],
        vibeTags,
        dietaryTags: cand.dietaryTags || [],
        safetyNote: cand.safetyNote || null,
        icon: cand.icon || '✦',
        communityPick: cand.communityPick ? 1 : 0,
        wikidataQid: cand.wikidataQid || null,
        wikipediaUrl,
        wikivoyageUrl,
        osmId,
        sourceUrls,
        imageUrl,
        thumbUrl,
        imageSourceUrl,
        imageAuthor,
        imageLicense,
        imageLicenseUrl,
        imageWidth,
        imageHeight,
        gallery: needsReview ? [] : gallery,
        matchConfidence,
        needsReview: Boolean(needsReview),
        reviewReason,
        commonsFileTitle,
        sourceType: bestImage?.sourceType || 'none',
      }

      allProcessed.push(record)
      console.log(
        `  - ${record.id.padEnd(28)} | ${record.category.padEnd(10)} | QID=${(record.wikidataQid || '-').padEnd(9)} | conf=${record.matchConfidence.toFixed(2)} | imgs=${record.gallery.length} | review=${record.needsReview ? 'YES' : 'no '} | ${commonsFileTitle || 'NO IMAGE'} (${record.imageWidth || 0}x${record.imageHeight || 0}, ${record.imageLicense || '-'})`
      )
    }
  }

  if (!opts.dryRun) {
    const upsertStmt = db.prepare(`
      INSERT INTO places (
        id, external_id, name, province, city, category, lat, lng,
        cost, time, description, tip, tag, tags, vibe_tags, dietary_tags,
        safety_note, icon, community_pick,
        wikidata_qid, wikipedia_url, wikivoyage_url, osm_id, source_urls,
        image_url, thumb_url, image_source_url, image_author, image_license, image_license_url,
        image_width, image_height, gallery, match_confidence, needs_review, review_reason,
        is_user_submitted, updated_at
      ) VALUES (
        @id, @externalId, @name, @province, @city, @category, @lat, @lng,
        @cost, @time, @description, @tip, @tag, @tags, @vibeTags, @dietaryTags,
        @safetyNote, @icon, @communityPick,
        @wikidataQid, @wikipediaUrl, @wikivoyageUrl, @osmId, @sourceUrls,
        @imageUrl, @thumbUrl, @imageSourceUrl, @imageAuthor, @imageLicense, @imageLicenseUrl,
        @imageWidth, @imageHeight, @gallery, @matchConfidence, @needsReviewInt, @reviewReason,
        0, CURRENT_TIMESTAMP
      )
      ON CONFLICT(id) DO UPDATE SET
        external_id = excluded.external_id,
        name = excluded.name,
        province = excluded.province,
        city = excluded.city,
        category = excluded.category,
        lat = excluded.lat,
        lng = excluded.lng,
        cost = excluded.cost,
        time = excluded.time,
        description = excluded.description,
        tip = excluded.tip,
        tag = excluded.tag,
        tags = excluded.tags,
        vibe_tags = excluded.vibe_tags,
        dietary_tags = excluded.dietary_tags,
        safety_note = excluded.safety_note,
        icon = excluded.icon,
        community_pick = excluded.community_pick,
        wikidata_qid = excluded.wikidata_qid,
        wikipedia_url = excluded.wikipedia_url,
        wikivoyage_url = excluded.wikivoyage_url,
        osm_id = excluded.osm_id,
        source_urls = excluded.source_urls,
        image_url = excluded.image_url,
        thumb_url = excluded.thumb_url,
        image_source_url = excluded.image_source_url,
        image_author = excluded.image_author,
        image_license = excluded.image_license,
        image_license_url = excluded.image_license_url,
        image_width = excluded.image_width,
        image_height = excluded.image_height,
        gallery = excluded.gallery,
        match_confidence = excluded.match_confidence,
        needs_review = excluded.needs_review,
        review_reason = excluded.review_reason,
        updated_at = CURRENT_TIMESTAMP
      WHERE places.is_user_submitted = 0
    `)

    const tx = db.transaction(items => {
      for (const item of items) {
        upsertStmt.run({
          ...item,
          tags: JSON.stringify(item.tags),
          vibeTags: JSON.stringify(item.vibeTags),
          dietaryTags: JSON.stringify(item.dietaryTags),
          sourceUrls: JSON.stringify(item.sourceUrls),
          gallery: JSON.stringify(item.gallery || []),
          needsReviewInt: item.needsReview ? 1 : 0,
        })
      }
    })
    tx(allProcessed)
    console.log(`\n[seed:places] Upserted ${allProcessed.length} place(s) into SQLite.`)
    syncStaticCatalogFiles()
  } else if (opts.writeReport) {
    writeReviewReportCsv(allProcessed)
    console.log(`[seed:places] Wrote review report to ${REPORT_CSV_PATH}`)
  }

  const verifiedCount = allProcessed.filter(p => !p.needsReview && p.imageUrl).length
  const reviewCount = allProcessed.filter(p => p.needsReview).length
  const mb = (totalBytesOnDisk / (1024 * 1024)).toFixed(2)
  console.log(
    `[seed:places] Done! Total=${allProcessed.length}, Verified=${verifiedCount}, NeedsReview=${reviewCount}, WebP disk size=${mb} MB`
  )
}

if (require.main === module) {
  main().catch(err => {
    console.error(err)
    process.exit(1)
  })
}

module.exports = { main, parseArgs }
