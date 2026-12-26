# FitProof Studio — Release Checklist

**Milestone:** M026.1 — Live production deployment  
**Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git  
**Live web:** https://fitproof-studio.vercel.app  
**Live API:** https://fitproof-api-dezq.onrender.com

---

## Pre-flight (local)

- [x] `bash scripts/verify-release.sh` passes (apps/api gofmt/vet/build/test + apps/web tsc/lint/build + security audit)
- [x] `bash -n scripts/live-smoke.sh` reports zero syntax errors
- [x] Working tree clean on `main` @ `b966ffe`
- [x] No changes to `apps/api`, `apps/web`, `render.yaml`, `.github/workflows/ci.yml`, `package.json`, or lockfiles

---

## Step 1 — Render Blueprint (API) ✅

Blueprint: `exs-dcnuu08ae00c73ft5940` (`fitproof-studio`)  
Service: `fitproof-api` (`srv-dcnuuj4ipgvc73dplsug`)  
URL: https://dashboard.render.com/blueprint/exs-dcnuu08ae00c73ft5940/syncs  
Branch: `main` @ `b966ffe`

- [x] Connected repository `mahitss/EOS-v1.0-FitProof-Studio`, branch `main`
- [x] Render read `render.yaml`; set `ALLOWED_ORIGIN=https://fitproof-studio.vercel.app`
- [x] `CLOTHSY_API_KEY` left blank for **demo mode**
- [x] `CLOTHSY_BASE_URL` and `CREDIT_BUDGET_CAP` preset by the Blueprint
- [x] Applied Blueprint; first deploy passed `/healthz` in 47.2 s
- [x] Confirmed: `curl https://fitproof-api-dezq.onrender.com/healthz` returns
  `{"status":"ok","service":"fitproof-api","mode":"demo"}`

---

## Step 2 — Vercel (Web) ✅

Project: `fitproof-studio` (`prj_cVY5QTWkgC3SXZiKNXtEzjpcIi5Y`)  
Production URL: https://fitproof-studio.vercel.app

- [x] Set **Root Directory** to `apps/web`
- [x] Framework: Next.js; Node 24.x
- [x] Production + Preview env vars:
  - `NEXT_PUBLIC_API_URL=https://fitproof-api-dezq.onrender.com`
  - `NEXT_PUBLIC_SITE_URL=https://fitproof-studio.vercel.app`
- [x] Did **not** add `CLOTHSY_API_KEY` to Vercel (server-only secret)
- [x] Deployed to Production

---

## Step 3 — CORS lock ✅

- [x] `ALLOWED_ORIGIN=https://fitproof-studio.vercel.app` on Render `fitproof-api`
- [x] Verified: `curl -H "Origin: https://fitproof-studio.vercel.app" https://fitproof-api-dezq.onrender.com/healthz`
  returns `access-control-allow-origin: https://fitproof-studio.vercel.app`

---

## Step 4 — Verify demo mode ✅

- [x] `/healthz` → `"mode":"demo"`; `/api/stats` → `mode: "demo"`
- [x] `bash scripts/live-smoke.sh` (`ALLOW_DEMO=1`) cold run: `906 ms`, `cache_hit: false`, `credits_used: 1`, `is_demo: true`, empty `result_url`
- [x] Identical repeat: `0 ms`, `cache_hit: true`, `credits_used: 0`
- [x] `/opengraph-image` and `/twitter-image` → HTTP 200 `image/png` 1200×630 (63,337 bytes)
- [x] `canonical`, `og:url`, `og:image`, `twitter:image`, `robots.txt`, and `sitemap.xml` resolve to `https://fitproof-studio.vercel.app`

---

## Step 5 — Flip to live mode (when Clothsy key arrives) ⏳

- [ ] In Render → `fitproof-api` → **Environment**, set `CLOTHSY_API_KEY` = the real key
- [ ] Save/redeploy; confirm `curl https://fitproof-api-dezq.onrender.com/healthz` → `"mode":"live"` (only the mode shown, never the key)
- [ ] Run `bash scripts/live-smoke.sh` with `API_URL=https://fitproof-api-dezq.onrender.com`, `PERSON_IMG`, `GARMENT_IMG`, `TITLE` (no `ALLOW_DEMO`)
- [ ] Expect `is_demo: false`, non-empty `result_url`, `credits_used: 1`, exit 0
- [ ] Check `curl https://fitproof-api-dezq.onrender.com/api/stats` → `live_runs` incremented, `mode: "live"`

---

## Security reminders

- `CLOTHSY_API_KEY` never enters `apps/web`, Vercel, `.env.example`, a shell script, or git
- `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SITE_URL` are public; everything else stays server-side
- 18+ consent is manual, never auto-checked
- Demo mode never fabricates results (`is_demo: true`, empty `result_url`)
