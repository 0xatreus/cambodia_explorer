# 🇰🇭 Cambodia Explorer

**Your first stop before you land — plan your Cambodia trip in minutes, not tabs.**

Cambodia Explorer is a map-first trip planner built for someone who's never been to Phnom Penh, doesn't know Siem Reap from Sihanoukville yet, and just wants a rough plan that doesn't cost them an afternoon of browser tabs. Browse all 25 provinces on the map or slideshow, add places that look good, let the trip wizard assemble a day-by-day route, watch your budget build itself, and share or save the itinerary when you're ready.

Under the hood it's a Vite + React frontend with an Express + SQLite backend — clustered map discovery, verified place photography slideshow, tailored itinerary generator, community place suggestions, shareable trip pages, and an admin moderation portal, all wired together.

## What's in the box

- **All 25 provinces catalog (197 places)** — seeded into SQLite from curated open-data sources (Wikidata, Wikipedia, Wikivoyage, OpenStreetMap, and Wikimedia Commons) with local WebP images and attribution credits
- **Places slideshow** — province- and category-filtered photo carousel with keyboard/swipe navigation, reduced-motion and low-data support, and Wikimedia attribution links
- **Map / List toggle** — browse clustered pins on OpenStreetMap (via Leaflet + react-leaflet), filter by province, category, vibes, dietary tags, community picks, or text search
- **Accessible pins & slide-over detail panel** — semantic buttons with aria-labels, focus trapping, and Escape-to-close
- **Plan My Trip wizard** — answer 5 quick questions (days, starting city, budget tier, interests, pace/companions) to generate a geographically ordered route with rest-day scheduling and per-place rationale
- **Sticky itinerary bar & Generate Plan modal** — reorder cities, pick intercity transport legs, switch currencies (`USD`, `KHR`, `EUR`, `GBP`) and party size, check off prep checklists, and inspect live totals (`aria-live="polite"`)
- **Saved & shareable trip pages (`/trip/:id`, `/shared/:token`)** — persist stops, transport choices, checklists, currency, and party size to your account (or local guest storage), export as text or print, and toggle read-only share links
- **Community suggestions & notifications** — signed-in travelers can suggest places with photos, like approved community picks, and receive review notifications
- **Admin dashboard (`/admin`)** — review and edit community suggestions, manage users, inspect saved trips, and view the audit log

## Getting up and running

1. Install dependencies (requires Node.js):
   ```bash
   npm install
   ```
2. Fire up the API and frontend together:
   ```bash
   npm run dev:full
   ```
3. Open it up: `http://127.0.0.1:5173`

The API runs quietly in the background on `http://127.0.0.1:8787`. Your data lives in a local SQLite file at `data/cambodia-explorer.sqlite` (git-ignored) and auto-hydrates the `places` table from `src/data/seededPlaces.json` on first boot if empty.

### Other handy commands

| Command | What it does |
|---|---|
| `npm run server` | Starts just the Express API (`127.0.0.1:8787`) |
| `npm run dev` | Starts just the Vite frontend (`127.0.0.1:5173`) |
| `npm run build` | Builds the production frontend bundle into `dist/` |
| `npm run preview` | Previews the production Vite bundle locally |
| `npm run seed:places` | Fetches/verifies Wikimedia Commons images, generates WebP assets, and syncs SQLite, `seededPlaces.json`, `catalogSummary.json`, and `data/review-report.csv` |
| `npx vitest run` | Runs the frontend and backend test suite |
| `npm run make-admin -- <email>` | Grants the `admin` role to a registered user |
| `npm run make-admin -- <email> --revoke` | Demotes an admin back to `user` |

## Database location & creating the first admin

All user accounts, sessions, saved trips, seeded places, community suggestions, likes, notifications, and audit logs are stored in a local SQLite file at:

```text
data/cambodia-explorer.sqlite
```

Uploaded suggestion photos are stored alongside it in `data/uploads/`, and seeded place WebP images live in `public/images/places/`. You can override the database path with `CE_DB_PATH` and the place image directory with `CE_PLACES_IMAGE_DIR`.

There are **no default admin credentials**, and there is no way to self-promote from the client. To create the first admin:

1. **Via the CLI script** (after registering an account in the app):
   ```bash
   npm run make-admin -- you@example.com
   ```
2. **Or via the `CE_ADMIN_EMAILS` environment variable** (comma-separated list of emails promoted automatically on server startup, registration, or sign-in):
   ```bash
   CE_ADMIN_EMAILS="you@example.com,teammate@example.com" npm run dev:full
   ```

Once promoted, an **Admin** link appears in the top header and inside the account drawer, routing to `/admin`.

## A note on accounts & security

- Passwords are hashed with bcrypt (cost 12) with timing-safe dummy comparison on failed logins and never returned by the API.
- Sessions use random opaque tokens, stored as SHA-256 hashes, delivered via `HttpOnly; SameSite=Lax` cookies (`Secure` in production).
- Express uses `helmet` CSP headers and `express-rate-limit` on auth endpoints (10 requests / 15 min).
- Saved trips store place IDs, route/transport selections, checklist progress, currency, party size, and optional read-only share tokens.
- **Before deploying to production:** set `NODE_ENV=production`, serve behind HTTPS, add email verification, password reset, and automated database backups (or migrate to a managed DB).

## Accessibility, baked in not bolted on

- Map pins are semantic buttons inside Leaflet's DivIcon HTML, each with a clear aria-label
- The slide-over panel traps keyboard focus and hands it back when closed
- The places slideshow respects `prefers-reduced-motion`, pauses on hover/focus, and supports arrow keys and touch swipes
- Itinerary updates are announced via `aria-live="polite"` so screen reader users hear total changes, not just see them

## Housekeeping notes

- Leaflet's CSS ships bundled through the React map component — nothing extra to wire up
- The local API assumes same-origin dev through the Vite `/api` proxy — revisit CORS/origin config before splitting frontend and backend hosts
- See [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md) for current milestone status, known gaps, and next work

---

Go build on it. 🛺
