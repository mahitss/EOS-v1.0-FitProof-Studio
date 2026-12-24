// Session run history: completed runs stored as metadata only (never images or
// base64 bytes) in memory and localStorage. Every read is validated by runtime
// type guards; corrupt or unexpected storage falls back to an empty history.

import { safeHttpUrl } from "./format";
import { isRecord, type ApiMode, type TimingsMs } from "./types";

export const RUN_HISTORY_STORAGE_KEY = "fitproof.runHistory.v1";
export const RUN_HISTORY_LIMIT = 20;

export type PreflightSavings = {
  originalBytes: number;
  optimizedBytes: number;
  savedBytes: number;
};

export type RunHistoryEntry = {
  id: string;
  /** Epoch milliseconds when the run completed. */
  timestamp: number;
  garmentTitle: string;
  mode: ApiMode;
  cacheHit: boolean;
  creditsUsed: number;
  /** Empty string when the run produced no live result image. */
  resultUrl: string;
  timingsMs: TimingsMs;
  preflightSavings: PreflightSavings;
};

export type RunSourceLabel = "demo" | "live" | "cache_hit";

/**
 * Human/report label distinguishing demo runs, live runs and cache hits.
 * Cache hits take precedence because they spend 0 credits and skip generation;
 * `mode` still records whether the API was in demo or live mode.
 */
export function runSourceLabel(entry: RunHistoryEntry): RunSourceLabel {
  return entry.cacheHit ? "cache_hit" : entry.mode;
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parseTimings(value: unknown): TimingsMs | null {
  if (!isRecord(value)) {
    return null;
  }
  const total = value.total;
  const upload = value.upload;
  const generation = value.generation;
  if (
    !isFiniteNonNegative(total) ||
    !isFiniteNonNegative(upload) ||
    !isFiniteNonNegative(generation)
  ) {
    return null;
  }
  const timings: TimingsMs = { total, upload, generation };
  if (value.client_preflight !== undefined) {
    if (!isFiniteNonNegative(value.client_preflight)) {
      return null;
    }
    timings.client_preflight = value.client_preflight;
  }
  return timings;
}

function parsePreflightSavings(value: unknown): PreflightSavings | null {
  if (!isRecord(value)) {
    return null;
  }
  const { originalBytes, optimizedBytes, savedBytes } = value;
  if (
    !isFiniteNonNegative(originalBytes) ||
    !isFiniteNonNegative(optimizedBytes) ||
    !isFiniteNonNegative(savedBytes)
  ) {
    return null;
  }
  return { originalBytes, optimizedBytes, savedBytes };
}

/**
 * Validates one stored entry. Returns null for malformed entries. Any non-empty
 * resultUrl must be an absolute http(s) URL; malformed URLs are discarded
 * rather than rendered.
 */
export function parseRunHistoryEntry(value: unknown): RunHistoryEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, timestamp, garmentTitle, mode, cacheHit, creditsUsed, resultUrl } =
    value;
  if (
    typeof id !== "string" ||
    id.trim().length === 0 ||
    !isFiniteNonNegative(timestamp) ||
    timestamp === 0 ||
    typeof garmentTitle !== "string" ||
    garmentTitle.trim().length === 0 ||
    (mode !== "demo" && mode !== "live") ||
    typeof cacheHit !== "boolean" ||
    !isFiniteNonNegative(creditsUsed) ||
    typeof resultUrl !== "string"
  ) {
    return null;
  }
  const timingsMs = parseTimings(value.timingsMs);
  const preflightSavings = parsePreflightSavings(value.preflightSavings);
  if (timingsMs === null || preflightSavings === null) {
    return null;
  }
  let safeResultUrl = "";
  if (resultUrl.trim().length > 0) {
    const checked = safeHttpUrl(resultUrl);
    if (checked === null) {
      return null;
    }
    safeResultUrl = checked;
  }
  return {
    id,
    timestamp,
    garmentTitle,
    mode,
    cacheHit,
    creditsUsed,
    resultUrl: safeResultUrl,
    timingsMs,
    preflightSavings,
  };
}

/** Parses raw localStorage JSON; corrupt payloads yield an empty history. */
export function parseRunHistoryRaw(raw: string | null): RunHistoryEntry[] {
  if (raw === null) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const entries: RunHistoryEntry[] = [];
  for (const item of parsed) {
    const entry = parseRunHistoryEntry(item);
    if (entry !== null) {
      entries.push(entry);
    }
  }
  return entries.slice(0, RUN_HISTORY_LIMIT);
}

export function loadRunHistory(): RunHistoryEntry[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return [];
    }
    return parseRunHistoryRaw(window.localStorage.getItem(RUN_HISTORY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveRunHistory(entries: RunHistoryEntry[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return;
    }
    const capped = entries.slice(0, RUN_HISTORY_LIMIT);
    if (capped.length === 0) {
      window.localStorage.removeItem(RUN_HISTORY_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      RUN_HISTORY_STORAGE_KEY,
      JSON.stringify(capped),
    );
  } catch {
    // Storage may be full or blocked (private mode); in-memory state still works.
  }
}

export function clearRunHistory(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(RUN_HISTORY_STORAGE_KEY);
  } catch {
    // Nothing else to clean up.
  }
}

/** Returns a newest-first list capped at RUN_HISTORY_LIMIT entries. */
export function appendRunHistory(
  entries: RunHistoryEntry[],
  entry: RunHistoryEntry,
): RunHistoryEntry[] {
  return [entry, ...entries].slice(0, RUN_HISTORY_LIMIT);
}
