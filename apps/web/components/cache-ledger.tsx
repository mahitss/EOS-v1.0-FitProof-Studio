"use client";

import { useState } from "react";
import { formatDuration } from "@/lib/format";
import { type RunHistoryEntry } from "@/lib/history";
import { deriveSessionMetrics, formatLatencyMs } from "@/lib/session-metrics";

type CacheLedgerProps = {
  /** Completed runs from session history. */
  runs: RunHistoryEntry[];
};

function normalizeGarmentKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, " ").trim();
}

type GarmentLedgerRow = {
  key: string;
  title: string;
  coldRuns: number;
  cacheHits: number;
  coldAvgMs: number | null;
  hitAvgMs: number | null;
  savedBytes: number;
  creditsSaved: number;
};

function groupByGarmentKey(runs: RunHistoryEntry[]): GarmentLedgerRow[] {
  const groups = new Map<string, RunHistoryEntry[]>();
  for (const run of runs) {
    const key = normalizeGarmentKey(run.garmentTitle);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(run);
  }
  return Array.from(groups.entries()).map(([key, group]) => {
    const cold = group.filter((run) => !run.cacheHit);
    const hits = group.filter((run) => run.cacheHit);
    const coldTotals = cold.map((run) => run.timingsMs.total);
    const hitTotals = hits.map((run) => run.timingsMs.total);
    const coldAvgMs =
      coldTotals.length > 0
        ? coldTotals.reduce((sum, value) => sum + value, 0) / coldTotals.length
        : null;
    const hitAvgMs =
      hitTotals.length > 0
        ? hitTotals.reduce((sum, value) => sum + value, 0) / hitTotals.length
        : null;
    const savedBytes = group.reduce(
      (sum, run) => sum + run.preflightSavings.savedBytes,
      0,
    );
    return {
      key,
      title: group[0].garmentTitle,
      coldRuns: cold.length,
      cacheHits: hits.length,
      coldAvgMs,
      hitAvgMs,
      savedBytes,
      creditsSaved: hits.length,
    };
  });
}

function formatAvgMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  if (value === 0) {
    return "n/a";
  }
  return `${formatDuration(value)}`;
}

function formatEstimatedSavedMs(coldAvgMs: number | null, hitAvgMs: number | null, cacheHits: number): string {
  if (coldAvgMs === null || hitAvgMs === null || hitAvgMs <= 0) {
    return "n/a";
  }
  const savedMs = Math.max(0, coldAvgMs - hitAvgMs) * cacheHits;
  return formatDuration(savedMs);
}

export function CacheLedger({ runs }: CacheLedgerProps) {
  const [expanded, setExpanded] = useState(false);
  const groups = groupByGarmentKey(runs);
  const metrics = deriveSessionMetrics(runs);

  if (groups.length === 0) {
    return null;
  }

  const globalHitAvgMs =
    metrics.cacheHits > 0 && metrics.avgCacheHitTotalMs !== null
      ? metrics.avgCacheHitTotalMs
      : null;

  return (
    <div className="p-5 sm:p-6" data-cache-ledger="true">
      <div className="flex items-center justify-between gap-2 mb-3">
        <button
          type="button"
          onClick={() => setExpanded((previous) => !previous)}
          aria-expanded={expanded}
          aria-controls="cache-ledger"
          className="inline-flex items-center gap-1.5 rounded-sm font-mono text-[10px] uppercase tracking-[0.16em] text-paper/60 transition-colors hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
          Session cache ledger
        </button>
        <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-paper/40">
          {groups.length} {groups.length === 1 ? "garment key" : "garment keys"}
        </span>
      </div>

      {!expanded ? null : (
        <>
          <div className="rounded-lg border border-paper/12 bg-ink overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm font-mono border-collapse">
              <thead>
                <tr className="border-b border-paper/10 bg-ink/30">
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-left text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Garment
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Cold runs
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Cache hits
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Cold avg ms
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Hit avg ms
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Est. ms saved
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[9px] uppercase tracking-[0.18em] text-paper/45"
                  >
                    Credits saved
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper/10">
                {groups.map((row) => (
                  <tr key={row.key}>
                    <td className="px-3 py-2.5 text-paper">
                      {row.title}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {row.coldRuns}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {row.cacheHits}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {formatAvgMs(row.coldAvgMs)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {formatAvgMs(row.hitAvgMs)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {formatEstimatedSavedMs(row.coldAvgMs, row.hitAvgMs, row.cacheHits)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-paper/75">
                      {row.creditsSaved}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-paper/10 bg-ink/30">
                  <td className="px-3 py-2.5 font-medium text-paper">
                    All garments
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {metrics.coldRuns}
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {metrics.cacheHits}
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {formatLatencyMs(metrics.avgColdTotalMs)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {formatAvgMs(globalHitAvgMs)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {formatEstimatedSavedMs(metrics.avgColdTotalMs, globalHitAvgMs, metrics.cacheHits)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-paper/75">
                    {metrics.creditsSaved}
                  </td>
                </tr>
              </tbody>
            </table>
            </div>
          </div>
          <p className="mt-2 text-xs leading-5 text-paper/45">
            Credits saved = cache hits (each cache hit avoids an upstream call).{" "}
            Est. ms saved = (cold avg − hit avg) × cache hits, shown as n/a when
            the hit average is 0 ms or unmeasurable. Honest labeling: demo =
            simulated API flow, live = Clothsy API call, cache_hit = 0 credits.
          </p>
        </>
      )}
    </div>
  );
}
