# FitProof Studio — 90-Second Demo Script

**Target:** Live Render + Vercel deployment (demo mode)  
**Cue states:** Synced to Showcase Mode Presenter Notes (`N`) — no run yet → cold run complete → cache hit recorded → Contact Sheet & Snapshot export

---

## 0:00–0:15 — Hook & problem

**Visual:** Home page, hero section, "The fit check, before the checkout."

**Presenter:** "Buying clothes online is a gamble — will it actually fit? FitProof Studio lets you try before you buy, right in the browser."

**Action:** Show the upload card: person photo + garment image placeholders.

**Showcase Notes state:** No run yet — idle studio.

---

## 0:15–0:40 — Upload, pre-flight, consent

**Visual:** Upload two images; watch browser pre-flight (resize to 1536 px, EXIF strip, byte-savings report); choose a garment title preset; tick the 18+ consent checkbox.

**Presenter:** "Photos are optimized in the browser first — resized, re-encoded, EXIF stripped, under 4 MB. Then you pick a title, and crucially, you must manually confirm 18+ consent. It's never auto-checked."

**Action:** Tick the consent box (it starts unchecked). Click Generate.

**Showcase Notes state:** Cold run beginning.

---

## 0:40–1:10 — Live SSE pipeline & honest result

**Visual:** Pipeline timeline streaming: validated → cache_check → uploading → queued → polling → complete. Result card appears with before/after slider.

**Presenter:** "Watch the live SSE stream — every stage in real time. In demo mode we simulate honestly (`is_demo: true`, no fake result claimed). In live mode this calls Clothsy server-side and returns a real result URL."

**Action:** Let the stream reach `complete`. Show the result card and before/after slider.

**Showcase Notes state:** Cold run complete.

---

## 1:10–1:30 — Cache hit, contact sheet, snapshot

**Visual:** Click Generate again on the same inputs — `cache_check → complete` with `cache_hit: true`, `credits_used: 0`. Open the lookbook contact sheet. Create a `#snapshot=` link.

**Presenter:** "Same inputs again? Served from cache — zero credits. Export a printable contact sheet, and share a read-only snapshot link of any studio state. That's FitProof Studio: fast, honest, and privacy-first."

**Action:** Show cache hit, contact sheet PNG, and a copied `#snapshot=` URL.

**Showcase Notes state:** Cache hit recorded → Contact Sheet & Snapshot export.

---
