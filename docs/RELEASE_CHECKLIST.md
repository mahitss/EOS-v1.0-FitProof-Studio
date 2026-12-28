# FitProof Studio — Release Checklist & Live-Flip Runbook

**Release:** `v1.0.0-demo` (tagged on the merged release commit)  
**Live site:** https://fitproof-studio.vercel.app · **API:** https://fitproof-api-dezq.onrender.com  
**Current mode:** **demo** (`mode: "demo"` on `/healthz`) — the site is fully usable and
never fabricates a live result. Live Clothsy mode activates only after step 1 below.
`v1.0.0` is reserved for the post-flip `mode=live` release.

---

## 1. The 3-step live flip

### Step 1 — Set `CLOTHSY_API_KEY` on Render and redeploy

1. Open the Render Dashboard → service **`fitproof-api`** (`srv-dcnuuj4ipgvc73dplsug`) →
   **Environment**.
2. Add/update **`CLOTHSY_API_KEY`** with the real key. Confirm the surrounding vars:
   - `CLOTHSY_BASE_URL` = `https://api.clothsyai.fabricvton.com/api/v1`
   - `ALLOWED_ORIGIN` = `https://fitproof-studio.vercel.app`
   - `CREDIT_BUDGET_CAP` = `100` (or your chosen cap)
3. **Save** — Render redeploys automatically. Wait for the deploy to pass its `/healthz`
   health check.

> Security: `CLOTHSY_API_KEY` is server-only. Never commit it, never paste it into
> `apps/web`, Vercel, `.env.example`, scripts, or chat. Only the mode (`demo` / `live`)
> is ever exposed by `/healthz`.

### Step 2 — Confirm `mode=live` in one second

```bash
node scripts/check-live.mjs
```

Expected (both exit `0`):

```
Web  https://fitproof-studio.vercel.app/ -> OK 200 (<bytes> bytes HTML)
API  https://fitproof-api-dezq.onrender.com/healthz -> OK 200 (status=ok, mode=live — live (CLOTHSY_API_KEY active))
```

If the API line still says `mode=demo`, wait for the Render redeploy to finish (Render
Free can take ~50 s to wake) and run the command again. `mode=demo` means the key is
missing/blank or the old instance is still serving.

### Step 3 — Run the real live smoke test and record timings

Use two local photos (JPEG/PNG, ≤ 4 MB each, outside the repo — never commit personal
images). **Do not set `ALLOW_DEMO`.**

```bash
API_URL=https://fitproof-api-dezq.onrender.com \
PERSON_IMG=/absolute/path/to/person.jpg \
GARMENT_IMG=/absolute/path/to/garment.png \
TITLE="Live smoke test linen midi dress" \
bash scripts/live-smoke.sh
```

- **Cold run:** expect `== COMPLETE ==` with `is_demo: false`, non-empty `result_url`,
  `credits_used: 1`, and `LIVE TRY-ON OK` (exit `0`). Record the printed
  `timings_ms.total`, `upload`, `generation`, and (if supplied) `client_preflight`.
- **Cache-hit repeat:** re-run the **identical** command within the 30-minute cache
  window. Expect `cache_hit: true`, `credits_used: 0`, `total` = `0` ms. Record those
  timings too.
- **Record the measured numbers** in **both**:
  - `docs/DEVPOST_SUBMISSION.md` → *Measured Production Verification* (replace the
    "not yet verified" note with the real cold vs. cache-hit timings and `/api/stats`).
  - `README.md` → *Live verification with Clothsy* section (note the verified live run).
- Optional confirmation: `curl https://fitproof-api-dezq.onrender.com/api/stats` should
  show `mode: "live"`, `live_runs` incremented, `credits_used` = 1 (or 0 on a cache hit).
- Then open https://fitproof-studio.vercel.app, upload the same photos, tick the 18+
  checkbox manually, and Generate — confirm the result panel shows the live preview.

**Rollback:** clear `CLOTHSY_API_KEY` in Render → Environment and save. The API
redeploys into honest demo mode; `node scripts/check-live.mjs` will report `mode=demo`.

---

## 2. Pre-tag / pre-submission sanity check

Run from the repository root before tagging or submitting:

```bash
node scripts/verify-all.mjs     # 3/3 standalone verification scripts pass
node scripts/check-live.mjs     # web 200 + API 200; prints demo vs. live honestly
npx tsc --noEmit                # from apps/web
npm run lint                    # from apps/web
npm run build                   # from apps/web (NEXT_PUBLIC_API_URL=http://localhost:8080)
```

All must exit `0`. `verify-all.mjs` must show `Summary: 3 / 3 script(s) passed.` Do not
tag if either script fails or if the mode line does not match reality.

---

## 3. 90-second Devpost demo recording script

Record at 1440×900 or 1920×1080 in a fresh browser window; keep the initial `/` view
untouched (clean ~80-word studio). Have Sample #1 loaded and consent ready to tick.

| Time | Action | What to say / highlight |
|---|---|---|
| 0:00–0:10 | Show the initial studio | "FitProof Studio — privacy-first virtual try-on validation for apparel commerce, with an honest ~80-word studio and zero fabricated results." |
| 0:10–0:25 | Upload/pick Sample #1, tick 18+ consent, click Generate; let the SSE pipeline stream | Show `validated → cache_check → uploading → queued → polling → complete`, the **Proof Receipt**, the **Privacy Proof** / **Proof Audit Badge** (EXIF stripped locally), and the **Before/After Slider**. Drag the slider divider (or use arrow keys) between original and fit preview. |
| 0:25–0:45 | Run a repeat (cache hit) and open the **Compare Strip** | Show `cache_hit: true`, `credits_used: 0`, then mark a **Top Pick** and type a one-line **fit note** in the Compare Strip. |
| 0:45–1:05 | Export the **1080×1080 Verdict PNG**; open **QR Handoff** | Click the Verdict PNG button, show the decision card with Top Pick + fit note, then open the QR modal and mention the `#snapshot=` link restores the exact studio state on a phone. |
| 1:05–1:20 | Open the **Merchant ROI Drawer** (Command Palette or ROI link) | Show live-telemetry metrics, the **Measured** vs **Modeled** cache-hit-rate label, and click **Download .md** to save the ROI brief. |
| 1:20–1:30 | Close on the honest mode status | "Currently in honest demo mode; setting `CLOTHSY_API_KEY` on Render flips it live — verified in one second with `node scripts/check-live.mjs`." |

---

## 4. Tagging & shipping

```bash
# On merged main, after verify-all.mjs and check-live.mjs are green:
git tag -a v1.0.0-demo -m "FitProof Studio v1.0.0-demo — honest demo-mode release (M001–M043)"
git push origin main
git push origin v1.0.0-demo
```

After completing the 3-step live flip, tag the verified live state as **`v1.0.0`**
(or `v1.0.0-live`) with the measured live timings recorded in both docs.

---

## Appendix — Verified production deployment (M026.1)

Historical record of the initial Render/Vercel production deployment; all items below
were verified in M026.1 (branch `main` @ `b966ffe`).

**Pre-flight (local):** `bash scripts/verify-release.sh` passed; `bash -n
scripts/live-smoke.sh` reported zero syntax errors; working tree clean; no changes to
`apps/api`, `apps/web`, `render.yaml`, `.github/workflows/ci.yml`, `package.json`, or
lockfiles.

**Step 1 — Render Blueprint (API) ✅**
Blueprint `exs-dcnuu08ae00c73ft5940` (`fitproof-studio`); service `fitproof-api`
(`srv-dcnuuj4ipgvc73dplsug`); https://dashboard.render.com/blueprint/exs-dcnuu08ae00c73ft5940/syncs

- [x] Connected repository `mahitss/EOS-v1.0-FitProof-Studio`, branch `main`
- [x] Render read `render.yaml`; set `ALLOWED_ORIGIN=https://fitproof-studio.vercel.app`
- [x] `CLOTHSY_API_KEY` left blank for **demo mode**
- [x] `CLOTHSY_BASE_URL` and `CREDIT_BUDGET_CAP` preset by the Blueprint
- [x] Applied Blueprint; first deploy passed `/healthz` in 47.2 s
- [x] `GET /healthz` → `{"status":"ok","service":"fitproof-api","mode":"demo"}`

**Step 2 — Vercel (Web) ✅**
Project `fitproof-studio` (`prj_cVY5QTWkgC3SXZiKNXtEzjpcIi5Y`); production URL
https://fitproof-studio.vercel.app

- [x] Root Directory `apps/web`; Framework Next.js; Node 24.x
- [x] Production + Preview env vars: `NEXT_PUBLIC_API_URL=https://fitproof-api-dezq.onrender.com`,
      `NEXT_PUBLIC_SITE_URL=https://fitproof-studio.vercel.app`
- [x] Did **not** add `CLOTHSY_API_KEY` to Vercel (server-only secret)
- [x] Deployed to Production

**Step 3 — CORS lock ✅**
- [x] `ALLOWED_ORIGIN=https://fitproof-studio.vercel.app` on Render `fitproof-api`
- [x] `curl -H "Origin: https://fitproof-studio.vercel.app" .../healthz` returns
      `access-control-allow-origin: https://fitproof-studio.vercel.app`

**Step 4 — Verify demo mode ✅**
- [x] `/healthz` → `"mode":"demo"`; `/api/stats` → `mode: "demo"`
- [x] `bash scripts/live-smoke.sh` (`ALLOW_DEMO=1`) cold run: `906 ms`, `cache_hit: false`,
      `credits_used: 1`, `is_demo: true`, empty `result_url`
- [x] Identical repeat: `0 ms`, `cache_hit: true`, `credits_used: 0`
- [x] `/opengraph-image` and `/twitter-image` → HTTP 200 `image/png` 1200×630 (63,337 bytes)
- [x] `canonical`, `og:url`, `og:image`, `twitter:image`, `robots.txt`, and `sitemap.xml`
      resolve to `https://fitproof-studio.vercel.app`

**Step 5 — Flip to live mode (when Clothsy key arrives) ⏳** — superseded by §1 above:
- [ ] In Render → `fitproof-api` → **Environment**, set `CLOTHSY_API_KEY` = the real key
- [ ] Save/redeploy; confirm `node scripts/check-live.mjs` reports `mode=live`
- [ ] Run `bash scripts/live-smoke.sh` (no `ALLOW_DEMO`) → `is_demo: false`, non-empty
      `result_url`, `credits_used: 1`, exit 0
- [ ] Check `/api/stats` → `live_runs` incremented, `mode: "live"`

**Security reminders**
- `CLOTHSY_API_KEY` never enters `apps/web`, Vercel, `.env.example`, a shell script, or git
- `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SITE_URL` are public; everything else stays server-side
- 18+ consent is manual, never auto-checked
- Demo mode never fabricates results (`is_demo: true`, empty `result_url`)
