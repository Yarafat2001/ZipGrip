# ZipGrip Delivery

A full-stack, multi-tenant storefront for **ZipGrip Delivery** - curated pantry, skincare, style,
home, family and gifting finds dispatched same-day from a city hub across **special delivery zones**
(Dhaka Central Hub with 6 active zones at launch; Chattogram hub modeled for future rollout). The visual language
is Direction 1, **"Dhaka Morning Parcel"**: warm paper surfaces, deep navy accents, a marigold
highlight, editorial serif headlines and calm hairline details.

- **Frontend:** React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS 4, React Router, TanStack Query,
  `openapi-fetch` against the real API, self-hosted fonts, self-hosted WebP media.
- **Backend:** a single Express 5 server (`server.ts`) that hosts the API and the SPA on the same
  origin/port - Vite middleware in development, static `dist/` in production. It ships with
  **permanent PostgreSQL persistence** (`db/schema.sql` + `db/postgres.ts`, supporting external
  PostgreSQL 16/17 via `DATABASE_URL` + `pg.Pool` and zero-config on-disk embedded PostgreSQL via
  `PGDATA_DIR=./data/pgdata`), Dhaka Central Hub special-zone operational routing (`ENABLE_MULTI_HUB=false`
  by default for Dhaka-only launch), `Idempotency-Key` replay protection for orders and reviews,
  revisioned singleflight `ETag`/`304` caching for public hub/catalog JSON with `Server-Timing`,
  secondary lookup indexes, JWT auth, scrypt password hashing, rate limiting, and CSP/security headers.
  No mock API fallbacks.

> The original ASP.NET Core 9 backend (Vertical Slice Architecture, EF Core + SQLite) is kept under
> `backend/` as a reference implementation. It is **not** required to run the storefront; the unified
> `server.ts` is the active backend. See [Legacy .NET backend](#legacy-net-backend) below.

## Repository layout

| Path | Purpose |
| --- | --- |
| `server.ts` | Unified Express 5 API + SPA host (`tsx server.ts` in dev, `--prod` for built assets). |
| `src/` | SPA source: feature slices `catalog`, `bundles`, `checkout`, `tenant`, `auth`, `orders`, `wishlist`, `concierge`; shared UI and `lib/api`. |
| `public/assets/` | 34 self-hosted WebP storefront images + `manifest.json` + `CREDITS.md`. |
| `public/fonts/` | Self-hosted Instrument Sans and Newsreader WOFF2 subsets. |
| `tests/api/server.test.ts` | 28 Node `node:test` HTTP integration tests that boot real server processes. |
| `tests/e2e/storefront.spec.ts` | 14 Playwright + axe-core end-to-end tests (responsive, checkout, auth, admin, a11y). |
| `scripts/verify-media-ocr.mjs` | Media integrity + live decoding + brand OCR verification. |
| `scripts/build-local-assets.mjs` | Reproducible WebP media pipeline (fetch/crop/compose, manifest + credits). |
| `backend/` | Legacy .NET 9 API + its `xUnit` integration tests (`backend/ZipGrip.Api.Tests`). |
| `openapi/zipgrip.openapi.json` | Checked-in OpenAPI contract from the legacy API (used by `codegen:api`). |

## Prerequisites

- **Node.js 20.19+ or 22+** and npm (developed on Node 22).
- Playwright Chromium for E2E/media checks: `npx playwright install chromium`.
- Tesseract language data for `npm run test:media` is fetched by `tesseract.js` on first run.
- **.NET 9 SDK** only if you want to run the legacy backend (`npm run dev:api`, `npm run test:api:dotnet`).

## Run locally

```powershell
npm install
npx playwright install chromium
npm run dev
```

Open <http://localhost:3000>. `npm run dev` starts `server.ts` in development mode: Vite middleware
serves the SPA on port 3000 and the real API is mounted on the **same origin** under `/api/v1` (no
proxy or second server needed). If port 3000 is busy, set `PORT` or stop the other process.

- Both tenants are seeded automatically: `zipgrip-dhaka` (default; 21 products, bundles enabled,
  `hub_dhaka_central` "Dhaka Central Hub" with 6 active special zones: Gulshan–Banani–Baridhara ৳80,
  Dhanmondi–Mohammadpur ৳80, Mirpur ৳90, Uttara ৳100, Motijheel ৳90, Badda ৳90, legacy fallback
  fees 80/130) and `zipgrip-chattogram` (products 101-121, bundles disabled, Chattogram hub with
  3 zones, legacy fallback fees 90/140).
- The demo customer **`amina@zipgrip.com` / `StrongPass123!`** is seeded outside production by default
  (Atelier Gold, 2,450 points, seeded orders for quick reorder). In production mode the demo user is
  only seeded when `DEMO_USER_PASSWORD` (>= 8 chars) is set.
- First-run admin claim is open in development: go to `/admin` and claim the administrator role. The
  same account then gets the full console (overview, storefront orders, catalog, users & roles).

Optional configuration: copy `.env.example` to `.env` and adjust. `server.ts` loads `.env`
automatically at startup; real process environment variables take precedence.

### Production-like run

```powershell
npm run build
$env:JWT_SIGNING_KEY = "replace-with-at-least-32-random-characters"
$env:DEMO_USER_PASSWORD = "StrongPass123!"   # optional: seed the demo customer in prod
npm start                                    # alias: npm run preview
```

`npm run build` runs `tsc --noEmit && vite build` (outputs `dist/`). `npm start` / `npm run preview`
run `tsx server.ts --prod`, which serves `dist/` with production cache headers, CSP and real 404s for
missing assets/API routes. If `JWT_SIGNING_KEY` is missing or shorter than 32 characters in production,
the server logs a security warning and falls back to an ephemeral key (sessions reset on restart and do
not work across replicas).

### Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Unified server bind address. Use `HOST=0.0.0.0` only inside containers. |
| `TRUST_PROXY` | `0` | Set to `1` behind a reverse proxy that sets `X-Forwarded-*`; direct clients cannot spoof their IP for rate limits unless enabled. |
| `DATA_FILE` | unset | Legacy JSON snapshot path (used only when `DATABASE_URL` and `PGDATA_DIR` are unset). |
| `DATABASE_URL` | unset | Permanent external PostgreSQL 16/17 connection string (`pg.Pool`, e.g. via `docker compose up -d postgres`). |
| `PGDATA_DIR` | `./data/pgdata` | Permanent on-disk embedded PostgreSQL 17 data directory used automatically when `DATABASE_URL` is unset (`memory` for ephemeral tests). |
| `PG_POOL_MAX` | `20` | Maximum `pg.Pool` connections when `DATABASE_URL` is configured. |
| `ENABLE_MULTI_HUB` | `false` | Keeps the storefront focused on Dhaka City special zones; set `true` to enable future multi-city hub switching. |
| `JWT_SIGNING_KEY` | ephemeral | HMAC key for 15-minute access tokens; set >= 32 chars in production. Refresh tokens are 7-day opaque values stored hashed. |
| `DEMO_USER_PASSWORD` | `StrongPass123!` (non-prod only) | Seed the `amina@zipgrip.com` demo account with this password. Unset in production disables the demo user. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | unset | Seed/override an administrator account at startup (recommended for production). |
| `ADMIN_BOOTSTRAP_TOKEN` | unset | When >= 16 chars in production, allows a one-time `POST /api/v1/admin/bootstrap` claim guarded by this token (timing-safe check). |
| `ALLOW_ADMIN_BOOTSTRAP` | `false` | Set `true` to allow the one-time admin claim in production without a token (local demos/tests only). |
| `GEMINI_API_KEY` | unset | Enables live Gemini answers in the Concierge. Without it the chat endpoint returns a grounded 503 `ragFallback` payload rendered by the UI. |
| `APP_URL` | derived from request | Public origin used to build OAuth callback URLs. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`, `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | unset | Social sign-in; without credentials each provider shows as "not configured". |
| `VITE_API_BASE_URL` | `""` (same origin) | Build-time only; set when the API is hosted on a different origin. |

### Demo account and tenants

| Tenant | Email | Password | Notes |
| --- | --- | --- | --- |
| `zipgrip-dhaka` (default) | `amina@zipgrip.com` | `StrongPass123!` | Bundles enabled; 21 products; seeded orders/tracking samples. |
| `zipgrip-chattogram` | register a new account from `/register` | - | Bundles disabled in tenant config; products 101-121. |

With `ENABLE_MULTI_HUB=false` (default) the storefront is pinned to `zipgrip-dhaka`: the announcement
bar shows the Dhaka special-zone badge instead of a region dropdown, stale saved tenant ids self-heal
back to Dhaka, and checkout only offers Dhaka Central Hub zones. Set `ENABLE_MULTI_HUB=true` to bring
back the region switcher (announcement bar on desktop, navigation drawer on mobile); switching regions
re-themes CSS variables, reloads tenant config and switches to a separate per-tenant bag
(`zipgrip_bag_v2:{tenantId}`); query results are isolated by `X-Tenant-Id`.

## Features at a glance

- **Catalog & search:** 21 products per tenant with category pages, subcategory chips, material/finish/
  price filters, sorting, live facet counts and scoped search (`?q=`), all served from the API.
- **Bundles:** API-driven; `zipgrip-dhaka` has three curated sets, `zipgrip-chattogram` omits the section.
- **Bag & wishlist:** persisted per tenant; the bag reconciles with `GET/PUT/DELETE /api/v1/cart`
  using `X-Cart-Id` and merges guest bags into a user cart on sign-in (`POST /api/v1/cart/merge`).
- **Checkout:** server re-prices lines, applies promo codes (`WELCOME10`, `SAVE250`, `ZIPGRIP15`,
  `FREESHIP`, `GIFT200`), hub special-zone delivery (fee + ETA per zone, read-only hub city, hub
  address/hours/cutoff summary), and gift wrap (signature ribbon + personalised card preview);
  creates the order with a reusable `Idempotency-Key`, clears the cart, and exposes order tracking
  with a timeline plus hub/zone confirmation.
- **Accounts & auth showcase:** `/login`, `/register`, `/forgot-password`, `/account` dashboard keep
  the modern two-column form UX; the left showcase is generated from `tenant.hub` (hub medallion with
  animated routes to active special zones, zone operations reel, hub hours/cutoff/active-zone KPIs,
  and a zone directory with live fees/ETAs). Mobile gets a compact hub strip. Access tokens stay in
  memory, a non-sensitive profile (`zipgrip_auth_session`) lives in localStorage, and the HttpOnly
  `zipgrip_refresh` cookie (`SameSite=Lax`, path `/api/v1/auth`) is exchanged for a fresh token on reload.
- **Loyalty & reviews:** 1 point per BDT 1 (x1.5 Atelier Gold at 1,000+ points, x2 Maison Prive at
  4,000+); verified-purchase reviews earn a one-time +50 bonus. Verified reviews also drive price-drop
  and restock alerts.
- **Concierge:** side-panel chat + "Product Guides & Availability" knowledge tab backed by the API.
  With `GEMINI_API_KEY` it answers with RAG grounding; without it, it returns a grounded fallback
  payload (matching products, highlights, excerpt) and the UI shows the configuration notice.
- **Admin console (`/admin`):** overview metrics, storefront orders + status changes, atomic catalog
  patching (price/tag/availability with validation), users & roles with permission matrix and
  last-admin protection, barcode/audit helpers. RBAC is enforced server-side on every endpoint.
- **Accessibility:** skip link, semantic landmarks, visible focus rings, 44px mobile targets,
  accessible names that include visible labels, WCAG AA contrast; axe audits run in E2E at mobile,
  tablet and desktop widths.

## API overview

All API routes are under `/api/v1` (plus two health probes). Tenant-scoped routes read `X-Tenant-Id`
(default `zipgrip-dhaka`, validated against `/^[A-Za-z0-9_-]{1,64}$/`).

- `GET /health/live`, `GET /health/ready` (readiness includes hub city, active zone count and
  `multiHubEnabled`; responses carry `X-Request-Id`, `X-Instance-Id` and `Server-Timing`)
- `GET /api/v1/tenants`, `GET /api/v1/tenants/:tenantId/config` (tenant config includes `hub` with
  zones, fees, ETA windows, operating hours, same-day cutoff, address, timezone and revision)
- `GET /api/v1/hub` (active city hub + special-zone directory with its own `ETag`)
- `GET /api/v1/products`, `GET /api/v1/products/:id`, `GET|POST /api/v1/products/:id/reviews`
- `GET /api/v1/bundles`
- `GET|PUT|DELETE /api/v1/cart`, `POST /api/v1/cart/merge`
- `GET /api/v1/coupons`, `POST /api/v1/coupons/validate`
- `POST /api/v1/orders` (accepts optional `zoneId` for hub special-zone pricing/ETA, or legacy
  `inside_metro`/`outside_metro`; returns `hubName`, `deliveryZoneId`, `deliveryZoneName`,
  `estimatedWindow`, `courierName`), `GET /api/v1/orders`, `GET /api/v1/orders/:orderNumber`
- `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`,
  `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET /api/v1/auth/loyalty`,
  `POST /api/v1/auth/forgot-password`, `GET /api/v1/auth/oauth/providers`, OAuth callbacks
  (`/auth/callback`), plus `/api/v1/price-alerts`, `/api/v1/circle/subscribe`,
  `/api/v1/concierge/knowledge`, `/api/v1/concierge/chat`
- Admin: `/api/v1/admin/bootstrap-status`, `POST /api/v1/admin/bootstrap`, `/api/v1/admin/overview`,
  `/api/v1/admin/orders`, `/api/v1/admin/users`, `PATCH /api/v1/admin/hub/zones/:zoneId` (fee/ETA/
  active toggles; bumps the hub revision and ETag), product PATCH and order/user mutations (RBAC-gated)

**Caching & idempotency:** public catalog/hub JSON (`/api/v1/hub`, `/api/v1/products`,
`/api/v1/products/:id`, `/api/v1/bundles`, `/api/v1/coupons`, reviews) is served through a revisioned
in-memory cache with strong `ETag`/`If-None-Match` `304` responses, request coalescing (singleflight)
for concurrent misses, and `Server-Timing` metadata; product PATCH bumps `catalogRevision` and zone
PATCH bumps `hubRevision`, invalidating the respective ETags. `Idempotency-Key` (8–128 URL-safe chars)
is supported on `POST /api/v1/orders` and `POST /api/v1/products/:id/reviews`: identical replays return
the stored 2xx response with `Idempotency-Replayed: true`, a different payload under the same key
returns `409`, and records persist with `DATA_FILE` / PostgreSQL.

Error responses use `application/problem+json`. Rate limits per client IP (fixed one-minute window,
swept and capped): sensitive auth (`register`/`login`/`forgot-password`/`bootstrap`) 30, auth reads/
refresh 600, checkout/coupons/orders 200, cart 3000, review writes 20, review reads 1200, circle 30,
concierge 120. `429` responses include `Retry-After`.

### Security and hardening notes

- **Production headers:** `Content-Security-Policy` (`default-src 'self'`, `base-uri 'self'`,
  `object-src 'none'`, `frame-ancestors 'self'`, `form-action 'self'`, `connect-src 'self'`,
  self-hosted images/fonts/media, `script-src 'self'` plus the pinned SHA-256 hash of the single inline
  theme-bootstrap script in `index.html`, and `style-src 'self' 'unsafe-inline'` for runtime positioning
  styles set by Radix/scroll-lock primitives), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`,
  `Permissions-Policy` (camera/geolocation off, microphone self), `Cross-Origin-Opener-Policy`. If the
  inline theme script in `index.html` changes, recompute the script hash in `server.ts`.
- **Compression:** `compression` middleware gzips/deflates text responses over 1 KB (HTML, JS, CSS,
  JSON, SVG) and sets `Vary: Accept-Encoding`; pre-compressed WebP/JPEG images are skipped.
- **Caching:** hashed `/assets/*` are immutable for a year; images/fonts under `/assets` and `/fonts`
  cache for 7 days; `index.html` requires revalidation; private API responses use `no-store`/`no-cache`;
  public hub/catalog reads use `no-cache` with validated `ETag`/`304` revalidation through the
  singleflight cache.
- **Input handling:** JSON body limit 256 KB (oversized -> `413`), malformed JSON -> `400`, no stack
  traces on `500`, control characters stripped from admin product patches, atomic PATCH validation.
- **Auth tokens:** JWT header/claims are validated (alg `HS256`, typ, exp, sub, role, tenant),
  passwords use `scrypt` with timing-safe comparisons, refresh tokens are opaque, hashed at rest and
  rotated on refresh; refresh cookies are `HttpOnly` and `SameSite=Lax` (not sent cross-site).
- **Admin bootstrap in production:** disabled by default (`/admin` shows "Administrator setup is
  disabled"). Set `ADMIN_EMAIL`/`ADMIN_PASSWORD` at startup (closes bootstrap), or provide
  `ADMIN_BOOTSTRAP_TOKEN` (>= 16 chars) to allow a token-guarded one-time claim. Development keeps
  open local bootstrap for convenience.
- **Persistence:** without `DATA_FILE`/PostgreSQL all state is in memory and resets on restart. With
  `DATA_FILE`, state (including hub zone overrides and idempotency records) is loaded before seeding
  (persisted users/orders are not overwritten by demo seeds), saved debounced (250 ms) with a 30 s
  safety-net interval and flushed on shutdown. With PostgreSQL (`DATABASE_URL` or `PGDATA_DIR`) the
  same state is stored durably with indexed lookups (`db/schema.sql` + `db/postgres.ts`). Treat data
  files as sensitive (they contain password hashes and order data).

## Tests and verification

Run from the repository root.

| Command | What it verifies | Prerequisites |
| --- | --- | --- |
| `npm run typecheck` | `tsc --noEmit` (strict, `noUncheckedIndexedAccess`, unused-symbol checks). | - |
| `npm run test:api` | **28** backend integration tests that boot real `server.ts` processes on ephemeral ports: health/tenants, tenant isolation + header validation, SPA headers/cache/404s, malformed JSON/oversized/cross-origin requests, proxy spoofing, JWT tampering, auth login/refresh rotation/logout/register, guest cart CRUD + merge + order lifecycle, review verification + one-time bonus, loyalty tier multipliers, price/restock alerts, newsletter/concierge fallback/search, admin bootstrap token, RBAC, atomic product PATCH, fulfillment, role changes/last-admin, Dhaka special-zone hub + `/api/v1/hub` ETag/304 + product review order idempotency replay/409 + legacy order compatibility + catalog ETag invalidation on PATCH + admin zone PATCH, multi-hub flag, PostgreSQL persistence/index audit across restart, opt-in 4-role test accounts + Team CRUD/stock/audit guards, `DATA_FILE` persistence across restart, production defaults (no demo seed/no open bootstrap), env-seeded admin, development mode, and auth rate limiting/proxy trust. | None; no running server needed (~60 s). |
| `npm run test:e2e` | Builds the SPA, starts the production server (`npm run preview`) on `127.0.0.1:3000` with test env (`JWT_SIGNING_KEY`, `DEMO_USER_PASSWORD=StrongPass123!`, `ALLOW_ADMIN_BOOTSTRAP=true`), then runs **14** Playwright tests: 3 viewport sweeps (`375x812`, `768x1024`, `1280x720`) for hero/CTA, skip link, overflow, decoded WebP media, catalog/product pages and home axe audit; real API catalog + bundles + Dhaka special-zone badge + stale-tenant self-heal + per-tenant bags; catalog filters/search; bag persistence across reload; checkout hub summary, read-only Dhaka city, zone selection, validation, promo, gift wrap, server pricing, idempotent order confirmation with hub/zone, bag clear; auth hub showcase (Dhaka Central Hub + live zone directory), validation/login/refresh cookie/profile VIP/sign-out/register; wishlist; order tracking; concierge fallback + knowledge tab; admin first-run claim + tabs; axe WCAG 2 A/AA audits of catalog, cart drawer, checkout, auth page and mobile menu. | Chromium installed. Port 3000 free (or it reuses an existing server when not `CI`). |
| `npm run build && npm run test:media` | Media integrity: 34 RIFF/WEBP assets decode (sharp agrees), manifest/credits present, referenced `/assets/...` paths resolve, seeded slugs have product images, all manifest assets serve `200 image/webp` from the unified production server on port `4179` (isolated throwaway env), every `<img>` on home/catalog/product decodes, and OCR confirms the `ZIPGRIP.DELIVERY` header lockup while flagging typos/third-party trademarks. | Built `dist/`; port 4179 free. |
| `npm run test:lhci` | Lighthouse CI (desktop preset) on `/` and `/shop`; asserts accessibility >= 0.95, best-practices, LCP <= 2.5 s, CLS <= 0.1, byte weight budget and zero console errors. | Production server already running on `http://127.0.0.1:3000` (e.g. `HOST=127.0.0.1 PORT=3000 JWT_SIGNING_KEY=<32+ chars> npm run preview`). |
| `npm run test:api:dotnet` | Legacy .NET 9 integration tests (`backend/ZipGrip.Api.Tests`, `WebApplicationFactory` + throwaway SQLite). | .NET 9 SDK. |
| `npm run codegen:api` | Regenerates `src/lib/api/schema.d.ts` from `openapi/zipgrip.openapi.json`. | - |

Notes for E2E: a fresh Playwright-managed server is used when port 3000 is free. If you leave a manual
production server running on 3000, E2E reuses it and its mutated state (e.g. admin already claimed,
demo login mutations); restart it after rebuilding. Playwright kills the server it starts when the run
ends.

### Rebuilding media

All storefront photos, category/bundle triptychs and editorial art are committed as WebP files under
`public/assets/`. To rebuild them:

```powershell
node scripts/build-local-assets.mjs            # build everything
node scripts/build-local-assets.mjs --force    # ignore cached downloads
node scripts/build-local-assets.mjs cocoa      # rebuild matching outputs only
```

The script downloads curated Unsplash and openly licensed Wikimedia Commons/Flickr/StockSnap/Rawpixel
sources into git-ignored `public/assets/raw/`, crops/resizes with `sharp`, composites deterministic
triptychs, and rewrites `public/assets/manifest.json` and `public/assets/CREDITS.md`.
**Attribution and license notes for every photo are in [`public/assets/CREDITS.md`](public/assets/CREDITS.md)** -
CC0/public-domain images need no attribution, CC BY / CC BY-SA images carry attribution and share-alike
terms on the adapted files, and Unsplash photos are credited for provenance.

## Implementation notes

### Frontend

- **Design tokens:** warm-paper / navy / marigold palette exposed as CSS custom properties per
  `[data-tenant]`; Tailwind theme colors map to those variables so tenant switching re-themes the UI
  without a reload.
- **Typography & motion:** Instrument Sans for UI, Newsreader for editorial headings, both self-hosted
  from `public/fonts` and preloaded; `@lucasmarkes/hairline` draws the interactive underline near the
  primary hero heading. Reduced-motion preferences disable transitions/animations.
- **Accessibility:** semantic landmarks, skip link, visible `focus-visible` rings, 44px touch targets
  on mobile, accessible names that include visible labels, WCAG AA contrast, axe checks in E2E.
- **Auth security:** access tokens live in memory only. A non-sensitive profile (`zipgrip_auth_session`)
  in localStorage lets the app attempt a silent cookie refresh on load/tenant change. Concurrent
  refreshes are coalesced per tenant. `401` clears the session; network failures keep the local
  profile for retry.
- **Cart:** per-tenant `zipgrip_bag_v2:{tenantId}` plus `X-Cart-Id` persisted in localStorage, with
  optimistic updates serialized through a request queue and reconciled with `GET /api/v1/cart`.
  Checkout posts to `/api/v1/orders`; the server re-prices lines, applies promo/zone delivery/gift wrap,
  and clears the cart. A stable `Idempotency-Key` is reused per checkout payload signature so retries or
  double-clicks never duplicate orders.
- **Hub-driven storefront surfaces:** shared helpers in `src/lib/api/catalogMeta.ts`
  (`getActiveHubZones`, `findActiveHubZone`, `getMinActiveZoneFee`, `formatZoneEta`) feed the auth
  showcase, product detail/quick view fulfillment copy, cart drawer, checkout zone cards, and account
  dashboard from `tenant.hub`; changing hub/zone data on the server updates every surface without
  copy edits.
- **Catalog reliability:** `CatalogPage` fetches all tenant products once under the shared
  `["products", tenantId]` query key and filters category/subcategory/search client-side, while
  product detail uses catalog placeholder data and shares cache with quick view/cart, eliminating
  duplicate per-filter refetches and pop-in.
- **Offline/perf hygiene:** TanStack Query caching (no focus refetch, client errors not retried),
  lazy-loaded images with width/height set, self-hosted fonts preloaded, eager route modules to avoid
  loading-fallback layout shifts. No third-party runtime requests remain on the storefront.

### Unified server (`server.ts`)

- **Single origin:** development uses Vite in middleware mode; production serves `dist/` with immutable
  hashed asset caching, cache-busted `index.html`, and SPA fallback only for navigation requests.
- **Multi-tenancy:** `X-Tenant-Id` resolves tenant config, products, bundles, carts and orders; every
  tenant-scoped response is filtered at the data layer in memory.
- **Validation & errors:** consistent RFC 7807-style `application/problem+json` responses; malformed
  JSON returns `400`, payloads over 256 KB return `413`, unexpected errors return a generic `500`.
- **Rate limiting:** in-memory fixed-window limiters with periodic sweep and max-entry cap to avoid
  unbounded growth; client IP is taken from the socket unless `TRUST_PROXY` is configured.
- **Hub & special-zone model:** `TenantConfigDto.hub` carries the city hub (`id`, `name`, `city`,
  `regionLabel`, `address`, `timezone`, `operatingHours`, `sameDayCutoff`, `active`, `revision`,
  `zones`), and each zone carries `id`, `name`, `areas`, `deliveryFee`, `etaMinMinutes`,
  `etaMaxMinutes`, `active`. `zipgrip-dhaka` launches with `hub_dhaka_central` (6 active zones);
  `zipgrip-chattogram` has a seeded hub for future rollout. Zone edits through
  `PATCH /api/v1/admin/hub/zones/:zoneId` persist (snapshot/PostgreSQL) and bump revision/ETag.
  `ENABLE_MULTI_HUB` gates multi-city switching (`multi_hub_enabled`), while Dhaka-only mode pins the
  storefront and checkout to the Dhaka hub. Sub-zones are intentionally out of scope but the zone
  contract is the extension point.
- **Performance:** in-memory maps plus secondary indexes (product lookup by tenant/slug/id, order
  lookup by number/user/status, idempotency store) for O(1) reads without N+1 scans; revisioned
  singleflight cache with strong ETags and `304` responses for public JSON; `Server-Timing` header on
  responses; ETag/Last-Modified through Express static; on-the-fly gzip/deflate compression for text
  responses over 1 KB (a CDN/reverse proxy can still add Brotli at the edge).

### Performance snapshot (Lighthouse CI, desktop preset)

Measured against the unified production server (`npm run preview`) on `http://127.0.0.1:3000`:

| URL | Performance | Accessibility | Best practices | LCP | CLS | Transfer |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 0.99 | 1.00 | 0.96 | 0.9 s | 0 | 1,318 KiB |
| `/shop` | 1.00 | 1.00 | 0.96 | 0.7 s | 0 | 1,272 KiB |

Best practices is 0.96 on both pages because Lighthouse's `inspector-issues` audit reports the
`style-src 'unsafe-inline'` directive; scripts remain locked to `'self'` plus the pinned hash and all
LHCI assertions pass with zero console errors.

## Deploy on Render

This repository includes a production-ready Render Blueprint at [`render.yaml`](render.yaml):

1. Open **Render Dashboard → New → Blueprint** and select this GitHub repository (`main` branch).
2. Render automatically provisions:
   - **`zipgrip-db`**: Managed PostgreSQL 16 database in the `singapore` region (closest to Dhaka).
   - **`zipgrip-storefront`**: Unified Node 22 web service (`npm ci --include=dev && npm run build`, `npm start`), bound to `0.0.0.0`, behind `TRUST_PROXY=1`, wired to `zipgrip-db` via internal `DATABASE_URL` + TLS, health-checked at `/health/ready`, with auto-generated `JWT_SIGNING_KEY` and `ADMIN_BOOTSTRAP_TOKEN`.
3. Optionally configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GEMINI_API_KEY`, `APP_URL`, or OAuth keys in **Render Dashboard → Environment**.

### Render Test Login Credentials (`ENABLE_TEST_ACCOUNTS=true`)

`render.yaml` enables all four role types out of the box for testing on your Render URL (and attaches a one-click role switcher on `/login`). Set `ENABLE_TEST_ACCOUNTS=false` in Render Dashboard → Environment before launching to real customers.

| Role | Name | Email | Password | Access |
| --- | --- | --- | --- | --- |
| **Customer** | Amina Rahman | `amina@zipgrip.com` | `ZipGripDemo2026!` | VIP Atelier Gold storefront, bag, wishlist & orders |
| **Support** | Nadia Karim | `support@zipgrip.com` | `ZipGripDemo2026!` | Order fulfillment updates & Circle subscribers (`/admin`) |
| **Manager** | Tariq Hasan | `manager@zipgrip.com` | `ZipGripDemo2026!` | Support access + catalog pricing, Dhaka zones & analytics |
| **Admin** | Farhan Ahmed | `admin@zipgrip.com` | `ZipGripDemo2026!` | Full Role & Operations Console including user roles & DB stats |

## Legacy .NET backend

The original API lives in `backend/ZipGrip.Api` with tests in `backend/ZipGrip.Api.Tests`:

```powershell
npm run dev:api          # dotnet run --project backend/ZipGrip.Api/ZipGrip.Api.csproj --launch-profile http
npm run test:api:dotnet  # dotnet test backend/ZipGrip.sln --nologo
```

It listens on `http://localhost:5000` and uses SQLite (`backend/ZipGrip.Api/zipgrip.db`). The SPA does
not depend on it; point `VITE_API_BASE_URL` at it only if you explicitly want to run the frontend
against the legacy API.

## Troubleshooting

- **Port 3000 already in use:** stop the other process (`Get-NetTCPConnection -LocalPort 3000 -State
  Listen`) or set `PORT=3001` (and update the URLs you use/test accordingly).
- **Admin console shows "Sign in required":** another admin already claimed this server. Sign in with
  that admin account, use `ADMIN_EMAIL`/`ADMIN_PASSWORD` on a fresh server, or delete `DATA_FILE` to
  reset local in-memory/snapshot state.
- **Admin claim returns 403 in production:** production requires `ADMIN_EMAIL`/`ADMIN_PASSWORD`,
  `ADMIN_BOOTSTRAP_TOKEN` (>= 16 chars) or `ALLOW_ADMIN_BOOTSTRAP=true` before the one-time claim.
- **Sessions drop on restart:** set `JWT_SIGNING_KEY` (>= 32 chars). Without it production uses an
  ephemeral key; also set `DATA_FILE` if you need accounts/orders to survive restarts.
- **Concierge says live AI is unavailable:** set `GEMINI_API_KEY`; without it the panel intentionally
  shows matching products/guides from the grounded fallback and logs a 503 for the chat request.
- **OAuth buttons say "not configured":** set the provider client ID/secret pairs and `APP_URL`; the
  check is independent per provider.
- **Rate limits during manual testing:** sensitive auth endpoints allow 30 attempts per minute per IP
  (including even when `X-Forwarded-For` is rotated unless `TRUST_PROXY=1`); restart the server to
  clear in-memory limiter state.
- **E2E reused an old server:** Playwright reuses an existing server on port 3000 when not `CI`. Make
  sure it is serving the latest `npm run build` output, or stop it so Playwright starts a fresh one.
