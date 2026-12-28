# FitProof Studio — Devpost Submission

**Track:** Try-On Commerce — HackTheFashion Global'26  
**Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git  
**Demo:** Live at https://fitproof-studio.vercel.app / API at https://fitproof-api-dezq.onrender.com

---

## Judge Elevator Pitch

> **Problem:** apparel shoppers return garments because fit is guesswork, and most try-on demos either fake results or leak API keys.
> **Architecture:** a Go SSE gateway (`POST /api/tryons/stream`) with a SHA-256 result cache (0 ms, 0 credits on hits), singleflight coalescing, and an atomic credit guard — paired with a privacy-first Next.js studio that strips EXIF in the browser and requires manual 18+ consent.
> **Commerce ROI:** faster repeat try-ons and zero-credit cache hits translate directly into measurable return-rate savings, exported in one click from the Merchant ROI Drawer.

---

## One-line pitch

FitProof Studio is a privacy-first virtual try-on studio: upload a photo of yourself and a garment, choose a size preset, and see an AI-generated fit preview — all with manual 18+ consent, server-side secrets, and zero fabricated results.

---

## What it does

FitProof Studio lets shoppers validate fit before buying:

1. **Upload** a person photo and a garment image (JPEG/PNG, ≤4 MB each).
2. **Pre-flight** in the browser: resize to a 1536 px longest edge, re-encode through a canvas to strip EXIF, and report byte savings.
3. **Choose** a garment title preset or write your own; an advisory Title Quality Score (0–100) flags generic titles.
4. **Consent** — an explicit 18+ checkbox that is never auto-checked; the API rejects any request without `consent=true`.
5. **Generate** — watch a live SSE pipeline stream: `validated → cache_check → uploading → queued → polling → complete`.
6. **Review** the honest result card (demo mode simulates, live mode returns a real Clothsy result URL), before/after slider, and contact sheet.
7. **Share** a read-only `#snapshot=` link of any studio state.

---

## Key features (verified in M001–M041)

| Feature | What it does |
|---|---|
| **Go SSE Gateway + SHA-256 Result Cache** | `apps/api` streams pipeline progress over Server-Sent Events at `POST /api/tryons/stream`; results cached by content hash (30-minute TTL, max 512 entries), cache hits cost 0 credits. |
| **Smart JPEG/PNG Pre-Flight** | Browser-side resize/re-encode/EXIF strip (longest edge 1536 px, ≤4 MB) plus advisory quality diagnostics (brightness, blur, framing). |
| **Editorial Showcase Mode (S / N)** | Keyboard-driven showcase: `S` opens the editorial presentation, `N` cycles garments, Presenter Notes cue states (no run → cold run complete → cache hit → Contact Sheet & Snapshot). |
| **Lookbook Contact Sheet PNG** | One-click printable contact sheet of all try-on results for side-by-side comparison. |
| **Read-Only `#snapshot=` Links** | URL-synchronized studio state; shareable read-only snapshots restore both studio configuration and Compare Strip verdicts (Top Pick + fit notes, M035.1), with legacy payloads remaining valid. |
| **Before/After Slider** | Draggable split comparison between the original photo and the generated fit preview, keyboard-accessible divider. |
| **Compare Strip** | Side-by-side comparison of session results with per-entry metrics; supports marking a **Top Pick** and attaching one-line **fit notes** (M034.1 / M035.1). |
| **1080×1080 Verdict PNG** | One-click export of an editorial 1080×1080 decision card summarizing the Top Pick and fit notes (M036.1). |
| **QR Handoff** | Dependency-free QR code rendered from the current `#snapshot=` URL so a judge can scan and open the read-only view on a phone (M037.1). |
| **Native Web Share** | One-tap share of the Verdict PNG + brief text via the Web Share API, with copy/download fallback (M037.1). |
| **Proof Audit Badge** | Honest audit badge confirming EXIF was stripped from the uploaded image before generation (M038.1). |
| **Merchant ROI Drawer** | Live-telemetry ROI calculator (measured cache-hit rate once 2+ runs exist, clearly labeled 0.35 modeled fallback otherwise) with Copy ROI brief and **Download .md** export (M039.1 / M040.1). |
| **Command Palette (Ctrl/Cmd+K)** | Global palette to jump to samples, presets, and actions, including the Merchant ROI Calculator. |
| **Cold-Start Timer UX ("Waking API… Ns")** | Honest incrementing elapsed counter on slow `/healthz` with a manual "Retry now" button — no page reload. |
| **Built-in next/og 1200×630 Social Cards** | `ImageResponse`-rendered OG/Twitter images with bundled font and CSS artwork; zero external font/image fetches. |
| **Error Boundaries + Safe Storage** | React error boundaries contain render failures; localStorage persistence with corruption recovery. |

---

## Architecture summary

```
Browser (apps/web, Next.js 16, Vercel)
   │  NEXT_PUBLIC_API_URL only
   ▼
API (apps/api, Go 1.26.x, Render Free)
   │  CLOTHSY_API_KEY (server-only)
   ▼
Clothsy API (live mode only)
```

- **`apps/web`** is a presentation client only. It calls `apps/api` over HTTP and reads `NEXT_PUBLIC_*` values. It never holds or references `CLOTHSY_API_KEY` and never calls Clothsy directly.
- **`apps/api`** owns all third-party integrations and secrets: Clothsy requests, credit budget cap, SHA-256 cache, singleflight request coalescing, and in-memory telemetry.
- **CORS** is locked to exactly one `ALLOWED_ORIGIN` (localhost in dev, the Vercel production URL in production).
- **Server state** is process-local (cache, singleflight, credit guard, stats are in-memory; no Redis/database/auth yet).

---

## Privacy & security guarantees

- **Manual 18+ consent, never auto-checked.** The consent checkbox is unchecked by default; loading a sample never ticks it. `apps/api` rejects any request where `consent != "true"`.
- **Server-side-only `CLOTHSY_API_KEY`.** Never given a `NEXT_PUBLIC_*` prefix, never referenced in `apps/web`, never logged, never returned in errors. Upstream error messages are redacted (API key replaced with `[redacted]`).
- **No fabricated results.** Demo mode returns `is_demo: true` with an empty `result_url` and never claims a live AI image was produced.
- **No dangerous DOM APIs.** `apps/web` contains zero `dangerouslySetInnerHTML`, `window.alert`, or `window.confirm`; strict TypeScript with zero bare `any`.
- **Cache stores metadata only** — `result_url`, `is_demo`, and timestamps; never image bytes.

---

## Tech stack

| Layer | Tech | Host |
|---|---|---|
| Web | Next.js 16 (App Router), TypeScript, Tailwind CSS 4 | Vercel Hobby |
| API | Go 1.26.x, `go-chi/chi/v5`, `go-chi/cors`, `golang.org/x/sync` | Render Free |

---

## Links

- **Live demo (Vercel):** https://fitproof-studio.vercel.app
- **API health check:** https://fitproof-api-dezq.onrender.com/healthz
- **Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git
- **Devpost submission:** [placeholder]

## Measured Production Verification

> ### [SWAP AFTER LIVE FLIP]
>
> Once `CLOTHSY_API_KEY` is set on Render (`docs/RELEASE_CHECKLIST.md` §1), run
> `node scripts/check-live.mjs` and `bash scripts/live-smoke.sh` (without `ALLOW_DEMO=1`),
> then replace the `<...>` placeholders below with the real `is_demo: false` numbers
> before hitting Submit:
>
> - `node scripts/check-live.mjs` → API line reports **`mode=live`**
> - **Cold run (live):** `is_demo: false`, `cache_hit: false`, non-empty `result_url`,
>   `credits_used: 1`, `timings_ms.total: <cold_ms>`, `upload: <upload_ms>`,
>   `generation: <generation_ms>`
> - **Cache-hit repeat (live, identical inputs):** `cache_hit: true`,
>   `credits_used: 0`, `timings_ms.total: <cache_hit_ms>`
> - **`/api/stats` (live):** `mode: "live"`, `live_runs: 1`, `cache_hits: 1`,
>   `credits_used: 1`
> - Replace the `[placeholder]` Devpost submission link under **Links** once published.
>
> Until then, the verified measurements below are honestly from **demo mode**
> (`is_demo: true`, empty `result_url`).

Verified on 2026-12-26 against the live Render + Vercel deployment (API in demo mode; `CLOTHSY_API_KEY` not yet active):

- `GET https://fitproof-api-dezq.onrender.com/healthz` → HTTP 200
  `{"status":"ok","service":"fitproof-api","mode":"demo"}`
- `GET https://fitproof-studio.vercel.app/opengraph-image` and `/twitter-image` → HTTP 200 `image/png`, 1200×630, 63,337 bytes each
- `<link rel="canonical" href="https://fitproof-studio.vercel.app"/>` and `og:url` = `https://fitproof-studio.vercel.app`; `og:image` = `https://fitproof-studio.vercel.app/opengraph-image?...`; `twitter:card` = `summary_large_image`; `twitter:image` = `https://fitproof-studio.vercel.app/twitter-image?...`
- `/robots.txt` → `Sitemap: https://fitproof-studio.vercel.app/sitemap.xml`; `/sitemap.xml` → `<loc>https://fitproof-studio.vercel.app/</loc>`
- CORS: `access-control-allow-origin: https://fitproof-studio.vercel.app` on `/healthz`
- `bash scripts/live-smoke.sh` (demo mode, `ALLOW_DEMO=1`):
  - Cold run: `cache_hit: false`, `timings_ms.total: 906`, `upload: 180`, `generation: 471`, `credits_used: 1`, `is_demo: true`, empty `result_url`
  - Identical repeat: `cache_hit: true`, `timings_ms.total: 0`, `credits_used: 0`
- `/api/stats` after both runs: `{"total_requests":2,"cache_hits":1,"live_runs":0,"demo_runs":1,"credits_used":1,"credits_remaining":99,"avg_total_ms":453,"avg_upload_ms":180,"avg_generation_ms":471,"avg_client_preflight_ms":0,"mode":"demo"}`

> Live Clothsy mode has not been verified yet: `CLOTHSY_API_KEY` is blank on Render. Replace the Devpost submission link placeholder when published, and rerun `bash scripts/live-smoke.sh` without `ALLOW_DEMO=1` after setting the key.

---
