# FitProof Studio — Devpost Submission

**Track:** Try-On Commerce — HackTheFashion Global'26  
**Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git  
**Demo:** Live at [Vercel URL placeholder] / API at [Render URL placeholder]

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

## Key features (verified in M001–M023)

| Feature | What it does |
|---|---|
| **Go SSE Gateway + SHA-256 Result Cache** | `apps/api` streams pipeline progress over Server-Sent Events at `POST /api/tryons/stream`; results cached by content hash (30-minute TTL, max 512 entries), cache hits cost 0 credits. |
| **Smart JPEG/PNG Pre-Flight** | Browser-side resize/re-encode/EXIF strip (longest edge 1536 px, ≤4 MB) plus advisory quality diagnostics (brightness, blur, framing). |
| **Editorial Showcase Mode (S / N)** | Keyboard-driven showcase: `S` opens the editorial presentation, `N` cycles garments, Presenter Notes cue states (no run → cold run complete → cache hit → Contact Sheet & Snapshot). |
| **Lookbook Contact Sheet PNG** | One-click printable contact sheet of all try-on results for side-by-side comparison. |
| **Read-Only `#snapshot=` Links** | URL-synchronized studio state; shareable read-only snapshots of any configuration. |
| **Command Palette (Ctrl/Cmd+K)** | Global palette to jump to samples, presets, and actions. |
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

- **Live demo (Vercel):** [Vercel production URL — placeholder]
- **API health check:** [Render `https://<svc>.onrender.com/healthz` — placeholder]
- **Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git
- **Devpost submission:** [placeholder]

> Replace the placeholder URLs above with your live Render and Vercel URLs before submitting.

---
