# FitProof Studio — Release Checklist

**Milestone:** M024.1 / M025.1 — Go-live readiness  
**Repository:** https://github.com/mahitss/EOS-v1.0-FitProof-Studio.git

---

## Pre-flight (local)

- [ ] `bash scripts/verify-release.sh` passes (apps/api gofmt/vet/build/test + apps/web tsc/lint/build + security audit)
- [ ] `bash -n scripts/live-smoke.sh` reports zero syntax errors (do not hit live endpoints without the Clothsy key)
- [ ] Working tree clean on `feat/m025-submission-pack` (or `main` after M024.2 merge)
- [ ] No changes to `apps/api`, `apps/web`, `render.yaml`, `.github/workflows/ci.yml`, `package.json`, or lockfiles

---

## Step 1 — Render Blueprint (API)

Blueprint: `exs-dcjbo1on74is73b9snjg`  
Sync: `exe-dcjbo28n74is73b9soe0`  
URL: https://dashboard.render.com/blueprint/exs-dcjbo1on74is73b9snjg/sync/exe-dcjbo28n74is73b9soe0

- [ ] Connect repository, pick branch `main` for production
- [ ] Render reads `render.yaml`; prompts for two `sync: false` variables:
  - `ALLOWED_ORIGIN` — leave blank until Vercel URL is known (set after Step 2)
  - `CLOTHSY_API_KEY` — leave blank for **demo mode** initially
- [ ] `CLOTHSY_BASE_URL` and `CREDIT_BUDGET_CAP` are preset in the Blueprint
- [ ] Apply Blueprint; wait for first deploy to pass `/healthz`
- [ ] Confirm: `curl https://<render-svc>.onrender.com/healthz` returns
  `{"status":"ok","service":"fitproof-api","mode":"demo"}`
- [ ] Record the Render API URL: `https://<render-svc>.onrender.com`

---

## Step 2 — Vercel (Web)

- [ ] Import repo in Vercel; set **Root Directory** to `apps/web`
- [ ] Framework: Next.js (auto-detected); Build Command `npm run build`; Node 24.x
- [ ] Add Production environment variables:
  - `NEXT_PUBLIC_API_URL=https://<render-svc>.onrender.com` (no trailing slash)
  - `NEXT_PUBLIC_SITE_URL=https://<vercel-app>.vercel.app` (no trailing slash)
- [ ] Do **not** add `CLOTHSY_API_KEY` to Vercel (server-only secret)
- [ ] Deploy to Production; record the Vercel URL

---

## Step 3 — CORS lock

- [ ] In Render → `fitproof-api` → **Environment**, set `ALLOWED_ORIGIN` to the exact Vercel production origin (no trailing slash/path)
- [ ] Save so the API redeploys
- [ ] Confirm browser requests no longer fail CORS

---

## Step 4 — Verify demo mode

- [ ] Open the Vercel URL; header badge reads **Connected · demo**
- [ ] `curl https://<render-svc>.onrender.com/healthz` → `"mode":"demo"`
- [ ] Run a demo try-on: upload images, tick 18+ consent, Generate → `is_demo: true`, empty `result_url`

---

## Step 5 — Flip to live mode (when Clothsy key arrives)

- [ ] In Render → `fitproof-api` → **Environment**, set `CLOTHSY_API_KEY` = the real key
- [ ] Save/redeploy; confirm `curl .../healthz` → `"mode":"live"` (only the mode shown, never the key)
- [ ] Run `bash scripts/live-smoke.sh` with `API_URL`, `PERSON_IMG`, `GARMENT_IMG`, `TITLE`
- [ ] Expect `is_demo: false`, non-empty `result_url`, `credits_used: 1`, exit 0
- [ ] Check `curl .../api/stats` → `live_runs` incremented, `mode: "live"`

---

## Security reminders

- `CLOTHSY_API_KEY` never enters `apps/web`, Vercel, `.env.example`, a shell script, or git
- `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SITE_URL` are public; everything else stays server-side
- 18+ consent is manual, never auto-checked
- Demo mode never fabricates results (`is_demo: true`, empty `result_url`)

---
