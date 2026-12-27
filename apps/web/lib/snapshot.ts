// Read-only session snapshot link. Encodes a compact, honest summary of the
// current run history into a URL fragment (#snapshot=<base64url>) so a judge
// can bookmark or share a read-only view of the session metrics. Contains only
// numeric/string summary fields — zero image bytes, zero raw URLs, zero
// secrets. Parsed strictly on load; malformed or oversized payloads are
// silently rejected. No dependencies, no external network calls.

export const SNAPSHOT_STORAGE_KEY = "fitproof.snapshot.v1";
export const SNAPSHOT_VERSION = "1";
export const SNAPSHOT_MAX_BYTES = 4096;

export type SnapshotSummary = {
  version: string;
  mode: "demo" | "live" | "cache_hit";
  runs: number;
  coldRuns: number;
  cacheHits: number;
  p50TotalMs: number | null;
  p95TotalMs: number | null;
  speedupLabel: string;
  creditsSaved: number;
  preflightSavedBytes: number;
  preflightSavedPct: number | null;
  generatedAt: number | null;
  /** Optional M035.1 compare verdict fields; old links without them stay valid. */
  winnerTitle?: string;
  fitNotes?: Record<string, string>;
};

export type SnapshotParseResult =
  | { ok: true; summary: SnapshotSummary }
  | { ok: false; reason: string };

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isFiniteInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isInteger(value)
  );
}

function isNullOrFiniteNonNegative(value: unknown): value is number | null {
  return value === null || isFiniteNonNegative(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

// Base64URL encode/decode without dependencies. Handles UTF-8 via
// encodeURIComponent/unescape so non-ASCII characters round-trip safely.
function base64UrlEncode(input: string): string {
  const encoded = btoa(unescape(encodeURIComponent(input)));
  return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlDecode(input: string): string | null {
  try {
    let normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    // Pad to a multiple of 4.
    while (normalized.length % 4 !== 0) {
      normalized += "=";
    }
    return decodeURIComponent(escape(atob(normalized)));
  } catch {
    return null;
  }
}

function validateSummary(value: unknown): SnapshotSummary | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    version,
    mode,
    runs,
    coldRuns,
    cacheHits,
    p50TotalMs,
    p95TotalMs,
    speedupLabel,
    creditsSaved,
    preflightSavedBytes,
    preflightSavedPct,
    generatedAt,
    winnerTitle,
    fitNotes,
  } = value;

  if (version !== SNAPSHOT_VERSION) {
    return null;
  }
  if (mode !== "demo" && mode !== "live" && mode !== "cache_hit") {
    return null;
  }
  if (!isFiniteInteger(runs)) return null;
  if (!isFiniteInteger(coldRuns)) return null;
  if (!isFiniteInteger(cacheHits)) return null;
  if (!isNullOrFiniteNonNegative(p50TotalMs)) return null;
  if (!isNullOrFiniteNonNegative(p95TotalMs)) return null;
  if (!isString(speedupLabel)) return null;
  if (!isFiniteInteger(creditsSaved)) return null;
  if (!isFiniteNonNegative(preflightSavedBytes)) return null;
  if (!isNullOrFiniteNonNegative(preflightSavedPct)) return null;
  if (!isNullOrFiniteNonNegative(generatedAt)) return null;

  // Schema-safe optional compare verdict fields. Invalid or oversized
  // compare data is dropped rather than rejecting the whole snapshot.
  let safeWinnerTitle: string | undefined;
  if (isString(winnerTitle) && winnerTitle.trim().length > 0 && winnerTitle.length <= 160) {
    safeWinnerTitle = winnerTitle;
  }
  let safeFitNotes: Record<string, string> | undefined;
  if (isRecord(fitNotes)) {
    const entries = Object.entries(fitNotes);
    if (entries.length <= 3 && entries.every(
      ([key, note]) =>
        isString(key) && key.length > 0 && key.length <= 160 &&
        isString(note) && note.length <= 80,
    )) {
      safeFitNotes = Object.fromEntries(entries) as Record<string, string>;
    }
  }

  return {
    version,
    mode,
    runs,
    coldRuns,
    cacheHits,
    p50TotalMs,
    p95TotalMs,
    speedupLabel,
    creditsSaved,
    preflightSavedBytes,
    preflightSavedPct,
    generatedAt,
    ...(safeWinnerTitle !== undefined ? { winnerTitle: safeWinnerTitle } : {}),
    ...(safeFitNotes !== undefined ? { fitNotes: safeFitNotes } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Encodes a snapshot summary into a base64url string safe for a URL fragment.
 * Returns null if the encoded payload would exceed the size cap.
 */
export function encodeSnapshot(summary: SnapshotSummary): string | null {
  const payload = JSON.stringify(summary);
  if (new TextEncoder().encode(payload).byteLength > SNAPSHOT_MAX_BYTES) {
    return null;
  }
  return base64UrlEncode(payload);
}

/**
 * Builds a read-only snapshot URL fragment from a summary. Returns the full
 * hash (including the leading "#") or null if the payload is too large.
 */
export function buildSnapshotHash(summary: SnapshotSummary): string | null {
  const encoded = encodeSnapshot(summary);
  if (encoded === null) {
    return null;
  }
  return `#snapshot=${encoded}`;
}

/**
 * Parses and strictly validates a snapshot hash fragment. Returns null for
 * missing, malformed, oversized, or invalid payloads. Never throws.
 */
export function parseSnapshotHash(hash: string | null): SnapshotParseResult {
  if (hash === null || hash.length === 0) {
    return { ok: false, reason: "missing" };
  }
  const marker = "#snapshot=";
  if (!hash.startsWith(marker)) {
    return { ok: false, reason: "no snapshot marker" };
  }
  const encoded = hash.slice(marker.length);
  if (encoded.length === 0 || encoded.length > SNAPSHOT_MAX_BYTES) {
    return { ok: false, reason: "invalid length" };
  }
  const decoded = base64UrlDecode(encoded);
  if (decoded === null) {
    return { ok: false, reason: "invalid encoding" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoded);
  } catch {
    return { ok: false, reason: "invalid json" };
  }
  const summary = validateSummary(parsed);
  if (summary === null) {
    return { ok: false, reason: "invalid schema" };
  }
  return { ok: true, summary };
}

/**
 * Reads the snapshot from the current document location hash. Returns null
 * when there is no valid snapshot fragment.
 */
export function readSnapshotFromLocation(): SnapshotSummary | null {
  if (typeof window === "undefined" || !window.location) {
    return null;
  }
  const result = parseSnapshotHash(window.location.hash);
  return result.ok ? result.summary : null;
}
