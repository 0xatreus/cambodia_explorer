# Cambodia Explorer Progress

Updated: 2026-11-27  
Active branch: `feat/stage1-places-slideshow` (branched from `main` at `175fefb`)

## Product Direction

Cambodia Explorer is a Cambodia trip planner with a map-first discovery experience, verified place photography slideshow, tailored itinerary generation, saved/shareable trip pages, community suggestions, admin moderation, transport planning, and preparation checklists.

The main product loop is:

1. Explore all 25 provinces via the clustered Cambodia map, list view, or verified places slideshow.
2. Filter by province, category, vibes, dietary tags, community picks, or text search.
3. Open a place slide-over to inspect details, attribution, and tips, and add it to the trip — or run the 5-step **Plan My Trip** wizard.
4. Review the generated itinerary: reorder cities, choose intercity transport legs, adjust currency (`USD`, `KHR`, `EUR`, `GBP`) and party size, and check off preparation items.
5. Save the trip to an account (or local guest storage), revisit it at `/trip/:id`, export/print it, or enable a read-only `/shared/:token` link.

## Completed Milestones

### Stage 1: Seeded Places Catalog & Verified Slideshow (Nov 18–27, 2026)

- Expanded the catalog to **197 places across all 25 provinces** (`scripts/province-catalog.cjs`, `scripts/province-catalog-rest.cjs`, `src/data/seededPlaces.json`, `src/data/catalogSummary.json`).
- Built the open-data seeding pipeline (`scripts/seed-places.cjs`) integrating Wikidata, Wikipedia, Wikivoyage, Overpass/OSM, and Wikimedia Commons with local WebP generation (`1600px` full + `400px` thumb), license/resolution filtering, and `data/review-report.csv` output.
- Added curated `commonsFile` override support and expanded `BANNED_IMAGE_PATTERN` in `scripts/seed-places.cjs`; added 9 verified CC/PD Wikimedia Commons overrides (7 resolving flagged places in `review-report.csv` and 2 replacing mismatched Kampong Chhnang images) and fixed the `Teuk Chhrav (Haong)` name typo.
- Added the SQLite `places` table with auto-hydration from `src/data/seededPlaces.json` (`server/db.cjs`) and REST endpoints `GET /api/places` and `GET /api/places/slideshow` (`server/places.cjs`, `server/places.test.js`).
- Added `PlacesSlideshow` (`src/components/PlacesSlideshow.jsx`, `PlacesSlideshow.test.jsx`) with province/category filtering, all-provinces toggle, 5s auto-advance, `prefers-reduced-motion` and low-data support, keyboard/swipe controls, next-image preloading, and Wikimedia attribution credits.
- Repaired local `.git` packfiles/refs/index from `origin/main` (`175fefb`), restored all 9 missing `src/` files, and restored 318 WebP images from `dist/images/places/` to `public/images/places/`.

### Tailored Trip Wizard, Dedicated Trip Pages & Sharing (Nov 1, 2026)

- Added the 5-step **Plan My Trip** wizard (`src/components/PlanMyTripModal.jsx`) and itinerary generator (`src/lib/tripGenerator.js`, `src/lib/tripGenerator.test.js`) with geographic city ordering, per-place rationale, and automatic rest days (every 5th day and after >5h transfers).
- Added step progress indicator (`src/components/FlowStepper.jsx`).
- Added dedicated `/trip/:id` and read-only `/shared/:token` pages (`src/components/TripPage.jsx`) with rename, delete, share-link toggle, plain-text copy/download, and print (`src/lib/tripPlanFormat.js`).
- Persisted `selected_transport`, `checked_prep_ids`, `checked_place_ids`, `currency`, `party_size`, `place_reasons`, `share_token`, and `share_enabled` in SQLite (`server/db.cjs`, `server/index.cjs`, `server/trips.test.js`).
- Added shared budget calculation helpers (`src/lib/tripBudget.js`, `src/lib/tripBudget.test.js`).

### Community Suggestions, Notifications & Admin Dashboard (Oct 19–29, 2026)

- Added Mekong Morning design system & UI redesign (`src/styles.css`, header, map, right panel).
- Added destination search, vibe/dietary filters, and community-only toggle (`src/components/DestinationFilters.jsx`, `src/data/filterOptions.json`).
- Added community place suggestions with photo uploads, duplicate proximity checks (`src/lib/geo.js`, `server/geo.cjs`), likes (`server/suggestions.cjs`, `server/suggestions.test.js`), and user notifications (`server/notifications.cjs`).
- Added role-based `/admin` portal (`src/components/AdminDashboard.jsx`, `server/admin.cjs`, `server/admin.test.js`) with suggestion moderation, user management, trip inspection, `admin_audit_log`, and `npm run make-admin` CLI (`server/grant-admin.cjs`).
- Added `helmet` CSP headers, `express-rate-limit` on auth routes, and timing-safe login checks in `server/index.cjs`.

### Core Map, Accounts, Transport & Checklists (Sep 2026)

- React Leaflet clustered map with custom SVG category pins, Cambodia bounds, muted warm OSM basemap, and persistent legend (`src/components/MapView.jsx`).
- Express + SQLite (`better-sqlite3`) auth with bcrypt hashing and SHA-256 hashed HTTP-only cookie sessions (`server/index.cjs`, `server/db.cjs`, `src/components/AccountPanel.jsx`).
- Intercity & local transport data (`src/data/transport.js`), general & regional prep checklists (`src/data/checklists.js`), slide-over detail drawer (`src/components/SlideOver.jsx`), sticky itinerary bar (`src/components/ItineraryBar.jsx`), and route preview map (`src/components/GeneratePlanModal.jsx`).

## Pending Local Actions (Requires Node.js)

Node.js is not currently installed on this machine, so the following verification & asset steps should be run once Node.js is available:

1. **Regenerate remaining place images & apply new Commons overrides:**
   ```bash
   npm run seed:places
   ```
   This will regenerate the 47 places still missing a full or thumb `.webp` in `public/images/places/` (318 of 358 restored from `dist/`), download the 9 newly curated Wikimedia Commons images, drop the `review-report.csv` count from 18 down to 11, and resync `data/cambodia-explorer.sqlite`, `src/data/seededPlaces.json`, `src/data/catalogSummary.json`, and `data/review-report.csv`.
2. **Run tests & production build:**
   ```bash
   npx vitest run
   npm run build
   ```
3. **Commit `feat/stage1-places-slideshow`** after tests and build pass.

## Current Limitations & Remaining Work

- **11 places remain `needs_review`** (no authentic, high-res CC-licensed Wikimedia Commons landscape photo available yet): `kăng-va-reservoir`, `prasat-kuhak-nokor`, `phnom-chhngok-cave`, `wat-roka-kandal`, `prasat-ta-krabey`, `bassac-lane`, `koh-dach`, `prasat-neang-khmao-takeo`, `banteay-prey-nokor`, `tboung-khmum-mekong`, and `haong-waterfall-tboung-khmum` (plus `veal-kriel-wetlands-svay-rieng` after rejecting the mismatched file).
- Transport prices and travel times are curated approximations rather than live operator schedules, and the route preview line connects city coordinates rather than turn-by-turn roads.
- Outbound Google Maps / directions links and haversine stop-to-stop distances inside day plans are not yet implemented.
- Production hardening still needed before public deployment: email verification, password reset, HTTPS/CORS deployment config, automated backups, and managed database migration.
