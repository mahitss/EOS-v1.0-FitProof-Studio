#!/usr/bin/env bash
# FitProof Studio - live try-on smoke test (M004.1)
#
# Sends one raw multipart request to POST ${API_URL}/api/tryons/stream with
# consent=true, streams SSE progress, prints every stage and the terminal
# telemetry, and exits non-zero on any failure. It never reads or transmits
# CLOTHSY_API_KEY: the key lives only on the API server.
#
# No image paths or credentials are hardcoded. Configure via environment
# variables (see usage below).

set -u

usage() {
  cat <<'EOF'
Usage:
  API_URL=https://<api-host> \
  PERSON_IMG=/path/to/person.jpg \
  GARMENT_IMG=/path/to/garment.png \
  TITLE="Olive linen relaxed midi dress" \
  bash scripts/live-smoke.sh

Required:
  PERSON_IMG    Path to a JPEG/PNG photo of the consenting adult (<= 4 MB)
  GARMENT_IMG   Path to a JPEG/PNG garment image (<= 4 MB)
  TITLE         Garment title, 3-120 characters

Optional:
  API_URL               Base URL of apps/api (default: http://localhost:8080)
  CLIENT_PREFLIGHT_MS   Optional non-negative integer sent as telemetry
  TIMEOUT_SECONDS       curl --max-time in seconds (default: 180)
  ALLOW_DEMO            Set to 1 to accept an is_demo=true completion (exit 0)

Exit codes:
  0   Live run completed (is_demo=false, result_url printed), or a demo-mode
      completion when ALLOW_DEMO=1
  2   SSE error event (code + message printed)
  3   API completed in demo mode (not a live Clothsy verification)
  4   Stream ended without a terminal SSE event
  5   HTTP / transport / protocol failure before or during the stream
  64  Usage or input error

The script never reads or sends CLOTHSY_API_KEY; it only calls the API.
EOF
}

die() {
  # die <exit-code> <message...>
  code="$1"
  shift
  echo "ERROR: $*" >&2
  exit "$code"
}

fail_usage() {
  echo "ERROR: $*" >&2
  echo >&2
  usage >&2
  exit 64
}

if [ "$#" -gt 1 ]; then
  fail_usage "unexpected arguments; configure the script via environment variables"
fi
if [ "$#" -eq 1 ]; then
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    *)
      fail_usage "unexpected argument '$1'; configure the script via environment variables"
      ;;
  esac
fi

API_URL="${API_URL:-http://localhost:8080}"
PERSON_IMG="${PERSON_IMG:-}"
GARMENT_IMG="${GARMENT_IMG:-}"
TITLE="${TITLE:-}"
ALLOW_DEMO="${ALLOW_DEMO:-0}"
TIMEOUT_SECONDS="${TIMEOUT_SECONDS:-180}"
CLIENT_PREFLIGHT_MS="${CLIENT_PREFLIGHT_MS:-}"

command -v curl >/dev/null 2>&1 || die 5 "curl is required"
command -v awk >/dev/null 2>&1 || die 5 "awk is required"

[ -n "$PERSON_IMG" ] || fail_usage "PERSON_IMG is required"
[ -n "$GARMENT_IMG" ] || fail_usage "GARMENT_IMG is required"
[ -n "$TITLE" ] || fail_usage "TITLE is required"

[ -f "$PERSON_IMG" ] && [ -r "$PERSON_IMG" ] || die 64 "PERSON_IMG is not a readable file: $PERSON_IMG"
[ -f "$GARMENT_IMG" ] && [ -r "$GARMENT_IMG" ] || die 64 "GARMENT_IMG is not a readable file: $GARMENT_IMG"

case "$API_URL" in
  http://* | https://*) ;;
  *) die 64 "API_URL must start with http:// or https://" ;;
esac
while [ "${API_URL%/}" != "$API_URL" ]; do
  API_URL="${API_URL%/}"
done
[ -n "$API_URL" ] || die 64 "API_URL is empty after removing trailing slashes"

if [ -n "$CLIENT_PREFLIGHT_MS" ]; then
  case "$CLIENT_PREFLIGHT_MS" in
    *[!0-9]*) die 64 "CLIENT_PREFLIGHT_MS must be a non-negative integer" ;;
  esac
fi

file_bytes() {
  wc -c < "$1" | tr -d '[:space:]'
}

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/fitproof-live-smoke.XXXXXX")" || die 5 "could not create a temp directory"
trap 'rm -rf "$TMP_DIR"' EXIT
HEADERS="$TMP_DIR/headers.txt"

echo "== FitProof Studio - live try-on smoke =="
echo "API:     $API_URL"
echo "Person:  $PERSON_IMG ($(file_bytes "$PERSON_IMG") bytes)"
echo "Garment: $GARMENT_IMG ($(file_bytes "$GARMENT_IMG") bytes)"
echo "Title:   $TITLE"
echo "POST $API_URL/api/tryons/stream"
echo

CURL_ARGS=(
  -sS
  -N
  --connect-timeout 15
  --max-time "$TIMEOUT_SECONDS"
  -H "Accept: text/event-stream"
  -D "$HEADERS"
  --form-string "consent=true"
  --form-string "garment_title=$TITLE"
  -F "person_image=@$PERSON_IMG"
  -F "garment_image=@$GARMENT_IMG"
)
if [ -n "$CLIENT_PREFLIGHT_MS" ]; then
  CURL_ARGS+=(--form-string "client_preflight_ms=$CLIENT_PREFLIGHT_MS")
fi
CURL_ARGS+=("$API_URL/api/tryons/stream")

# Stream SSE frames through a small awk parser that prints every stage as it
# arrives and the terminal telemetry at the end. Field extraction is done with
# index()/substr() so it works with both gawk and mawk (no jq/python needed).
curl "${CURL_ARGS[@]}" | awk -v allow_demo="$ALLOW_DEMO" '
function extract_string(s, key,    pat, i, rest, out, c, n) {
  pat = "\"" key "\":\""
  i = index(s, pat)
  if (i == 0) {
    return ""
  }
  rest = substr(s, i + length(pat))
  out = ""
  while (rest != "") {
    c = substr(rest, 1, 1)
    if (c == "\\") {
      n = substr(rest, 2, 1)
      if (n == "n") out = out "\n"
      else if (n == "t") out = out "\t"
      else if (n == "r") out = out "\r"
      else out = out n
      rest = substr(rest, 3)
    } else if (c == "\"") {
      break
    } else {
      out = out c
      rest = substr(rest, 2)
    }
  }
  return out
}
function extract_raw(s, key,    pat, i, rest, end, c) {
  pat = "\"" key "\":"
  i = index(s, pat)
  if (i == 0) {
    return ""
  }
  rest = substr(s, i + length(pat))
  end = 1
  while (end <= length(rest)) {
    c = substr(rest, end, 1)
    if (c == "," || c == "}" || c == "]") {
      break
    }
    end++
  }
  return substr(rest, 1, end - 1)
}
/^data:/ {
  saw_data = 1
  json = $0
  sub(/^data: ?/, "", json)
  stage = extract_string(json, "stage")
  elapsed = extract_raw(json, "elapsed_ms")
  message = extract_string(json, "message")
  if (stage == "") {
    print "WARN: ignoring SSE frame without a stage field"
    next
  }
  if (elapsed == "") {
    elapsed = "?"
  }
  printf "  [%6s ms] %-12s %s\n", elapsed, stage, message
  if (stage == "complete") {
    terminal = 1
    result_url = extract_string(json, "result_url")
    is_demo = extract_raw(json, "is_demo")
    cache_hit = extract_raw(json, "cache_hit")
    credits_used = extract_raw(json, "credits_used")
    credits_remaining = extract_raw(json, "credits_remaining")
  } else if (stage == "error") {
    terminal = 1
    is_error = 1
    err_code = extract_string(json, "code")
    err_mode = extract_string(json, "mode")
    err_used = extract_raw(json, "credits_used")
    err_remaining = extract_raw(json, "credits_remaining")
  }
  next
}
{
  if ($0 != "") {
    raw = raw $0 "\n"
  }
}
END {
  if (is_error) {
    print ""
    print "== SSE ERROR =="
    print "code:               " err_code
    if (err_mode != "") {
      print "mode:               " err_mode
    }
    print "credits_used:       " err_used
    print "credits_remaining:  " err_remaining
    exit 2
  }
  if (!saw_data) {
    print ""
    print "== NO SSE STREAM =="
    if (raw != "") {
      print "Response body:"
      print raw
    } else {
      print "Response body was empty."
    }
    exit 5
  }
  if (!terminal) {
    print ""
    print "== INCOMPLETE STREAM =="
    print "The stream ended without a terminal complete/error event."
    exit 4
  }
  print ""
  print "== COMPLETE =="
  print "result_url:          " (result_url == "" ? "(empty)" : result_url)
  print "is_demo:             " is_demo
  print "cache_hit:           " cache_hit
  print "credits_used:        " credits_used
  print "credits_remaining:   " credits_remaining
  print "timings_ms.total:            " extract_raw(json, "total")
  print "timings_ms.upload:           " extract_raw(json, "upload")
  print "timings_ms.generation:       " extract_raw(json, "generation")
  if (index(json, "\"client_preflight\":") > 0) {
    print "timings_ms.client_preflight: " extract_raw(json, "client_preflight")
  }
  if (is_demo == "true") {
    print ""
    print "NOTE: API completed in DEMO mode (is_demo=true). No live Clothsy call was made."
    print "      Set CLOTHSY_API_KEY on the API service and run again. ALLOW_DEMO=1 accepts demo completions."
    if (allow_demo == "1") {
      exit 0
    }
    exit 3
  }
  if (result_url == "") {
    print ""
    print "ERROR: live completion has an empty result_url (unexpected API response)."
    exit 5
  }
  print ""
  print "LIVE TRY-ON OK"
  exit 0
}
'
# Snapshot PIPESTATUS immediately: any assignment resets it.
pipe_status=("${PIPESTATUS[@]}")
curl_rc="${pipe_status[0]:-1}"
awk_rc="${pipe_status[1]:-1}"

http_status="$(awk 'toupper($1) ~ /^HTTP\// { code = $2 } END { print code }' "$HEADERS" 2>/dev/null)"

if [ "$curl_rc" -ne 0 ] && [ -z "$http_status" ]; then
  echo "ERROR: could not reach $API_URL (curl exit $curl_rc)." >&2
  exit 5
fi
if [ -n "$http_status" ] && [ "$http_status" != "200" ]; then
  echo "ERROR: API returned HTTP $http_status before starting the SSE stream (curl exit $curl_rc)." >&2
  exit 5
fi
if [ "$curl_rc" -ne 0 ]; then
  echo "ERROR: curl exited with status $curl_rc (stream interrupted or timed out after ${TIMEOUT_SECONDS}s)." >&2
  exit 5
fi

case "$awk_rc" in
  0)
    exit 0
    ;;
  2)
    echo "ERROR: try-on failed with an SSE error event." >&2
    exit 2
    ;;
  3)
    echo "ERROR: API completed in demo mode; live Clothsy verification did not happen." >&2
    exit 3
    ;;
  4)
    echo "ERROR: SSE stream ended without a terminal event." >&2
    exit 4
    ;;
  *)
    echo "ERROR: SSE parser failed (awk exit $awk_rc)." >&2
    exit 5
    ;;
esac
