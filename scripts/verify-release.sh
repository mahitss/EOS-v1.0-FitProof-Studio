#!/usr/bin/env bash
# scripts/verify-release.sh
#
# One-command release verifier for FitProof Studio (M024.1).
#
# Runs the full CI-equivalent verification for apps/api and apps/web plus a
# security audit confirming no secrets leak into the browser bundle.
#
# Exits 0 on full success; non-zero on any failure. All sub-commands run under
# `set -euo pipefail` so the first failure aborts the script.
#
# Usage (from repository root):
#   bash scripts/verify-release.sh
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_DIR="${ROOT_DIR}/apps/api"
WEB_DIR="${ROOT_DIR}/apps/web"

log() { printf '[verify-release] %s\n' "$*"; }
fail() { printf '[verify-release] FAIL: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# Preflight: confirm we are at the repository root and required tools exist.
# ---------------------------------------------------------------------------
cd "${ROOT_DIR}"

for tool in go node npm npx git; do
  command -v "${tool}" >/dev/null 2>&1 || fail "required tool not found on PATH: ${tool}"
done

log "Repository root: ${ROOT_DIR}"
log "Toolchain: $(go version | awk '{print $3}') / Node $(node --version) / npm $(npm --version)"

# ---------------------------------------------------------------------------
# Section 1 — apps/api (Go): gofmt, vet, build, test -race
# ---------------------------------------------------------------------------
log "=== apps/api: Go release checks ==="

if [ -n "$(gofmt -l "${API_DIR}")" ]; then
  fail "apps/api: gofmt -l reported unformatted files. Run 'gofmt -w .' in apps/api."
fi
log "apps/api: gofmt clean"

(cd "${API_DIR}" && go vet ./...)
log "apps/api: go vet ./... passed"

(cd "${API_DIR}" && go build ./...)
log "apps/api: go build ./... passed"

(cd "${API_DIR}" && go test -race -count=1 ./...)
log "apps/api: go test -race -count=1 ./... passed"

# ---------------------------------------------------------------------------
# Section 2 — apps/web (Next.js): tsc, lint, build
# ---------------------------------------------------------------------------
log "=== apps/web: Next.js release checks ==="

(cd "${WEB_DIR}" && npx tsc --noEmit)
log "apps/web: npx tsc --noEmit passed"

(cd "${WEB_DIR}" && npm run lint)
log "apps/web: npm run lint passed"

# NEXT_PUBLIC_API_URL is inlined at build time; supply a sane local default so
# the production build can prove its static routes (manifest, robots, sitemap,
# OG/Twitter images) compile without a live API.
export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://localhost:8080}"
(cd "${WEB_DIR}" && npm run build)
log "apps/web: npm run build passed (NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL})"

# ---------------------------------------------------------------------------
# Section 3 — Security audit
# ---------------------------------------------------------------------------
log "=== Security audit ==="

# CLOTHSY_API_KEY must never appear as a secret value in apps/web. It is
# permitted only inside documentation strings (comments/doc comments) where it
# is described as server-only. We grep for the literal token and confirm every
# hit lives in apps/web/components/architecture-flow.tsx:25 (a doc string).
CLOTHSY_HITS="$(git grep -n 'CLOTHSY_API_KEY' -- apps/web 2>/dev/null || true)"
if [ -n "${CLOTHSY_HITS}" ]; then
  log "CLOTHSY_API_KEY references in apps/web:"
  printf '%s\n' "${CLOTHSY_HITS}"
  # Allowed: exactly one hit, at architecture-flow.tsx line 25 (doc string).
  HIT_COUNT="$(printf '%s\n' "${CLOTHSY_HITS}" | grep -c .)"
  HIT_FILE_LINE="$(printf '%s\n' "${CLOTHSY_HITS}" | cut -d: -f1-2)"
  if [ "${HIT_COUNT}" -ne 1 ] || [ "${HIT_FILE_LINE}" != "apps/web/components/architecture-flow.tsx:25" ]; then
    fail "apps/web: CLOTHSY_API_KEY appears outside the single documented location (apps/web/components/architecture-flow.tsx:25). Got ${HIT_COUNT} hit(s): ${HIT_FILE_LINE}"
  fi
  log "Security: CLOTHSY_API_KEY only in doc string at apps/web/components/architecture-flow.tsx:25"
else
  fail "Security: expected CLOTHSY_API_KEY doc string in apps/web (architecture-flow.tsx:25); none found."
fi

# Zero dangerouslySetInnerHTML, window.alert, window.confirm across the web app.
DANGEROUS="$(grep -rnE 'dangerouslySetInnerHTML|window\.alert|window\.confirm' --include='*.tsx' --include='*.ts' --include='*.js' --include='*.mjs' "${WEB_DIR}/app" "${WEB_DIR}/components" "${WEB_DIR}/lib" 2>/dev/null || true)"
if [ -n "${DANGEROUS}" ]; then
  fail "Security: dangerous APIs found in apps/web:\n${DANGEROUS}"
fi
log "Security: zero dangerouslySetInnerHTML / window.alert / window.confirm in apps/web"

# Zero `any` in TypeScript sources of changed web files (strict TS).
ANY_HITS="$(grep -rnE ':\s*any\b|as any|<any>|any\[\]' --include='*.ts' --include='*.tsx' "${WEB_DIR}/app" "${WEB_DIR}/components" "${WEB_DIR}/lib" 2>/dev/null || true)"
if [ -n "${ANY_HITS}" ]; then
  fail "Security: bare 'any' TypeScript usage found in apps/web:\n${ANY_HITS}"
fi
log "Security: strict TypeScript (zero bare 'any') in apps/web sources"

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
log "=== verify-release: ALL CHECKS PASSED ==="
