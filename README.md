# FitProof Studio

Monorepo for **FitProof Studio** — HackTheFashion Global '26, Track: Try-On Commerce.

**Live demo:** [https://fitproof-studio.vercel.app](https://fitproof-studio.vercel.app) · **API health:** [https://fitproof-api-dezq.onrender.com/healthz](https://fitproof-api-dezq.onrender.com/healthz)

> **Mode status (honest):** the live site is running in **demo mode** until
> `CLOTHSY_API_KEY` is set on Render. Demo mode never fabricates a live result
> (`is_demo: true`, empty `result_url`); live mode activates automatically once the
> server-side key is configured. Check in one second with `node scripts/check-live.mjs`.

**Current feature set (M001–M041):** Go SSE gateway with SHA-256 result cache,
smart JPEG/PNG pre-flight, Before/After Slider, Compare Strip, Top Pick + fit notes,
read-only `#snapshot=` restore, 1080×1080 Verdict PNG, QR Handoff, Native Web Share,
Proof Audit Badge, and Merchant ROI Drawer with `.md` export — plus the earlier
editorial showcase, contact sheet, benchmarking, privacy proofs, and accessibility work.
Run **`node scripts/verify-all.mjs`** for the one-command local audit of the standalone
verification scripts.

M002.1 delivers the **API core**: strict multipart validation, SHA-256 result cache,
singleflight request coalescing, an atomic credit budget guard, a server-side Clothsy
REST client with an honest demo-mode fallback, an SSE progress stream at
`POST /api/tryons/stream`, and in-memory telemetry at `GET /api/stats`.

M003.1 turns `apps/web` into the **web studio**: client-side image pre-flight
(resize, re-encode, EXIF strip), guided garment title builder, 18+ consent gate, live SSE
pipeline timeline, before/after result slider, honest demo-mode result card, and the
`/api/stats` telemetry strip.

M004.1 adds release engineering: GitHub Actions CI (Go 1.26.x Linux race tests +
Node 24.x web typecheck/lint/build), verified Render/Vercel deployment configuration, and
`scripts/live-smoke.sh` for one-command verification against the real Clothsy API.

M006.1 adds **quality intelligence** to the studio: advisory pre-flight diagnostics
(brightness, blur, framing) with a non-blocking Quality Signals strip in each upload
card, session Run History (metadata only, localStorage) with A/B comparison, one-click
honest JSON/Markdown telemetry export, and a cold-start "Waking API server (Xs)…" badge
state when `/healthz` takes more than 1.5 seconds.

M007.1 adds **accuracy polish**: five one-click garment title presets, a deterministic
advisory Title Quality Score (0–100) with generic-title warnings, derived session metrics
for cache speedup and credits saved (shown in the UI and exported in telemetry), and a
24-hour result expiry notice with a verified Save / Open Result action.

M008.1 adds a **built-in judge sample gallery**: three one-click local sample pairs
(programmatically generated studio mannequins + garment flat-lays) that load through the
real browser pre-flight optimizer, fill the matching title preset, and leave the 18+
consent checkbox for the user to tick.

M010.1 adds **judge DX polish**: whitelisted `?sample=` and `?preset=` deep links, a
Copy link action for the active sample/preset, a self-contained printable HTML benchmark
report export alongside JSON/Markdown, and a consent-gated Ctrl/Cmd + Enter generate
shortcut.

M011.1 adds **benchmarking & audit polish**: a demo-only, 18+ consent-gated **Run 3×
Benchmark** runner (1 cold run + 2 cache hits through the real pipeline), nearest-rank
**P50/P95 total latency** metrics in the UI and JSON/Markdown/HTML exports, cold vs
cache-hit averages with an honest speedup factor (or `n/a` when the cache-hit average is
0 ms), pre-flight byte-savings totals, and keyboard/touch/focus accessibility on the
Before/After comparison slider.

M017.1 adds **contact sheet & snapshot sharing**: editorial lookbook contact-sheet PNG
export, read-only `#snapshot=` deep links for sharing any studio state, and waterfall
replay of pipeline stages.

M018.1 adds **command palette & hero preview**: Ctrl/Cmd+K command palette, editorial
hero preview card, and waterfall replay enhancements.

M019.1 adds **lookbook comparison matrix & pre-flight inspector**: side-by-side lookbook
grid, pre-flight diagnostics inspector, and one-click demo reset.

M020.1 adds **smart pre-flight re-encode savings & demo readiness strip**: automatic
JPEG/PNG re-encode byte-savings reporting and a demo-mode readiness strip on the studio.

M021.1 adds **studio error boundaries & safe storage**: React error boundaries that
contain render failures, localStorage-safe persistence with corruption recovery, and
social metadata (Open Graph / Twitter cards).

M022.1 adds **built-in 1200×630 social cards, manifest, robots & sitemap**: `next/og`
ImageResponse-rendered OG/Twitter images (zero external fetches, bundled font,
`apps/web` palette), `/manifest.webmanifest`, `/robots.txt`, and `/sitemap.xml` for
production SEO and PWA installability.

M023.1 adds **cold-start timer, quick-start strip & landmark accessibility**: honest
`Waking API… Ns` elapsed counter with a manual "Retry now" button on slow `/healthz`,
a compact Quick-Start strip (Load Sample #1 / Open Showcase / Command Palette) that
hides after a run completes, a visually hidden Skip-to-Studio link with visible focus
ring, `<main id="studio-main">` landmark, and a clean heading hierarchy (h1→h2→h3→h4)
with `:focus-visible` rings throughout.

M024.1–M041.1 add the commerce and proof loop: live-telemetry merchant ROI calculations,
the **Before/After Slider** and **Compare Strip** with **Top Pick + fit notes**,
**`#snapshot=` restore** of verdict fields (legacy links remain valid), one-click
**1080×1080 Verdict PNG**, dependency-free **QR Handoff**, **Native Web Share**, the honest
**Proof Audit Badge** (EXIF stripped), and the **Merchant ROI Drawer** with Copy brief +
**Download .md** export. M040.1–M041.1 also introduced the standalone Node verification
scripts (`verify-qr.mjs`, `verify-roi.mjs`, `verify-snapshot.mjs`, `verify-all.mjs`) and
M042.1 adds `check-live.mjs` for a 2-line live-readiness probe.

## Release readiness overview (M001 → M041)

For judges: FitProof Studio is a complete try-on commerce studio with a Go SSE Gateway
backend and a Next.js web frontend, deployable for ₹0 on Render Free + Vercel Hobby.

| Capability | Implementation | Milestone |
|---|---|---|
| Go SSE Gateway + SHA-256 Result Cache | `apps/api` — SSE stream at `POST /api/tryons/stream`, cache by content hash, singleflight coalescing, atomic credit guard | M002.1 |
| Smart JPEG/PNG Pre-Flight | `apps/web` — browser resize/re-encode/EXIF strip, longest edge 1536px, under 4 MB, advisory quality diagnostics | M003.1 / M006.1 |
| Editorial Showcase Mode (S / N) | `apps/web` — showcase modal (keyboard `S`), next/previous garment navigation | M018.1 / M019.1 |
| Lookbook Contact Sheet PNG | `apps/web` — one-click printable contact sheet of all try-on results | M017.1 |
| Read-Only `#snapshot=` Links | `apps/web` — URL-synchronized studio state; shareable read-only snapshots restore configuration and Compare Strip verdicts (Top Pick + fit notes), legacy payloads stay valid | M017.1 / M035.1 |
| Before/After Slider | `apps/web` — draggable split comparison of original vs. generated fit preview, keyboard-accessible divider | M011.1+ |
| Compare Strip | `apps/web` — side-by-side session result comparison with per-entry metrics | M034.1 |
| Top Pick + fit notes | `apps/web` — mark a Top Pick and attach one-line fit notes, persisted in `#snapshot=` verdicts | M034.1 / M035.1 |
| 1080×1080 Verdict PNG | `apps/web` — one-click editorial decision card export with Top Pick and fit notes | M036.1 |
| QR Handoff | `apps/web/lib/qr.ts` — dependency-free QR code for the current `#snapshot=` URL | M037.1 |
| Native Web Share | `apps/web` — Web Share API with PNG + brief text and copy/download fallback | M037.1 |
| Proof Audit Badge | `apps/web` — honest audit confirming EXIF was stripped before generation | M038.1 |
| Merchant ROI Drawer | `apps/web` — live-telemetry ROI calculator: measured cache-hit rate (2+ runs) or clearly labeled 0.35 modeled fallback, Copy ROI brief, **Download .md** export | M039.1 / M040.1 |
| Command Palette (Ctrl/Cmd+K) | `apps/web` — global palette for samples, presets, actions, and Merchant ROI Calculator | M018.1 / M039.1 |
| Cold-Start Timer UX | `apps/web` — `Waking API… Ns` counter + manual "Retry now" on slow `/healthz` | M023.1 |
| Built-in next/og 1200×630 Social Cards | `apps/web` — `ImageResponse` OG/Twitter images, zero external fetches | M022.1 |
| Error Boundaries + Safe Storage | `apps/web` — React error boundaries, localStorage with corruption recovery | M021.1 |
| 18+ Consent Gate | `apps/web` — manual checkbox, never auto-checked, server re-validates `consent=true` | M003.1 |
| Benchmarking & Audit | `apps/web` — Run 3× Benchmark, P50/P95 latency, JSON/Markdown/HTML exports | M011.1 |
| Standalone verification audit | `scripts/verify-all.mjs` — runs verify-qr, verify-roi, verify-snapshot sequentially | M040.1 / M041.1 |
| Live readiness probe | `scripts/check-live.mjs` — 2-line probe of the Vercel site + Render `/healthz` (reports demo vs. live) | M042.1 |

## Repository layout

```
.
├── .env.example            # Every environment variable read by the code (no real secrets)
├── .gitattributes          # Forces LF for shell scripts on Windows checkouts
├── .github
│   └── workflows
│       └── ci.yml          # CI: Go race tests + web typecheck/lint/build on Linux
├── .gitignore
├── README.md
├── render.yaml             # Render Blueprint for apps/api (free plan)
├── scripts
│   ├── check-live.mjs      # 2-line live-readiness probe: Vercel site + Render /healthz (M042.1)
│   ├── live-smoke.sh       # One-command live-API smoke test (SSE; no secrets)
│   ├── verify-all.mjs      # One-command local audit running all 3 verify scripts (M041.1)
│   ├── verify-qr.mjs       # Standalone QR module verification (M038.1)
│   ├── verify-release.sh   # Zero-dependency one-command release verifier (M024.1)
│   ├── verify-roi.mjs      # Standalone ROI math verification (M040.1)
│   └── verify-snapshot.mjs # Standalone snapshot schema verification (M041.1)
└── apps
    ├── api                 # Go + chi backend (Render)
    │   ├── api_errors.go   # Stable error codes + typed JSON error writer
    │   ├── config.go       # Env loading + strict validation
    │   ├── config_test.go
    │   ├── go.mod
    │   ├── go.sum
    │   ├── health_test.go
    │   ├── main.go         # Entrypoint, timeouts, graceful shutdown
    │   ├── server.go       # Router, CORS, /healthz, /api/tryons/stream, /api/stats
    │   ├── sse.go          # SSE writer + event payload types
    │   ├── tryon.go        # Pipeline: cache -> singleflight -> credits -> live/demo -> SSE
    │   ├── validate.go     # Bounded multipart parsing, magic-byte sniffing, field rules
    │   ├── *_test.go       # Validation, demo/live pipeline, SSE, credits, stats, CORS tests
    │   └── internal
    │       ├── cache/      # Cache interface + bounded in-memory implementation (SHA-256 keys)
    │       ├── clothsy/    # Clothsy REST client (upload, create, poll) + typed errors
    │       ├── credits/    # Thread-safe credit budget guard (reserve/refund)
    │       └── stats/      # Thread-safe in-memory aggregates
    └── web                 # Next.js App Router + TypeScript + Tailwind (Vercel)
        ├── app
        │   ├── globals.css
        │   ├── icon.svg
        │   ├── layout.tsx
        │   └── page.tsx
        ├── components
        │   ├── backend-status.tsx
        │   ├── before-after-slider.tsx
        │   ├── pipeline-timeline.tsx
        │   ├── result-panel.tsx
        │   ├── run-history.tsx
        │   ├── stats-strip.tsx
        │   ├── title-builder.tsx
        │   ├── ui.tsx
        │   └── upload-card.tsx
        ├── lib               # preflight + quality diagnostics, history, telemetry-export, tryon-client (SSE), title, api, types, format, hooks
        ├── eslint.config.mjs
        ├── next.config.ts    # Tailwind CSS 4 via @tailwindcss/turbopack
        ├── next-env.d.ts     # Generated by Next.js; gitignored
        ├── package-lock.json
        ├── package.json
        └── tsconfig.json
```

Build outputs and `node_modules` are omitted from the diagram.

## Stack (₹0)

| App        | Tech                                                        | Host             |
| ---------- | ----------------------------------------------------------- | ---------------- |
| `apps/web` | Next.js 16 (App Router), TypeScript, Tailwind CSS 4         | Vercel Hobby     |
| `apps/api` | Go, `go-chi/chi/v5`, `go-chi/cors`, `golang.org/x/sync`    | Render Free      |

## Prerequisites

- Node.js 24.x (pinned in `apps/web/package.json` `engines`; verified with v24.11.0) and
  npm (verified with 11.6.1)
- Go 1.26+ (verified with go1.27.0); `go.mod` requires Go 1.26 because
  `golang.org/x/sync v0.25.0` declares `go 1.26.0`. CI pins Go 1.26.x; Render's native
  Go runtime uses the latest stable Go 1.x.

## Local development

### 1. API (`apps/api`)

Run from `apps/api`. The API reads configuration from the process environment only; it
does not load `.env` files. Every variable has a safe default, so it starts with zero setup
in **demo mode** (no `CLOTHSY_API_KEY`).

```bash
cd apps/api
go mod download
go run .
```

Verify:

```bash
curl http://localhost:8080/healthz
# {"status":"ok","service":"fitproof-api","mode":"demo"}

curl http://localhost:8080/api/stats
# {"total_requests":0,"cache_hits":0,"live_runs":0,"demo_runs":0,"credits_used":0,
#  "credits_remaining":100,"avg_total_ms":0,"avg_upload_ms":0,"avg_generation_ms":0,
#  "avg_client_preflight_ms":0,"mode":"demo"}

curl -N -X POST http://localhost:8080/api/tryons/stream \
  -F "person_image=@person.jpg" \
  -F "garment_image=@garment.png" \
  -F "garment_title=Linen Summer Dress" \
  -F "consent=true" \
  -F "client_preflight_ms=120"
```

Optional overrides (example for bash):

```bash
export PORT=8080
export ALLOWED_ORIGIN=http://localhost:3000
export CLOTHSY_BASE_URL=https://api.clothsyai.fabricvton.com/api/v1
export CREDIT_BUDGET_CAP=100
# export CLOTHSY_API_KEY=...   # server-only; omit for demo mode
go run .
```

### 2. Web (`apps/web`)

Create `apps/web/.env.local` containing only the public API URL:

```bash
cd apps/web
printf 'NEXT_PUBLIC_API_URL=http://localhost:8080\n' > .env.local
npm install
npm run dev
```

Open http://localhost:3000. The status badge pings `GET ${NEXT_PUBLIC_API_URL}/healthz`
on page load and shows **Connected (demo)**, **Connected (live)**, or **Unreachable**.
Both photos are optimized in the browser before upload (JPEG/PNG only, longest edge
1536px, re-encoded through a canvas to strip EXIF and stay under 4 MB). Add a garment
title, confirm the 18+ consent checkbox, and generate: pipeline stages stream in live,
and in demo mode the result card explains that no live AI image was produced (no image or
URL is fabricated). Clicking Generate again on unchanged inputs exercises the server cache
(0 credits on a hit). `NEXT_PUBLIC_API_URL` is inlined at build time, so restart
`npm run dev` (or rebuild) after changing it.

### Checks

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and every push to
`main` (and on manual `workflow_dispatch`):

- **api** — `ubuntu-latest`, Go `1.26.x`, working directory `apps/api`: `gofmt -l .`
  (fails if any file is listed), `go vet ./...`, `go build ./...`,
  `go test -race -count=1 ./...`.
- **web** — `ubuntu-latest`, Node `24.x`, working directory `apps/web`: `npm ci`,
  `npx tsc --noEmit`, `npm run lint`, `npm run build` with
  `NEXT_PUBLIC_API_URL=http://localhost:8080`.

Local equivalents:

```bash
# API (from apps/api)
gofmt -l .               # must print nothing
go vet ./...
go build ./...
go test -count=1 ./...
go test -race -count=1 ./...   # needs Linux/macOS or a working C toolchain (as in CI)

# Web (from apps/web)
npm ci
npx tsc --noEmit
npm run lint
NEXT_PUBLIC_API_URL=http://localhost:8080 npm run build

# Standalone verification scripts + live readiness probe (from repo root)
node scripts/verify-all.mjs
node scripts/check-live.mjs
```

## Environment variables

See [`.env.example`](.env.example) for the documented template. No new variables have
been added since M002.1.

| Variable               | Read by     | Default                                          | Rules                                                        |
| ---------------------- | ----------- | ------------------------------------------------ | ------------------------------------------------------------ |
| `PORT`                 | `apps/api`  | `8080`                                           | Integer 1–65535                                              |
| `ALLOWED_ORIGIN`       | `apps/api`  | `http://localhost:3000`                          | Single explicit `http(s)` origin; no `*`, path, or credentials |
| `CLOTHSY_BASE_URL`     | `apps/api`  | `https://api.clothsyai.fabricvton.com/api/v1`    | Absolute `http(s)` URL                                       |
| `CLOTHSY_API_KEY`      | `apps/api`  | empty                                            | Optional; non-empty selects `"live"` mode (real Clothsy calls), empty selects `"demo"` |
| `CREDIT_BUDGET_CAP`    | `apps/api`  | `100`                                            | Integer > 0; maximum concurrent/unrefunded reservations      |
| `NEXT_PUBLIC_API_URL`  | `apps/web`  | none (unset → page shows "Unreachable")          | Public base URL of `apps/api`                                |
| `NEXT_PUBLIC_SITE_URL` | `apps/web`  | none (defaults to `http://localhost:3000`)       | Public origin for canonical URL, OG/Twitter image URLs,      |
|                        |             |                                                  | `robots.txt` sitemap, and `sitemap.xml`. Set on Vercel to    |
|                        |             |                                                  | your production origin (e.g. `https://<app>.vercel.app`).    |

`apps/api` fails fast at startup if any value is invalid. Validation errors never include
`CLOTHSY_API_KEY`, and the key is never logged.

## API surface (M002.1)

All responses set `Cache-Control: no-store`. CORS is locked to exactly `ALLOWED_ORIGIN`
(methods `GET, POST, OPTIONS`; headers `Accept, Authorization, Content-Type`; credentials
disabled). Requests from any other origin receive no `Access-Control-Allow-Origin` header.

### `GET /healthz`

Unchanged from M001.1: `200 OK`, `Content-Type: application/json; charset=utf-8`.

```json
{ "status": "ok", "service": "fitproof-api", "mode": "demo" }
```

`mode` is `"live"` only when `CLOTHSY_API_KEY` is non-empty (after trimming whitespace);
otherwise it is `"demo"`.

### `POST /api/tryons/stream`

Accepts `multipart/form-data` and responds with a Server-Sent Events stream
(`Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`,
`X-Accel-Buffering: no`).

#### Request fields

| Field                 | Type            | Rules                                                                 |
| --------------------- | --------------- | --------------------------------------------------------------------- |
| `person_image`        | file (required) | JPEG or PNG, max **4 MB**, detected by magic bytes (`http.DetectContentType`) |
| `garment_image`       | file (required) | JPEG or PNG, max **4 MB**, detected by magic bytes                    |
| `garment_title`       | text (required) | Trimmed; **3–120 characters** (Unicode runes); plain text, no control characters |
| `consent`             | text (required) | Must be exactly `"true"` (confirms the person is an adult who agreed) |
| `client_preflight_ms` | text (optional) | Non-negative base-10 integer; client-side image-prep telemetry        |

Hard limits: **4 MB per image**, **10 MB per request body**, 8 KB per text field. The body
is streamed through `http.MaxBytesReader` (10 MB) and each part through `io.LimitReader`
(4 MB + 1) before anything is buffered. Client-supplied filenames and part `Content-Type`
headers are ignored for type checking; spoofed `.jpg`/`image/jpeg` files with non-JPEG/PNG
bytes are rejected. Fields must be sent exactly once; unknown fields are rejected.

#### Validation errors (before SSE starts)

Any failure before the stream opens returns a typed JSON body with a `4xx` status:

```json
{ "error": "garment_title must be between 3 and 120 characters after trimming.", "code": "INVALID_TITLE" }
```

| HTTP | `code`                   | When                                                              |
| ---- | ------------------------ | ----------------------------------------------------------------- |
| 400  | `INVALID_MULTIPART`      | Body is not a valid multipart payload or contains no parts        |
| 400  | `MISSING_FIELD`          | `person_image`, `garment_image`, or `garment_title` is absent     |
| 400  | `INVALID_TITLE`          | Title fails length, UTF-8, or control-character rules             |
| 400  | `CONSENT_REQUIRED`       | `consent` is missing or not exactly `"true"`                      |
| 400  | `INVALID_PREFLIGHT`      | `client_preflight_ms` is not a non-negative integer               |
| 400  | `DUPLICATE_FIELD`        | A field was sent more than once                                   |
| 400  | `UNKNOWN_FIELD`          | A field other than the five documented ones was sent              |
| 400  | `FIELD_TOO_LARGE`        | A text field exceeds 8 KB                                         |
| 400  | `INVALID_IMAGE`          | An image field is not a file, is empty, or has no filename        |
| 413  | `IMAGE_TOO_LARGE`        | One image exceeds 4 MB                                            |
| 413  | `PAYLOAD_TOO_LARGE`      | The whole request body exceeds 10 MB                              |
| 415  | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type` is not `multipart/form-data`                       |
| 415  | `UNSUPPORTED_IMAGE_TYPE` | Sniffed bytes are not JPEG or PNG                                 |

Rejected requests never enter the pipeline: they consume no credit, touch no cache entry,
and are not counted in `/api/stats`.

#### SSE events

Each event is a single `data: <json>\n\n` frame. Every event carries `stage`, `elapsed_ms`,
and `message`. Stage order for a request that runs the full pipeline:

```
validated -> cache_check -> uploading -> queued -> polling (xN) -> complete
```

- A **cache hit** emits `validated -> cache_check -> complete` with `cache_hit: true`.
- A **coalesced follower** (identical request already in flight) emits
  `validated -> cache_check -> complete` with `credits_used: 0` and `cache_hit: false`.
- The upstream **leader** streams the live progress stages as they happen.
- Any failure after the stream opens ends with a single `error` event (no `complete`).

Progress event (`uploading` shown; `validated`, `cache_check`, `queued`, `polling` have the
same three fields):

```json
{ "stage": "uploading", "elapsed_ms": 214, "message": "Uploading person and garment images to Clothsy." }
```

Terminal `complete` event:

```json
{
  "stage": "complete",
  "elapsed_ms": 4380,
  "message": "Try-on completed.",
  "result_url": "https://.../result.jpg",
  "is_demo": false,
  "cache_hit": false,
  "credits_used": 1,
  "credits_remaining": 99,
  "timings_ms": { "total": 4380, "upload": 612, "generation": 3710, "client_preflight": 120 }
}
```

- `timings_ms.client_preflight` is present only when the request supplied
  `client_preflight_ms`; `upload` is 0 for cache hits and `generation` is 0 for cache hits.
- In **demo mode**, `is_demo` is `true`, `result_url` is `""` (no fake live result is ever
  claimed), and the message says the run was simulated. `timings_ms.upload` and
  `timings_ms.generation` reflect the short simulated delays.
- `result_url` is only ever populated with an absolute `http(s)` URL returned by Clothsy
  (valid for 24 hours upstream).

Terminal `error` event:

```json
{
  "stage": "error",
  "elapsed_ms": 92,
  "message": "Credit budget exhausted (mode: demo): all 1 credits are in use. Try again later or raise CREDIT_BUDGET_CAP.",
  "code": "CREDIT_BUDGET_EXHAUSTED",
  "mode": "demo",
  "credits_used": 0,
  "credits_remaining": 0
}
```

`mode` is present only on `CREDIT_BUDGET_EXHAUSTED`; on every error `credits_used` is `0`
(any reservation is refunded before the event is built).

| SSE `code`                                                                            | Meaning                                                                                   |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `CREDIT_BUDGET_EXHAUSTED`                                                             | All `CREDIT_BUDGET_CAP` credits are reserved. Carries `mode` (`"demo"` or `"live"`) and a hint in `message` |
| `REQUEST_CANCELLED`                                                                   | The shared upstream run was cancelled before finishing (credit refunded)                  |
| `INTERNAL_ERROR`                                                                      | Unexpected server-side failure (credit refunded)                                          |
| `TRYON_FAILED` / `TRYON_TIMEOUT`                                                      | Clothsy reported `status: "failed"`, or polling exceeded 60 seconds (credit refunded)     |
| `INVALID_API_KEY`, `INSUFFICIENT_CREDITS`, `RATE_LIMITED`, `UNAVAILABLE`, `NOT_FOUND`, `IMAGE_TOO_LARGE`, `UNSUPPORTED_IMAGE`, `PERSON_PHOTO_REJECTED`, `IMAGE_REJECTED`, `GARMENT_REJECTED`, ... | Clothsy's own stable error code, passed through with a sanitized message (credit refunded) |
| `UPSTREAM_UNREACHABLE`, `UPSTREAM_TIMEOUT`, `UPSTREAM_BAD_RESPONSE`, `UPSTREAM_ERROR` | Clothsy could not be reached, timed out, or returned an unexpected/invalid response (credit refunded) |

Upstream error messages are redacted (the API key is replaced with `[redacted]`), stripped
of control characters, and length-bounded before they reach an SSE event.

#### Pipeline semantics

1. **Validation** (above) runs first; failures return JSON 4xx.
2. **Cache lookup** by SHA-256:
   `sha256(personBytes + "|" + garmentBytes + "|" + strings.ToLower(strings.TrimSpace(title)))`,
   hex-encoded. The in-memory cache stores metadata only (`result_url`, `is_demo`,
   timestamp) — never image bytes — with a 30-minute TTL and at most 512 entries.
   A hit emits `cache_hit: true`, `credits_used: 0`, and works even when the credit budget
   is exhausted.
3. **Singleflight**: identical concurrent misses share one execution
   (`golang.org/x/sync/singleflight` keyed by the cache key). One upstream run, one credit.
   The leader re-checks the cache immediately before reserving a credit.
4. **Credit guard**: one credit is reserved atomically before any billable work; it is
   refunded automatically on upstream failure, timeout, or cancellation, and kept only
   when the run succeeds. Successful results store metadata in the cache (unless demo).
5. **Live mode** (`CLOTHSY_API_KEY` non-empty) talks to Clothsy server-side only, with
   `Authorization: Bearer <key>`:
   - `POST {CLOTHSY_BASE_URL}/images` — multipart field `file` for each image (201 → image id)
   - `POST {CLOTHSY_BASE_URL}/tryons` — JSON `{personImageId, garmentImageId, title, consent: true}`
     with a per-run `Idempotency-Key` (202 → try-on id)
   - `GET {CLOTHSY_BASE_URL}/tryons/{id}` — polled every **2 seconds**, up to **60 seconds**,
     until `status` is `success` (with `resultUrl`) or `failed`
   The API key is sent only in the `Authorization` header. It is never logged, never
   included in errors or SSE payloads, and image bytes are never logged.
6. **Demo mode** (`CLOTHSY_API_KEY` empty) runs the exact same validation, hashing, cache,
   singleflight, credit, and SSE stages with short simulated delays (≈180 ms upload,
   ≈120 ms queue, ≈350 ms poll) and never contacts Clothsy. Completed events always carry
   `is_demo: true` and an empty `result_url`.
7. **Cancellation**: client disconnects (`r.Context().Done()`) cancel the shared run,
   refund the reserved credit, and stop polling. SSE responses extend their own write
   deadline to 3 minutes; the per-request `ReadTimeout` is 30 seconds to allow slow
   multipart uploads.

### `GET /api/stats`

`200 OK`, `Content-Type: application/json; charset=utf-8`. Values are live, in-memory
aggregates for the current process; there is no persistence across restarts.

```json
{
  "total_requests": 12,
  "cache_hits": 5,
  "live_runs": 4,
  "demo_runs": 3,
  "credits_used": 7,
  "credits_remaining": 93,
  "avg_total_ms": 1840.2,
  "avg_upload_ms": 410.5,
  "avg_generation_ms": 1290.4,
  "avg_client_preflight_ms": 96.3,
  "mode": "live"
}
```

| Field                     | Meaning                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------- |
| `total_requests`          | Validated stream requests processed (cache hits, coalesced callers, runs, and failures)    |
| `cache_hits`              | Requests answered from the result cache                                                     |
| `live_runs` / `demo_runs` | Successful non-cached executions by mode (one per run, not per coalesced caller)            |
| `credits_used`            | Credits currently held / spent against the budget (reserved minus refunded)                 |
| `credits_remaining`       | `CREDIT_BUDGET_CAP - credits_used`                                                          |
| `avg_total_ms`            | Mean end-to-end latency of validated requests, rounded to one decimal                       |
| `avg_upload_ms`           | Mean upload phase duration for successful executed runs, rounded to one decimal             |
| `avg_generation_ms`       | Mean queued + polling phase duration for successful executed runs, rounded to one decimal   |
| `avg_client_preflight_ms` | Mean of supplied `client_preflight_ms` values, rounded to one decimal (extra telemetry)     |
| `mode`                    | `"live"` or `"demo"`                                                                        |

## Architecture boundaries

- **`apps/web` is a presentation client only.** It may call `apps/api` over HTTP and read
  `NEXT_PUBLIC_*` values. It must never hold or reference `CLOTHSY_API_KEY` or call
  Clothsy directly. Client-side pre-flight validation is UX only; `apps/api` re-validates
  everything.
- **`apps/api` owns all third-party integrations and secrets.** Clothsy requests, the
  credit budget cap, cache, singleflight, and telemetry live here. The browser never talks
  to Clothsy.
- **Server state is process-local for M002.1.** Cache, singleflight, credit guard, and
  stats are in-memory. Redis, a database, auth, and rate limiting are not present yet.
- **CORS is an explicit allowlist of one origin**, configured per environment
  (`http://localhost:3000` locally, the Vercel production URL in production).

## Privacy & security guarantees

- **No secrets in `apps/web`.** `CLOTHSY_API_KEY` is never referenced in `apps/web`,
  never given a `NEXT_PUBLIC_*` prefix, and never transmitted to the browser. It exists
  only as a server-side environment variable on `apps/api` (Render). The only
  `CLOTHSY_API_KEY` mention in `apps/web` is a documentation string at
  `apps/web/components/architecture-flow.tsx:25`.
- **Manual 18+ consent, never auto-checked.** The consent checkbox is always unchecked
  by default. Loading a sample (including Quick-Start Load Sample #1) never ticks it.
  The user must explicitly opt in; `apps/api` rejects any request with `consent != "true"`.
- **No fabricated results.** Demo mode returns `is_demo: true` with an empty
  `result_url` and never claims a live AI image was produced. Live mode only returns
  `result_url` values received from Clothsy.
- **No dangerous DOM APIs.** `apps/web` contains zero `dangerouslySetInnerHTML`,
  `window.alert`, or `window.confirm`. Strict TypeScript with zero bare `any`.
- **Cache stores metadata only.** The SHA-256 result cache holds `result_url`,
  `is_demo`, and timestamps — never image bytes. 30-minute TTL, max 512 entries.
- **Errors never leak keys.** Upstream error messages are redacted (API key replaced
  with `[redacted]`), stripped of control characters, and length-bounded before reaching
  any SSE event or HTTP response.

## Deployment

Targets: **API on Render Free** (native Go runtime, no Dockerfile) and **Web on Vercel
Hobby** (Next.js). No `vercel.json` is required: `apps/web` uses stock Next.js defaults,
and `apps/web/package.json` pins `"engines": { "node": "24.x" }` so Vercel and CI use the
same Node major.

Deploy in this order so each side knows the other's URL:

1. Deploy the API to Render (below) and note its public URL
   (`https://fitproof-api-dezq.onrender.com`).
2. Deploy the web app to Vercel (below) with `NEXT_PUBLIC_API_URL` set to that API URL.
3. Set `ALLOWED_ORIGIN` on Render to the exact Vercel production origin and redeploy.
4. Verify `/healthz` from the API and open the Vercel URL.
5. When the Clothsy API key arrives, run the live smoke test (below).

### API → Render (Free)

The repository root contains `render.yaml` (Blueprint). It declares one free web
service, `fitproof-api`:

| Setting | Value |
| --- | --- |
| Runtime | `go` (native Go) |
| Root directory | `apps/api` |
| Build command | `go build -o bin/api .` |
| Start command | `./bin/api` |
| Health check path | `/healthz` |
| Plan | `free` |
| Auto deploy | `true` |
| Env vars | `ALLOWED_ORIGIN` and `CLOTHSY_API_KEY` (`sync: false`), `CLOTHSY_BASE_URL` and `CREDIT_BUDGET_CAP` (preset values) |

**Option A — Blueprint (recommended):**

1. Push this repository to GitHub.
2. In the Render Dashboard choose **New + → Blueprint**, connect the repository, and
   pick the branch to deploy (`main` for production).
3. Render reads `render.yaml` and prompts for the two `sync: false` variables:
   - `ALLOWED_ORIGIN` — your Vercel production origin (exact `https://...` origin, no
     trailing slash or path; you can paste the expected Vercel URL before the first web
     deploy and update it afterwards).
   - `CLOTHSY_API_KEY` — leave blank for **demo mode**, or paste the real Clothsy key
     for **live mode**. It is stored as a secret and never exposed to the browser.
   `CLOTHSY_BASE_URL` (`https://api.clothsyai.fabricvton.com/api/v1`) and
   `CREDIT_BUDGET_CAP` (`100`) are preset in the Blueprint. Do not set `PORT`; Render
   injects it.
4. Apply the Blueprint and wait for the first deploy to pass its `/healthz` check.
5. Confirm: `curl https://fitproof-api-dezq.onrender.com/healthz` returns
   `{"status":"ok","service":"fitproof-api","mode":"demo"}` (or `"live"` once a key is
   set). To switch modes later, edit `CLOTHSY_API_KEY` in the service's **Environment**
   tab and save (Render redeploys).

**Option B — manual Web Service:** create a Web Service from the repo with Runtime
**Go**, Root Directory `apps/api`, Build Command `go build -o bin/api .`, Start Command
`./bin/api`, Health Check Path `/healthz`, Plan Free, and the same environment variables
(`ALLOWED_ORIGIN`, optional `CLOTHSY_API_KEY`, optional `CLOTHSY_BASE_URL` and
`CREDIT_BUDGET_CAP`).

**Go version:** `apps/api/go.mod` requires Go **1.26.0**. Render's native Go runtime
tracks the latest stable Go 1.x and cannot pin an exact minor version without a custom
Dockerfile; any current stable Go (≥ 1.26) satisfies `go.mod`. CI pins Go **1.26.x** to
guard the declared minimum.

Operational notes for Render Free: instances restart and sleep, which resets the in-memory
cache, stats, and credit usage. Run a single instance if cache hits, singleflight, and the
credit cap should be shared across all users; multi-instance deployments would need Redis
for cache/credits and a shared idempotency strategy.

### Web → Vercel (Hobby)

No `vercel.json` is needed; Next.js 16 is auto-detected. Step by step:

1. In Vercel choose **Add New → Project** and import this GitHub repository.
2. Set **Root Directory** to `apps/web` (important: the repo root is a monorepo).
3. Framework Preset: **Next.js** (default). Build Command `npm run build`, Install
   Command leave at the auto-detected default (`npm install`; `npm ci` also works with
   the committed `package-lock.json`), Output uses Next.js defaults. Node.js version:
   **24.x** (forced by `engines.node` in `apps/web/package.json`).
4. Under **Environment Variables**, add for Production (and Preview if you want preview
   deploys to work):
   - `NEXT_PUBLIC_API_URL=https://fitproof-api-dezq.onrender.com` — the public API
     base URL, with no trailing slash. It is inlined into the browser bundle at build
     time, so changing it requires a redeploy.
   - `NEXT_PUBLIC_SITE_URL=https://fitproof-studio.vercel.app` — the public web origin,
     no trailing slash. Used for canonical URL, OG/Twitter image URLs, `robots.txt`
     sitemap reference, and `sitemap.xml`. You can set this after the first deploy once
     you know the Vercel URL, then redeploy.
   Do **not** add `CLOTHSY_API_KEY` or any other secret to Vercel; the browser never
   talks to Clothsy.
5. Deploy. Vercel reports the production URL (for example
   `https://fitproof-studio.vercel.app`).
6. In Render → `fitproof-api` → **Environment**, set `ALLOWED_ORIGIN` to that exact
   production origin (for example `https://fitproof-studio.vercel.app`, no trailing
   slash or path) and save so the API redeploys. Without this, browser requests fail
   CORS.
7. Open the Vercel URL. The header badge should read **Connected · demo** or
   **Connected · live**.

Preview deployments get a different origin per deployment; CORS allows only one
`ALLOWED_ORIGIN`, so either test against the production origin or temporarily point
`ALLOWED_ORIGIN` at a preview origin.

## Standalone verification & live readiness

Three zero-dependency Node scripts verify the pure UI modules against the live source
without a browser (each compiles the TypeScript module with the project's own `tsc` into a
temp dir, then imports and asserts on it):

- **`node scripts/verify-qr.mjs`** — QR module: valid `#snapshot=` payloads produce a
  non-empty SVG path within version limits; oversized payloads return `null`.
- **`node scripts/verify-roi.mjs`** — ROI math: measured cache rate for 2+ runs (0.5 from
  10 hits / 20 runs); modeled fallback 0.35 below 2 runs; zero/boundary inputs produce no
  `NaN` or negative savings; `projectedReturnSavings.low <= mid <= high`.
- **`node scripts/verify-snapshot.mjs`** — snapshot schema: round-trip encode/decode
  preserves `winnerTitle` and `fitNotes`; legacy payloads without them decode cleanly;
  malformed/truncated/oversized `#snapshot=` strings return `null` without throwing;
  `encodeSnapshot` enforces the size cap.

Run all three in one command with a summary table:

```bash
node scripts/verify-all.mjs
# Script            | Status    | Output
# verify-qr         | PASS      | All QR verification checks passed.
# verify-roi        | PASS      | All ROI verification checks passed.
# verify-snapshot   | PASS      | All snapshot verification checks passed.
# Summary: 3 / 3 script(s) passed.
```

`node scripts/verify-all.mjs` exits non-zero if any script fails.

### Live health probe (1-second readiness check)

`node scripts/check-live.mjs` uses Node's built-in `fetch` to probe the canonical
production URLs and prints a crisp 2-line summary:

- **Web:** `https://fitproof-studio.vercel.app` must return HTTP 200 with non-empty HTML.
- **API:** `https://fitproof-api-dezq.onrender.com/healthz` must return HTTP 200; the script
  prints the JSON `status` and `mode`.

```bash
node scripts/check-live.mjs
# Web  https://fitproof-studio.vercel.app/ -> OK 200 (61,013 bytes HTML)
# API  https://fitproof-api-dezq.onrender.com/healthz -> OK 200 (status=ok, mode=demo — demo (CLOTHSY_API_KEY not set on Render))
```

It exits 0 only when both respond 200. `mode=demo` is the honest current state until
`CLOTHSY_API_KEY` is set on Render; once the key is active the same command prints
`mode=live`, so the flip can be verified in one second without opening a browser.

## Release verification

Run `scripts/verify-release.sh` from the repository root before any release. It is a
zero-dependency, one-command verifier (POSIX bash, `set -euo pipefail`) that runs:

- **apps/api:** `gofmt -l .` (must print nothing), `go vet ./...`, `go build ./...`,
  `go test -race -count=1 ./...` (race tests require Linux/macOS with a C toolchain;
  locally on Windows run `go test -count=1 ./...` without `-race`).
- **apps/web:** `npx tsc --noEmit`, `npm run lint`, `npm run build`
  (with `NEXT_PUBLIC_API_URL` set).
- **Security audit:** `CLOTHSY_API_KEY` only appears in the documentation string at
  `apps/web/components/architecture-flow.tsx:25`; zero `dangerouslySetInnerHTML`,
  `window.alert`, or `window.confirm`; strict TypeScript with zero bare `any`.

Example:

```bash
bash scripts/verify-release.sh
```

### Live verification with Clothsy (release checklist)

Once the Clothsy API key is available:

1. **Set the server-only key.** Render → `fitproof-api` → **Environment** →
   `CLOTHSY_API_KEY` = the real key (keep `CLOTHSY_BASE_URL` at
   `https://api.clothsyai.fabricvton.com/api/v1`), then save/redeploy. Never put the key
   in `apps/web`, Vercel, `.env.example`, a shell script, or git.
2. **Confirm live mode.** Run `node scripts/check-live.mjs` (or
   `curl https://fitproof-api-dezq.onrender.com/healthz`): the API line must report
   `mode=live` (only the mode is shown, never the key). Re-run it to verify the switch
   from `demo` to `live` in one second.
3. **Run the live smoke test** from the repository root. It sends raw images (the
   browser pre-flight optimizer is not involved), posts with `consent=true` to
   `${API_URL}/api/tryons/stream`, prints each SSE stage as it arrives plus terminal
   telemetry, and exits non-zero on any failure:

   ```bash
   API_URL=https://fitproof-api-dezq.onrender.com \
   PERSON_IMG=/absolute/path/to/person.jpg \
   GARMENT_IMG=/absolute/path/to/garment.png \
   TITLE="Live smoke test linen midi dress" \
   bash scripts/live-smoke.sh
   ```

   Optional variables: `CLIENT_PREFLIGHT_MS=<non-negative integer>` (telemetry),
   `TIMEOUT_SECONDS=180`, `ALLOW_DEMO=1` (accept a demo completion). On Windows, run
   the same command from Git Bash, or set the variables in PowerShell with
   `$env:API_URL=...` etc. before calling `bash scripts/live-smoke.sh`.

   What success looks like: stages `validated → cache_check → uploading → queued →
   polling … → complete`, then `== COMPLETE ==` with `is_demo: false`, a non-empty
   `result_url`, `credits_used: 1`, and `LIVE TRY-ON OK` (exit 0). A repeated identical
   request within the process's 30-minute cache window prints `cache_hit: true` and
   `credits_used: 0`.

   Exit codes: `0` live success (or demo when `ALLOW_DEMO=1`), `2` SSE error event,
   `3` API completed in demo mode (`CLOTHSY_API_KEY` not active), `4` stream ended
   without a terminal event, `5` HTTP/transport/protocol failure, `64` usage/input
   error. The script never reads or sends `CLOTHSY_API_KEY`.
4. **Check telemetry.** `curl https://fitproof-api-dezq.onrender.com/api/stats`
   should show `live_runs` incremented, `demo_runs` unchanged, `credits_used: 1` (or
   `0` for a cache hit), and `mode: "live"`.
5. **Check the studio.** Open the Vercel URL in a browser, upload the same photos, build
   or type a title, tick the 18+ consent box, and click Generate. The result panel
   should show the `AI-generated preview` badge, the before/after slider, and a result
   image served from Clothsy's `result_url`.
6. **If something fails**, the script and UI print the stable error code and sanitized
   message (for example `INVALID_API_KEY`, `INSUFFICIENT_CREDITS`, `TRYON_FAILED`,
   `UPSTREAM_UNREACHABLE`). Failed runs refund their reserved credit.

Keep test photos outside the repository (for example in `~/Pictures` or `%TEMP%`) and
never commit personal images. Live runs spend real Clothsy credits; the server-side
`CREDIT_BUDGET_CAP` (default `100`) caps unrefunded/spent credits per API process, and
restarting the service resets it.

## Quality intelligence & session history (M006.1)

### Pre-flight Quality Signals (advisory only)

After each image is decoded and optimized in the browser, `apps/web/lib/preflight.ts`
computes deterministic diagnostics from canvas pixels on a grayscale analysis thumbnail
whose longest edge is 256 px:

- **Brightness** — mean Rec. 709 luminance (`0–255`). Warns `Too dark` below **45** and
  `Blown out` above **220**; otherwise shows `Well-lit`.
- **Blur / sharpness** — variance of the 4-neighbour Laplacian on the grayscale
  thumbnail. Warns `Blurry` below **12**; otherwise shows `Sharp`.
- **Framing** — original aspect ratio (width / height after EXIF orientation). Warns
  `Check framing` outside **0.4–2.0** (extreme tall/wide crops unsuitable for
  upper/full-body try-on).

The compact **Quality Signals** strip inside each upload card shows `Sharp` + `Well-lit`
when clean, or specific actionable warnings, alongside the raw brightness/detail/ratio
numbers. Diagnostics are strictly advisory: uploads and generation are never blocked, and
a pixel-analysis failure yields no signals rather than an error.

### Session Run History, A/B comparison & telemetry export

Completed runs (not failures or cancels) are appended to an in-memory + `localStorage`
history capped at the **20** most recent runs (`fitproof.runHistory.v1`). Each entry
stores metadata only: `id`, `timestamp`, `garmentTitle`, `mode` (`demo` | `live`),
`cacheHit`, `creditsUsed`, `resultUrl`, `timingsMs`, and `preflightSavings`
(original/optimized/saved bytes across both photos). No image bytes or base64 photos are
ever stored. Loaded JSON is validated by runtime type guards; corrupt storage falls back
to an empty history, and `resultUrl` is validated through `safeHttpUrl` before it is
stored or rendered.

- **A/B Comparison** — selecting any two runs opens a drawer showing the title diff,
  latency delta (`B - A` in ms), credits used for both runs, and side-by-side result
  images when a live `resultUrl` is present. Demo runs without a live image show an
  honest placeholder (nothing fabricated). `Escape` or **Close** dismisses the drawer.
- **Export JSON / Export Markdown** — downloads a benchmark report from the Run History
  area that labels every run's source as `demo`, `live`, or `cache_hit` (cache hits take
  precedence and also carry `mode`), preserves missing values as `null` / `n/a`, and
  never estimates missing data. Downloads use a temporary Blob URL that is revoked
  immediately after the click. **Clear history** asks for an inline 2-step confirmation
  (`Clear history` → `Confirm clear` / `Cancel`, auto-cancelling after 4 s) before removing
  the stored entries.

### Cold-start status badge

`BackendStatus` pings `GET /healthz`. If no response arrives within **2.5 s**, the badge
transitions from `Checking…` to the honest `Waking API (free tier can take ~30–50 s)…`
state and ticks elapsed seconds (up to a 60 s request timeout) so Render free-instance
cold starts are visible instead of looking hung. On failure the header shows an inline
**Retry connection** button and an offline hint when `navigator.onLine` is false. See
M013.1 below.

## Accuracy polish (M007.1)

### Title presets and Title Quality Score

`apps/web/lib/title.ts` defines five compact presets — **Oversized Coat**, **Fitted Tee**,
**Midi Dress**, **Heavyweight Hoodie**, and **Denim Jacket** — each populating all four
guided fields (color, fabric/material, cut/fit, garment type) and assembling the title
in one click. Every field remains editable afterwards.

`scoreTitleQuality` deterministically checks four signals in the title text: garment
category (30 points), color (20), material/fabric (25), and cut/fit (25). Scores of
**85–100** are **Strong**, **50–84** are **Good**, and **0–49** are **Vague — add detail**.
Titles made only of generic words (`shirt`, `top`, `photo`, `test`, etc.) are capped at 20
and show an explicit generic-title warning. The score is advisory only: it never disables
or blocks Generate; the server's 3–120 plain-text character rule still governs submission.

### Derived session metrics and exports

Both the API telemetry strip (`stats-strip.tsx`) and Run History (`run-history.tsx`) derive
two honest session metrics from recorded runs only, via `lib/session-metrics.ts`:

- **Cache speedup** — average non-cached total ms ÷ average `cache_hit` total ms, displayed
  like `42× faster`. It shows `—` when there is fewer than 1 cold run and 1 cache hit (or
  no measurable cache time).
- **Credits saved** — the number of `cache_hit` runs, labeled as saved upstream calls.

The JSON telemetry export includes a `sessionMetrics` object (`cacheSpeedupFactor`,
`cacheSpeedupLabel`, `creditsSaved`, `creditsSavedNote`, `coldRuns`, `cacheHits`,
`avgColdTotalMs`, `avgCacheHitTotalMs`), and the Markdown export includes both metrics in a
**Derived session metrics** section. Missing values remain `null` / `n/a`; nothing is
estimated.

### 24-hour result expiry and Save / Open Result

For live results whose `result_url` passes `safeHttpUrl`, the result panel shows
`Link expires ~24 h after generation` with a live countdown derived from the run's recorded
completion timestamp and an explicit expired state after 24 hours. **Save / Open Result**
fetches the validated result URL and downloads it as a Blob when same-origin or CORS
allows (the temporary Blob URL is revoked immediately after the click). If the fetch is
blocked or fails, it falls back to opening the verified URL in a new tab with
`rel="noopener noreferrer"` and says so in the status line. The existing direct
**Open full result ↗** link remains available.

## Built-in judge sample gallery (M008.1)

`apps/web/components/sample-gallery.tsx` renders three compact, clearly labeled
**Sample pairs (for quick testing)** cards above the upload fields inside the Inputs panel:
**Camel Oversized Coat**, **White Fitted Tee**, and **Black Midi Dress**. The section is
explicitly labeled as local generated fixtures, not live user photos.

Each card fetches its local pair from `apps/web/public/samples/` (`person-N.png` +
`garment-N.png`) as `File` objects and passes both through the exact same
`optimizeImage` pre-flight path as uploaded photos. The normal UploadCards therefore show
real original → optimized bytes, `EXIF stripped · Ready`, dimensions, timing, and Quality
Signals. The matching title preset is populated with guided fields and scores
**Strong 100/100**. Loading a pair clears consent through the normal person-photo handler
and never auto-checks the 18+ consent box; the gallery reminds the user to tick it before
running. From there the full pipeline (pre-flight → quality signals → SSE telemetry →
cache hit → A/B comparison) works in seconds.

The six sample PNGs are original, programmatically generated geometric illustrations
(flat studio mannequin silhouettes and hanging garment flat-lays): no real people's faces,
personal photos, third-party copyrighted images, logos, or trademarks. Each file is well
under 200 KB at 640×800 with valid PNG magic bytes.

## Judge DX polish (M010.1)

### Whitelisted deep links and Copy link

- `/?sample=<id>` accepts only the three static sample IDs (`camel-oversized-coat`,
  `white-fitted-tee`, `black-midi-dress`). A valid ID auto-loads that local pair through
  the same `optimizeImage` pre-flight path and applies its matching title preset.
- `/?preset=<id>` accepts only the five static `TITLE_PRESETS` IDs (`oversized-coat`,
  `fitted-tee`, `midi-dress`, `heavyweight-hoodie`, `denim-jacket`) and pre-populates the
  guided title fields.
- Every query value is checked against those static arrays; unknown values are silently
  ignored and never rendered, persisted, or passed to `fetch`. Deep links never auto-check
  the 18+ consent box.
- The **Copy link** button in the Sample Gallery header copies the current origin +
  `?sample=<activeId>` (when a sample pair is active) or `?preset=<activeId>` (when a
  preset is active) via `navigator.clipboard.writeText`, with a brief **Copied ✓** state.
- When both `?sample=` and `?preset=` are supplied, the valid sample pair takes precedence
  and applies its matching preset.

### Printable HTML benchmark report

`buildTelemetryHtml` in `apps/web/lib/telemetry-export.ts` generates a self-contained
`text/html;charset=utf-8` report: inline CSS matching the dark-ink / paper / acid-lime
editorial aesthetic, zero external fonts, scripts, or stylesheets, session metrics summary
(cold runs, cache hits, credits saved, cache speedup), summary by source, the full runs
table, and an explicit honest disclaimer distinguishing `demo`, `live`, and `cache_hit`.
Every dynamic string is escaped through `escapeHtml` (`&`, `<`, `>`, `"`, `'`), and every
result URL is validated through `safeHttpUrl` before rendering. **Export HTML** sits next
to Export JSON and Export Markdown in Run History; the Blob URL is revoked immediately
after the download click.

### Keyboard shortcut

`Ctrl+Enter` / `Cmd+Enter` triggers Generate only when both images are ready, the title is
valid, 18+ consent is checked, and no run is in flight. A subtle
`Shortcut: Ctrl+Enter / ⌘+Enter` hint sits beside the Generate button.

## Benchmarking & audit polish (M011.1)

### Demo-only 3-pass benchmark runner

- **Run 3× Benchmark** in Run History runs 1 cold try-on followed by 2 repeat try-ons
  sequentially through the same SSE pipeline, pre-flight optimizer, and Run History as a
  manual run. In demo mode it never calls Clothsy and spends 0 live credits.
- The button is enabled only when the API reports `mode: "demo"`, both photos are ready,
  the garment title is valid, 18+ consent is manually checked, and no run is in flight.
  In live mode it is rendered explicitly disabled as **Demo mode only**; unknown mode also
  keeps it disabled.
- Defense in depth: the click handler re-checks the live API mode ref, React consent state,
  the real DOM consent checkbox (`input[type="checkbox"][data-consent="true"]`), and input
  validity before every pass — a mutated DOM checkbox or tampered state cannot start a
  benchmark.
- Derived metrics after any recorded runs: **P50** and **P95** total latency using the
  nearest-rank percentile (no interpolation or estimation), cold vs cache-hit average
  latency, cache speedup factor, credits saved, and pre-flight bytes saved. A 0 ms
  cache-hit average leaves the speedup `n/a` / `—` rather than fabricating a multiplier.

### Telemetry exports

JSON, Markdown, and HTML reports now include `p50TotalMs`, `p95TotalMs`, cold vs cache-hit
average latency, speedup factor, and pre-flight byte savings (per run and session total).
All dynamic values are escaped (`escapeHtml`) and every result URL passes `safeHttpUrl`.

### Before/After slider accessibility & audit fixes

- `BeforeAfterSlider` is a focusable slider with `role="slider"`, `aria-valuemin/max/now`,
  and `aria-valuetext`: `ArrowLeft`/`ArrowRight` (and Up/Down) move 2% per press, `Shift`
  moves 10%, `Home`/`End` jump to 0/100, and pointer dragging uses pointer capture.
  Keyboard focus shows a visible 2px offset focus ring.
- Audit fixes: SSE reader no longer cancels on terminal events (eliminating spurious
  `net::ERR_ABORTED`), StatsStrip ignores superseded `/api/stats` responses without
  aborting them, StatCell values wrap safely on narrow screens, and upload drop zones show
  a clear focus-within ring.

## Visual telemetry (M012.1)

### Pipeline latency waterfall

- `LatencyWaterfall` is a zero-dependency, pure CSS horizontal stacked bar (no chart
  libraries) rendered from the exact recorded `timings_ms` values: Pre-flight
  (`client_preflight`, client clock), Upload, Generation, and Total (server clock).
  It appears in the active result panel and as two side-by-side charts (Run A / Run B)
  in the Run History A/B comparison drawer.
- Because pre-flight is measured on the client clock and `total` is server elapsed time
  (it may be smaller than `client_preflight` or include validation/cache-check overhead),
  Pre-flight and server time are drawn as separate rows sharing one time axis scaled to the
  largest recorded duration. The server row stacks Upload + Generation + any remaining
  server overhead so its segments always sum to the recorded total.
- Missing pre-flight renders `n/a` with no bar. A 0 ms cache hit (Upload 0, Generation 0,
  Total 0) renders empty server bars and an explicit "0 ms cache hit" note — the shared
  scale never divides by zero, so no `NaN`/`Infinity` can appear.

### Keyboard shortcuts dialog

- A subtle `?` button in the header (and pressing `?` anywhere outside a form field)
  opens an accessible shortcuts dialog (`role="dialog"`, `aria-modal`, labelled title)
  listing: `Ctrl/Cmd + Enter` to run a valid try-on with 18+ consent checked, `←`/`→`
  (Shift for ±10%, Home/End) on the comparison slider, `Escape` to close the A/B drawer
  or dialog, and `?` to toggle the dialog.
- Opening moves focus to the Close button and traps Tab/Shift+Tab inside the dialog;
  closing (Escape, backdrop click, Close, or `?`) restores focus to the previous trigger.
  The `?` shortcut is ignored while typing in an input, textarea, select, or
  contenteditable field.

### Copy Judge Summary

- **Copy summary** sits beside Export JSON / Markdown / HTML in Run History and writes a
  concise Markdown table of session metrics to the clipboard via
  `navigator.clipboard.writeText`: runs, cold runs, cache hits, P50/P95 total latency
  (nearest-rank), cache speedup, credits saved, and pre-flight byte savings. It flashes
  `Copied ✓` for 2 seconds, or reports **Copy failed** honestly if the Clipboard API is
  unavailable. Unmeasurable values stay `n/a`; no secrets or image bytes are included.

## Resilience & privacy (M013.1)

### Cold-start friendly status and stats

- `BackendStatus` keeps the badge at `Checking…` for the first 2.5 s, then switches to
  `Waking API (free tier can take ~30–50 s)…` with elapsed seconds and a helper note while
  the request stays open (60 s timeout). Once `/healthz` answers it renders the unchanged
  `Connected · demo` / `Connected · live` badge.
- A failed or timed-out health check shows an inline **Retry connection** button in the
  header (plus a `You appear to be offline…` hint whenever `navigator.onLine` is false),
  and retrying re-runs the check cleanly.
- `StatsStrip` applies the same slow-wake treatment to `GET /api/stats`: after 2.5 s it
  shows a `Waking API (free tier can take ~30–50 s)…` card, and a failed initial load
  renders an inline **Retry stats** button.

### Client-side Privacy Proof strip

- A compact zero-dependency strip inside the Inputs panel reports actual browser behavior
  for the current inputs: `EXIF metadata: Stripped locally` once both photos have passed
  `optimizeImage` (otherwise `Pending upload`), `Browser retention: In-memory only (never
  written to localStorage)`, and `Network key: API key stays on server (never bundled in
  apps/web)`.

### Reset studio and Clear history

- **Reset studio** in the Inputs panel cancels any run in flight, clears both photos, the
  title/preset/sample selection, the active result/error and benchmark state, and unchecks
  18+ consent (it never auto-checks it). Run history is kept.
- **Clear history** uses an inline 2-step confirmation: `Clear history` arms `Confirm clear`
  and `Cancel`, auto-cancels after 4 s, and never calls `window.confirm`.

## Lookbook card, walkthrough & title breakdown (M014.1)

### Guided judge walkthrough

- A compact, non-blocking 3-step strip near the top of the Studio tracks live app state:
  **Load a sample pair** (both photos ready), **Confirm 18+ consent** (only once the user
  manually ticks it — never auto-checked), and **Run & inspect telemetry** (at least one
  completed run in history). Each step shows a ✓/○ marker plus accessible state text.
- **Dismiss** hides the strip and persists under the single localStorage key
  `fitproof_walkthrough_dismissed_v1`. A subtle **Restart tour** button in the footer brings
  it back and clears the key.

### Save Lookbook Card (PNG)

- Completed results expose **Save card (PNG)**, which draws a 1200×630 editorial card with
  the native Canvas 2D API (system font stacks only): garment title, Title Quality Score,
  honest source badge (`DEMO MODE` / `LIVE` / `CACHE HIT`), total latency in ms, pre-flight
  savings in KB and %, and a UTC timestamp. Dynamic text is control-character-stripped and
  truncated; Canvas `fillText` never interprets HTML.
- The result image is loaded with `crossOrigin="anonymous"` and embedded only when it can
  be drawn without tainting the canvas. If CORS blocks it or the image fails to load, the
  card is re-rendered as a clean text-and-metrics card with an honest note — no
  `SecurityError`. Export uses `canvas.toBlob` → temporary Object URL → click → immediate
  `URL.revokeObjectURL` via the shared download helper.

### Title Score Breakdown

- Directly below the Title Quality Score, four compact pills — **Color**, **Fabric**,
  **Cut**, **Garment** — reflect the live parsed/populated fields from `lib/title.ts`.
  Each pill pairs ✓ (present) or ○ (missing) with an `aria-label` and title, so color is
  never the only indicator.

## Security notes

- `CLOTHSY_API_KEY` is server-only: it is read only in `apps/api`, has no `NEXT_PUBLIC_`
  counterpart, and is never logged, returned by `/healthz` or `/api/stats`, or included in
  JSON/SSE errors. The Clothsy client redacts it from upstream messages and never logs.
- Image bytes are validated in memory, sent only to Clothsy in live mode, and never
  logged or stored in the cache.
- Uploads are size-bounded before buffering (4 MB per image, 10 MB per request) and
  content-sniffed; client filenames and MIME headers are not trusted.
- `result_url` values are accepted only as absolute `http(s)` URLs with a host.
- `.gitignore` ignores `.env` and `.env.*` except `.env.example`. Never commit real
  credentials.
- CORS uses one explicit origin with `AllowCredentials: false`; `*` is rejected by config
  validation.
- `scripts/live-smoke.sh` reads the API URL and local image paths from environment
  variables only. It never reads or sends `CLOTHSY_API_KEY`, and no fixtures are
  committed; keep personal test photos outside the repository.
- `.github/workflows/ci.yml` uses only the default `GITHUB_TOKEN` with `contents: read`
  and references no secrets. CI uses a dummy `NEXT_PUBLIC_API_URL=http://localhost:8080`
  at build time only.
- Run history stores metadata only in `localStorage` — never image bytes, base64 photos,
  or API keys. Every stored entry is runtime-validated on load (corrupt JSON → empty
  history), non-`http(s)` result URLs are rejected, and rendering re-checks URLs with
  `safeHttpUrl`. Telemetry exports contain the same metadata and are generated locally in
  the browser; no export is uploaded anywhere.
- Result downloads fetch only URLs that already passed `safeHttpUrl`; Blob URLs are revoked
  immediately after the download click, and the CORS fallback opens the verified URL in a
  new tab with `rel="noopener noreferrer"`.
- `apps/web/AGENTS.md` is generated by `next dev` agent tooling and is gitignored.
- Judge sample assets in `apps/web/public/samples/` are original programmatically generated
  mannequin and garment illustrations — no personal photos, faces, logos, or trademarked
  material. Sample loading reuses the normal person-photo handler, so 18+ consent is always
  cleared and never checked automatically.

## Scope of M002.1

Included: strict multipart validation, SHA-256 cache abstraction + in-memory cache,
singleflight coalescing, atomic credit guard with refunds, Clothsy REST client
(upload, create, poll with typed errors and cancellation), demo-mode fallback, SSE
`POST /api/tryons/stream`, `GET /api/stats`, unit/integration tests, docs.

Not included yet: Redis/distributed cache, database persistence,
authentication/authorization, request rate limiting, OCR/face checks, multi-instance
credit accounting, or background retry queues.

Known limitations: server state is per-process; a live try-on that times out after 60s is
refunded in the local budget even though Clothsy may still finish it and charge the
upstream account; when the upstream leader disconnects, coalesced followers receive
`REQUEST_CANCELLED`.
