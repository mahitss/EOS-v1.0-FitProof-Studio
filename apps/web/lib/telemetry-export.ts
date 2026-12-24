// One-click telemetry export: honest JSON and Markdown benchmark reports built
// from session run history metadata. Missing values are preserved as null/n/a
// and never estimated or fabricated.

import { triggerBlobDownload } from "./download";
import { formatBytes, safeHttpUrl } from "./format";
import {
  runSourceLabel,
  type RunHistoryEntry,
  type RunSourceLabel,
} from "./history";
import {
  deriveSessionMetrics,
  formatSpeedupFactor,
} from "./session-metrics";
import type { ApiMode, TimingsMs } from "./types";

export const TELEMETRY_SCHEMA = "fitproof.telemetry.v1";

export type ExportedTimingsMs = {
  total: number;
  upload: number;
  generation: number;
  clientPreflight?: number;
};

export type ExportedRun = {
  id: string;
  timestamp: string | null;
  garmentTitle: string;
  source: RunSourceLabel;
  mode: ApiMode;
  cacheHit: boolean;
  creditsUsed: number;
  resultUrl: string | null;
  timingsMs: ExportedTimingsMs;
  preflightSavings: {
    originalBytes: number;
    optimizedBytes: number;
    savedBytes: number;
    savedPercent: number | null;
  };
};

export type ExportedSessionMetrics = {
  coldRuns: number;
  cacheHits: number;
  /** Number of cache hits = upstream calls saved. */
  creditsSaved: number;
  creditsSavedNote: string;
  avgColdTotalMs: number | null;
  avgCacheHitTotalMs: number | null;
  /** avg non-cached total ms / avg cache_hit total ms; null if not measurable. */
  cacheSpeedupFactor: number | null;
  cacheSpeedupLabel: string;
};

export type TelemetryReport = {
  schema: typeof TELEMETRY_SCHEMA;
  generatedAt: string;
  note: string;
  runCount: number;
  sessionMetrics: ExportedSessionMetrics;
  runs: ExportedRun[];
};

const REPORT_NOTE =
  "Browser session metadata only. demo = simulated API flow with no AI image; live = Clothsy API call; cache_hit = served from the API SHA-256 cache for 0 credits. Missing values are null and are never estimated or fabricated. Derived session metrics use only recorded runs: cacheSpeedupFactor = average non-cached total ms / average cache_hit total ms (null unless there is at least 1 cold run and 1 cache hit); creditsSaved = cache_hits count (saved upstream calls).";

function isoOrNull(timestamp: number): string | null {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function savedPercent(entry: RunHistoryEntry): number | null {
  if (entry.preflightSavings.originalBytes <= 0) {
    return null;
  }
  const ratio =
    (entry.preflightSavings.savedBytes / entry.preflightSavings.originalBytes) *
    100;
  return Math.round(ratio * 10) / 10;
}

function exportTimings(timings: TimingsMs): ExportedTimingsMs {
  const result: ExportedTimingsMs = {
    total: timings.total,
    upload: timings.upload,
    generation: timings.generation,
  };
  if (timings.client_preflight !== undefined) {
    result.clientPreflight = timings.client_preflight;
  }
  return result;
}

function exportSessionMetrics(
  entries: RunHistoryEntry[],
): ExportedSessionMetrics {
  const metrics = deriveSessionMetrics(entries);
  return {
    coldRuns: metrics.coldRuns,
    cacheHits: metrics.cacheHits,
    creditsSaved: metrics.creditsSaved,
    creditsSavedNote: "cache_hits count = saved upstream calls",
    avgColdTotalMs: metrics.avgColdTotalMs,
    avgCacheHitTotalMs: metrics.avgCacheHitTotalMs,
    cacheSpeedupFactor: metrics.cacheSpeedupFactor,
    cacheSpeedupLabel:
      metrics.cacheSpeedupFactor === null
        ? "n/a"
        : formatSpeedupFactor(metrics.cacheSpeedupFactor),
  };
}

export function buildTelemetryReport(
  entries: RunHistoryEntry[],
  now: Date = new Date(),
): TelemetryReport {
  return {
    schema: TELEMETRY_SCHEMA,
    generatedAt: now.toISOString(),
    note: REPORT_NOTE,
    runCount: entries.length,
    sessionMetrics: exportSessionMetrics(entries),
    runs: entries.map((entry) => ({
      id: entry.id,
      timestamp: isoOrNull(entry.timestamp),
      garmentTitle: entry.garmentTitle,
      source: runSourceLabel(entry),
      mode: entry.mode,
      cacheHit: entry.cacheHit,
      creditsUsed: entry.creditsUsed,
      resultUrl: safeHttpUrl(entry.resultUrl),
      timingsMs: exportTimings(entry.timingsMs),
      preflightSavings: {
        originalBytes: entry.preflightSavings.originalBytes,
        optimizedBytes: entry.preflightSavings.optimizedBytes,
        savedBytes: entry.preflightSavings.savedBytes,
        savedPercent: savedPercent(entry),
      },
    })),
  };
}

export function buildTelemetryJson(
  entries: RunHistoryEntry[],
  now: Date = new Date(),
): string {
  return `${JSON.stringify(buildTelemetryReport(entries, now), null, 2)}\n`;
}

function escapeCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

function formatUtc(timestamp: number | null): string {
  if (timestamp === null) {
    return "n/a";
  }
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "n/a";
  }
  return `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function average(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function formatAverage(values: number[]): string {
  const value = average(values);
  return value === null ? "n/a" : value.toFixed(1);
}

const SOURCE_ORDER: readonly RunSourceLabel[] = ["demo", "live", "cache_hit"];

export function buildTelemetryMarkdown(
  entries: RunHistoryEntry[],
  now: Date = new Date(),
): string {
  const report = buildTelemetryReport(entries, now);
  const lines: string[] = [];

  lines.push("# FitProof Studio — Telemetry report");
  lines.push("");
  lines.push(`- Schema: \`${report.schema}\``);
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(
    `- Runs recorded: ${report.runCount} (browser session history; metadata only — no photos or image bytes are stored)`,
  );
  lines.push(
    "- Labels: `demo` = simulated API flow with no AI image; `live` = Clothsy API call; `cache_hit` = served from the API SHA-256 cache for 0 credits.",
  );
  lines.push("");
  lines.push(
    "> Honesty note: missing values are shown as `n/a` and are never estimated or fabricated.",
  );
  lines.push("");

  lines.push("## Summary by source");
  lines.push("");
  lines.push(
    "| Source | Runs | Credits used | Avg total ms | Avg upload ms | Avg generation ms |",
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const source of SOURCE_ORDER) {
    const group = entries.filter((entry) => runSourceLabel(entry) === source);
    const credits = group.reduce((sum, entry) => sum + entry.creditsUsed, 0);
    lines.push(
      `| ${source} | ${group.length} | ${formatNumber(credits)} | ${formatAverage(
        group.map((entry) => entry.timingsMs.total),
      )} | ${formatAverage(
        group.map((entry) => entry.timingsMs.upload),
      )} | ${formatAverage(group.map((entry) => entry.timingsMs.generation))} |`,
    );
  }
  const totalCredits = entries.reduce((sum, entry) => sum + entry.creditsUsed, 0);
  lines.push(
    `| **total** | ${entries.length} | ${formatNumber(totalCredits)} | ${formatAverage(
      entries.map((entry) => entry.timingsMs.total),
    )} | ${formatAverage(
      entries.map((entry) => entry.timingsMs.upload),
    )} | ${formatAverage(entries.map((entry) => entry.timingsMs.generation))} |`,
  );
  lines.push("");

  lines.push("## Derived session metrics");
  lines.push("");
  const sessionMetrics = report.sessionMetrics;
  const coldAvgLabel =
    sessionMetrics.avgColdTotalMs === null
      ? "n/a"
      : `${formatNumber(sessionMetrics.avgColdTotalMs)} ms`;
  const hitAvgLabel =
    sessionMetrics.avgCacheHitTotalMs === null
      ? "n/a"
      : `${formatNumber(sessionMetrics.avgCacheHitTotalMs)} ms`;
  lines.push(
    `- Cache speedup factor: ${
      sessionMetrics.cacheSpeedupFactor === null
        ? "n/a"
        : `**${sessionMetrics.cacheSpeedupLabel}** (${coldAvgLabel} average non-cached total ÷ ${hitAvgLabel} average cache_hit total)`
    }`,
  );
  lines.push(
    `- Credits saved: **${sessionMetrics.creditsSaved}** (cache_hits count = saved upstream calls)`,
  );
  lines.push(
    `- Runs used for derived metrics: ${sessionMetrics.coldRuns} cold run(s), ${sessionMetrics.cacheHits} cache hit(s)`,
  );
  lines.push(
    "- Honesty rule: derived metrics appear only when recorded runs support them; fewer than 1 cold run and 1 cache hit yields `n/a`.",
  );
  lines.push("");

  lines.push("## Runs");
  lines.push("");
  if (report.runs.length === 0) {
    lines.push("No completed runs were recorded in this browser session.");
    lines.push("");
    return `${lines.join("\n")}\n`;
  }
  lines.push(
    "| # | Completed (UTC) | Garment title | Source | Mode | Cache hit | Credits | Total ms | Upload ms | Generation ms | Client pre-flight ms | Pre-flight saved | Result URL |",
  );
  lines.push(
    "| ---: | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
  );
  report.runs.forEach((run, index) => {
    const timestampLabel =
      run.timestamp === null
        ? "n/a"
        : formatUtc(new Date(run.timestamp).getTime());
    const preflightMs =
      run.timingsMs.clientPreflight === undefined
        ? "n/a"
        : formatNumber(run.timingsMs.clientPreflight);
    const percent = run.preflightSavings.savedPercent;
    const savedLabel = `${formatBytes(run.preflightSavings.savedBytes)} of ${formatBytes(
      run.preflightSavings.originalBytes,
    )}${percent === null ? "" : ` (${percent.toFixed(1)}%)`}`;
    lines.push(
      `| ${index + 1} | ${escapeCell(timestampLabel)} | ${escapeCell(
        run.garmentTitle,
      )} | ${run.source} | ${run.mode} | ${String(run.cacheHit)} | ${formatNumber(
        run.creditsUsed,
      )} | ${formatNumber(run.timingsMs.total)} | ${formatNumber(
        run.timingsMs.upload,
      )} | ${formatNumber(run.timingsMs.generation)} | ${preflightMs} | ${escapeCell(
        savedLabel,
      )} | ${escapeCell(run.resultUrl ?? "n/a")} |`,
    );
  });
  lines.push("");
  lines.push(
    "Pre-flight savings compare original file sizes with the browser-optimized uploads for both photos (client-side timing and bytes).",
  );
  lines.push("");
  return `${lines.join("\n")}\n`;
}

export function telemetryFilename(extension: "json" | "md", now: Date = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
  return `fitproof-telemetry-${stamp}.${extension}`;
}

/**
 * Triggers a client-side download and revokes the temporary Blob URL
 * immediately after the click is dispatched.
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  if (typeof document === "undefined") {
    return;
  }
  triggerBlobDownload(new Blob([content], { type: mimeType }), filename);
}
