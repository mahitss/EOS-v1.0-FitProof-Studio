// Derived session metrics: calculated only from completed runs stored in
// browser history. Nothing here estimates or fabricates missing data.

import type { RunHistoryEntry } from "./history";

export type SessionMetrics = {
  totalRuns: number;
  coldRuns: number;
  cacheHits: number;
  /** Cache hits count = upstream calls saved by the cache. */
  creditsSaved: number;
  avgColdTotalMs: number | null;
  avgCacheHitTotalMs: number | null;
  /** avg non-cached total ms / avg cache_hit total ms; null if not enough runs. */
  cacheSpeedupFactor: number | null;
  /** Nearest-rank percentiles over all recorded runs' total latency. */
  p50TotalMs: number | null;
  p95TotalMs: number | null;
  /** Client-side pre-flight byte savings summed across recorded runs. */
  preflightSavedBytes: number;
  preflightOriginalBytes: number;
  preflightSavedPercent: number | null;
};

function mean(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Nearest-rank percentile (no interpolation, no estimation): the smallest
 * value whose rank is at least ceil(p/100 * n). Returns null for empty input.
 */
export function percentileNearestRank(
  values: number[],
  percentile: number,
): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const bounded = Math.min(100, Math.max(0, percentile));
  const rank = Math.ceil((bounded / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index];
}

export function deriveSessionMetrics(
  entries: RunHistoryEntry[],
): SessionMetrics {
  const cold = entries.filter((entry) => !entry.cacheHit);
  const hits = entries.filter((entry) => entry.cacheHit);
  const coldMean = mean(cold.map((entry) => entry.timingsMs.total));
  const hitMean = mean(hits.map((entry) => entry.timingsMs.total));
  const speedup =
    coldMean !== null && hitMean !== null && hitMean > 0
      ? roundTo(coldMean / hitMean, 2)
      : null;
  const totals = entries.map((entry) => entry.timingsMs.total);
  const p50 = percentileNearestRank(totals, 50);
  const p95 = percentileNearestRank(totals, 95);
  const preflightSavedBytes = entries.reduce(
    (sum, entry) => sum + entry.preflightSavings.savedBytes,
    0,
  );
  const preflightOriginalBytes = entries.reduce(
    (sum, entry) => sum + entry.preflightSavings.originalBytes,
    0,
  );

  return {
    totalRuns: entries.length,
    coldRuns: cold.length,
    cacheHits: hits.length,
    creditsSaved: hits.length,
    avgColdTotalMs: coldMean === null ? null : roundTo(coldMean, 1),
    avgCacheHitTotalMs: hitMean === null ? null : roundTo(hitMean, 1),
    cacheSpeedupFactor: speedup,
    p50TotalMs: p50 === null ? null : roundTo(p50, 1),
    p95TotalMs: p95 === null ? null : roundTo(p95, 1),
    preflightSavedBytes,
    preflightOriginalBytes,
    preflightSavedPercent:
      preflightOriginalBytes > 0
        ? roundTo((preflightSavedBytes / preflightOriginalBytes) * 100, 1)
        : null,
  };
}

function trimFixed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

/**
 * Formats the measured speedup (`42× faster`). Returns an em dash when there
 * are fewer than 1 cold run and 1 cache hit (or no measurable cache time).
 */
export function formatSpeedupFactor(factor: number | null): string {
  if (factor === null || !Number.isFinite(factor) || factor < 0) {
    return "—";
  }
  const rounded = factor >= 10 ? Math.round(factor) : roundTo(factor, 1);
  return `${trimFixed(rounded, 1)}× faster`;
}

/** Formats a latency in ms, or an em dash when there is no recorded value. */
export function formatLatencyMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${trimFixed(value, 1)} ms`;
}
