# ZipGrip Delivery

A full-stack, multi-tenant storefront for **ZipGrip Delivery** — curated pantry, skincare, style,
home, family and gifting finds dispatched same-day across Dhaka and Chattogram. The visual language
is Direction 1, **“Dhaka Morning Parcel”**: warm paper surfaces, deep navy accents, a marigold
highlight, editorial serif headlines and calm hairline details.

- **Frontend:** React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS 4, React Router, TanStack Query,
  `openapi-fetch` against the real API, self-hosted fonts, self-hosted WebP media.
- **Backend:** ASP.NET Core Minimal API on `.NET 9` using Vertical Slice Architecture, EF Core (SQLite
  for local dev), multi-tenant global query filters, JWT auth, HttpOnly refresh cookies, rate limiting,
  output caching and HybridCache (Redis-ready).

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/` | SPA source: feature slices `catalog`, `bundles`, `checkout`, `tenant`, `auth`; shared UI and `lib/api`. |
| `backend/ZipGrip.Api/` | Minimal API host and vertical slices (`Features/Auth`, `Catalog`, `Cart`, `Orders`, `Tenants`). |
| `backend/ZipGrip.Api.Tests/` | 20 HTTP integration tests using `WebApplicationFactory` and a throwaway SQLite database. |
| `public/assets/` | 34 self-hosted WebP storefront images + `manifest.json` + `CREDITS.md`. |
| `public/fonts/` | Self-hosted Instrument Sans and Newsreader WOFF2 subsets (see `README.md` there). |
| `openapi/zipgrip.openapi.json` | Checked-in OpenAPI contract generated from the running API. |
| `scripts/` | Media build pipeline (`build-local-assets.mjs`) and media/OCR verification (`verify-media-ocr.mjs`). |
| `tests/e2e/` | Playwright + axe-core end-to-end tests at mobile, tablet and desktop viewports. |

## Prerequisites

- **Node.js 20.19+ or 22+** and npm (developed on Node 22).
- **.NET 9 SDK** (`dotnet --version` → `9.x`).
- Playwright Chromium for E2E/visual checks: `npx playwright install chromium`.
- Tesseract language data for `npm run test:media` is fetched by `tesseract.js` on first run (or cached
  locally as `eng.traineddata`).

## Run locally

### 1. Start the API (port 5000)

```powershell
dotnet run --project backend/ZipGrip.Api/ZipGrip.Api.csproj --launch-profile http
```

The launch profile runs **Development** on `http://localhost:5000`, creates/seeds
`backend/ZipGrip.Api/zipgrip.db` on first start, and exposes:

- `GET /health/live`, `GET /health/ready`
- `GET /openapi/v1.json` (OpenAPI document; also exported to `openapi/zipgrip.openapi.json`)
- `/api/v1/tenants`, `/api/v1/tenants/{tenantId}/config`
- `/api/v1/products`, `/api/v1/products/{id}`, `/api/v1/bundles`
- `/api/v1/cart` (`GET`/`PUT`/`DELETE`, keyed by `X-Cart-Id`)
- `/api/v1/orders` (`POST`), `/api/v1/orders/{orderNumber}`
- `/api/v1/auth/{register,login,refresh,logout}` and `GET /api/v1/auth/me`

The API listens on all local interfaces (`localhost:5000`). Vite proxies `/api` from port 3000 to
`http://127.0.0.1:5000`.

### 2. Start the storefront (port 3000)

```powershell
npm install
npm run dev
```

Open <http://localhost:3000>. The SPA calls the real API through the Vite `/api` proxy — there are
no mock data fallbacks.

### 3. Production-like preview

```powershell
npm run build
npm run preview
```

`npm run preview` serves the built `dist/` on `http://localhost:3000` and keeps the same `/api` proxy,
so the API on port 5000 must still be running.

### Demo account

| Tenant | Email | Password | Notes |
| --- | --- | --- | --- |
| `zipgrip-dhaka` (default) | `amina@zipgrip.com` | `StrongPass123!` | Bundles capability enabled; seeded orders/cart supported. |
| `zipgrip-chattogram` | register a new account from the sign-in dialog | — | Bundles capability disabled in tenant config; the API omits `/bundles` for this tenant. |

The tenant switcher lives in the header (desktop) so you can compare theming via CSS custom properties
and feature flags between the two tenants.

## Configuration

Copy `.env.example` to `.env` if you need overrides. Defaults work out of the box for local dev.

| Frontend (`VITE_*`) | Default | Meaning |
| --- | --- | --- |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:5000` | Where Vite dev/preview proxies `/api`. |
| `VITE_API_BASE_URL` | `""` (same origin) | Only set when calling an API on another origin allowed by CORS. |

| Backend key | Default | Meaning |
| --- | --- | --- |
| `ConnectionStrings:Default` | `Data Source=zipgrip.db` | SQLite database file. |
| `Jwt:SigningKey` | dev-only key in `appsettings.Development.json` | Required ≥ 32 bytes; always override in production (e.g. `Jwt__SigningKey`). |
| `Jwt:AccessTokenMinutes` / `Jwt:RefreshTokenDays` | `15` / `7` | Token lifetimes. |
| `Jwt:AlwaysSecureCookies` | `true` (production) / `false` (dev) | `Secure` + `HttpOnly` + `SameSite=Strict` refresh cookie; dev uses HTTP. |
| `Redis:ConnectionString` | empty | When set, registers Redis as the HybridCache L2 distributed cache. |
| `Cors:AllowedOrigins` | `http://localhost:3000`, `https://localhost:3000` | Strict allow-list with credentials. |
| `RateLimiting:*` | prod `20/10/120` per minute; dev `600/200/3000` | Auth / checkout / cart fixed-window limits per client IP. |
| `Security:UseHttpsRedirection` | `false` (dev) | Enable HTTPS redirection when TLS is terminated in front of the API. |

## Tests and verification

Run from the repository root.

| Command | What it verifies | Prerequisites |
| --- | --- | --- |
| `npm run typecheck` | `tsc --noEmit` with strict, `noUncheckedIndexedAccess`, unused-symbol checks. | — |
| `npm run test:api` | 20 backend integration tests (tenant isolation, catalog, bundles flag, cart, orders, auth cookies/rotation, validation, health, headers, rate limiting). | .NET 9 SDK; no running API required. |
| `npm run test:e2e` | Builds the SPA then runs 9 Playwright tests: real API rendering, no horizontal overflow and decoded images at `375×812`, `768×1024`, `1280×720`, catalog filters/search, bag persistence, checkout with server-side pricing, auth login/refresh/sign-out/register, and axe WCAG 2.x AA scans of catalog, bag drawer, auth dialog and mobile menu. | Chromium installed. Playwright starts the API and preview server if ports 5000/3000 are free (or reuses running ones). |
| `npm run build && npm run test:media` | Media pipeline integrity: 34 RIFF/WEBP assets decode, manifest and credits complete, referenced `/assets/...` paths resolve, all assets serve `200 image/webp` from a dedicated preview on port `4179`, every `<img>` on home/catalog/product decodes, and OCR confirms the `ZIPGRIP.DELIVERY` lockup while flagging typos/third-party trademarks. | Built `dist/`; the script auto-starts the API if port 5000 is free. Passing `--bypass-lock` lets it run even when a preview server is active on port 3000. |
| `npm run test:lhci` | Lighthouse CI (desktop preset) on `/` and `/shop` asserting accessibility ≥ 0.95, best-practices, LCP ≤ 2.5 s, CLS ≤ 0.1, byte weight and zero console errors. | API on 5000 and `npm run preview` on 3000 running. |
| `npm run codegen:api` | Regenerates `src/lib/api/schema.d.ts` from `openapi/zipgrip.openapi.json`. | — |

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
**Attribution and license notes for every photo are in [`public/assets/CREDITS.md`](public/assets/CREDITS.md)** —
CC0/public-domain images need no attribution, CC BY / CC BY-SA images carry attribution and share-alike
terms on the adapted files, and Unsplash photos are credited for provenance.

## Implementation notes

### Frontend

- **Design tokens:** warm-paper / navy / marigold palette exposed as CSS custom properties per
  `[data-tenant]`; Tailwind theme colors map to those variables so tenant switching re-themes the UI
  without a reload.
- **Typography & motion:** Instrument Sans for UI, Newsreader for editorial headings, both self-hosted
  and preloaded; `@lucasmarkes/hairline` draws the interactive underline near the primary hero heading
  (`Hub`). Reduced-motion preferences disable transitions/animations.
- **Accessibility:** semantic landmarks, skip link, visible `focus-visible` rings, 44px touch targets
  on mobile, accessible names that include visible labels, WCAG AA contrast, axe checks in E2E.
- **Auth security:** access tokens live in memory only. A non-sensitive profile (`zipgrip_auth_session`)
  in localStorage lets the app attempt a silent cookie refresh on load/tenant change. Concurrent
  refreshes are coalesced per tenant so React StrictMode double-effects cannot race refresh-token
  rotation. `401` clears the session; network failures keep the local profile for retry.
- **Cart:** per-tenant `zipgrip_bag_v2:{tenantId}` and `X-Cart-Id` persisted in localStorage, with
  optimistic updates serialized through a request queue and reconciled with `GET /api/v1/cart`.
  Checkout posts to `/api/v1/orders`; the server re-prices lines, applies delivery fees, and clears the
  cart.
- **Offline/perf hygiene:** TanStack Query caching (30 s stale time, no focus refetch, client errors not
  retried), lazy-loaded images with width/height set, self-hosted fonts preloaded, eager route modules
  to avoid loading-fallback layout shifts. No third-party runtime requests remain on the storefront.

### Backend

- **Vertical slices:** each feature owns endpoints, DTOs, validators and handlers; `IEndpoint`
  implementations are discovered and mapped at startup.
- **Multi-tenancy:** `X-Tenant-Id` is resolved by middleware into a scoped `ITenantContext`; EF Core
  global query filters scope every catalog/cart/order query to the tenant. Capability flags such as
  `bundles_enabled` are returned in tenant config and gate bundle exposure (Chattogram returns no
  bundles).
- **Performance:** `AsNoTracking()` read queries, indexes on tenant/category/slug/email/cart keys,
  Brotli + Gzip response compression (JSON/problem+json included), 60 s output cache for public catalog
  reads varying by `X-Tenant-Id` and query string, `HybridCache` with an optional Redis L2, and
  `AddDbContextCheck` readiness probes.
- **API quality:** `TypedResults`, RFC 7807 / 9457 `application/problem+json` for validation, auth,
  rate-limit (`429` + `Retry-After`) and unhandled errors, FluentValidation request validators, and
  generated OpenAPI with a bearer security scheme. The typed frontend client is generated from the
  checked-in OpenAPI document.
- **Security headers (all responses):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`,
  `Cross-Origin-Opener-Policy: same-origin`,
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  and `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- **Rate limiting:** fixed-window per-IP policies for `auth`, `checkout` and `cart` with configurable
  dev/production limits and structured `429` problem responses.

### Performance snapshot (Lighthouse CI, desktop preset)

Measured against the production preview (`vite preview` + real API):

| URL | Performance | Accessibility | Best practices | LCP | CLS | Transfer |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | 0.99 | 1.00 | 1.00 | 0.9 s | 0 | ~1.15 MB |
| `/shop` | 1.00 | 1.00 | 1.00 | 0.7 s | 0 | ~1.13 MB |

## Troubleshooting

- **Port 3000 already in use:** Vite runs with `strictPort`; stop the other process
  (`Get-NetTCPConnection -LocalPort 3000 -State Listen`) before starting preview or E2E.
- **E2E picks up an old dev server:** Playwright reuses an existing server on port 3000 when not in
  CI. Make sure the server on 3000 is serving the latest `npm run build` output before debugging auth
  or a11y results.
- **Backend startup fails on JWT key:** Development uses a dev-only signing key from
  `appsettings.Development.json`. In other environments set `Jwt__SigningKey` (≥ 32 bytes).
- **Rate limits during manual testing:** raise `RateLimiting__AuthPermitLimit` etc. or run with the
  `http` launch profile (Development limits are much higher).
