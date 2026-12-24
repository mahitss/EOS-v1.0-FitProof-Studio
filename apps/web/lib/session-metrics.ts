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

  return {
    totalRuns: entries.length,
    coldRuns: cold.length,
    cacheHits: hits.length,
    creditsSaved: hits.length,
    avgColdTotalMs: coldMean === null ? null : roundTo(coldMean, 1),
    avgCacheHitTotalMs: hitMean === null ? null : roundTo(hitMean, 1),
    cacheSpeedupFactor: speedup,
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
