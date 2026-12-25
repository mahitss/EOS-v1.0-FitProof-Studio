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
  /** Nearest-rank total-latency percentiles across all recorded runs. */
  p50TotalMs: number | null;
  p95TotalMs: number | null;
  /** Client-side pre-flight byte savings across all recorded runs. */
  preflightSavedBytes: number;
  preflightSavedPercent: number | null;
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
  "Browser session metadata only. demo = simulated API flow with no AI image; live = Clothsy API call; cache_hit = served from the API SHA-256 cache for 0 credits. Missing values are null and are never estimated or fabricated. Derived session metrics use only recorded runs: cacheSpeedupFactor = average non-cached total ms / average cache_hit total ms (null unless there is at least 1 cold run and 1 cache hit with a measurable >0 ms cache-hit average); creditsSaved = cache_hits count (saved upstream calls); p50TotalMs and p95TotalMs use the nearest-rank method over all recorded runs' total latency (null with no runs).";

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
    p50TotalMs: metrics.p50TotalMs,
    p95TotalMs: metrics.p95TotalMs,
    preflightSavedBytes: metrics.preflightSavedBytes,
    preflightSavedPercent: metrics.preflightSavedPercent,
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

/**
 * Renders a pure-CSS horizontal stacked waterfall bar for a single run's
 * timings (Pre-flight / Upload / Generation). Handles 0 ms cache hits
 * honestly without divide-by-zero or NaN.
 */
export function renderWaterfallBar(timings: ExportedTimingsMs): string {
  const total = Math.max(0, timings.total);
  const upload = Math.max(0, timings.upload);
  const generation = Math.max(0, timings.generation);
  const clientPreflight = Math.max(0, timings.clientPreflight ?? 0);

  // Shared denominator; always >= 1 so no divide-by-zero or NaN.
  const scale = Math.max(total, clientPreflight, upload + generation, 1);
  const widthPercent = (value: number) =>
    Math.min(100, Math.max(0, (value / scale) * 100));

  const preflightPct = widthPercent(clientPreflight);
  const uploadPct = widthPercent(upload);
  const generationPct = widthPercent(generation);
  const overheadPct = Math.max(
    0,
    Math.min(100, 100 - preflightPct - uploadPct - generationPct),
  );

  const totalIsZero = total === 0 && upload === 0 && generation === 0;

  return `
    <div class="waterfall-wrap">
      <div class="waterfall-label">Pre-flight · client</div>
      <div class="waterfall-track">
        <div class="waterfall-segment waterfall-preflight" style="width: ${preflightPct}%"></div>
        <div class="waterfall-segment waterfall-upload" style="width: ${uploadPct}%"></div>
        <div class="waterfall-segment waterfall-generation" style="width: ${generationPct}%"></div>
        <div class="waterfall-segment waterfall-overhead" style="width: ${overheadPct}%"></div>
      </div>
      <div class="waterfall-value">
        ${totalIsZero ? "0 ms cache hit" : formatNumber(total) + " ms"}
      </div>
    </div>
  `;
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
    `- Cold average total: ${
      sessionMetrics.avgColdTotalMs === null
        ? "n/a"
        : `${formatNumber(sessionMetrics.avgColdTotalMs)} ms`
    } · Cache-hit average total: ${hitAvgLabel}`,
  );
  lines.push(
    `- P50 total latency (nearest-rank, all runs): ${
      sessionMetrics.p50TotalMs === null
        ? "n/a"
        : `**${formatNumber(sessionMetrics.p50TotalMs)} ms**`
    }`,
  );
  lines.push(
    `- P95 total latency (nearest-rank, all runs): ${
      sessionMetrics.p95TotalMs === null
        ? "n/a"
        : `**${formatNumber(sessionMetrics.p95TotalMs)} ms**`
    }`,
  );
  lines.push(
    `- Pre-flight byte savings: **${formatBytes(sessionMetrics.preflightSavedBytes)}**${
      sessionMetrics.preflightSavedPercent === null
        ? ""
        : ` (${sessionMetrics.preflightSavedPercent.toFixed(1)}% of original bytes)`
    }`,
  );
  lines.push(
    `- Credits saved: **${sessionMetrics.creditsSaved}** (cache_hits count = saved upstream calls)`,
  );
  lines.push(
    `- Runs used for derived metrics: ${sessionMetrics.coldRuns} cold run(s), ${sessionMetrics.cacheHits} cache hit(s)`,
  );
  lines.push(
    "- Honesty rule: derived metrics appear only when recorded runs support them; fewer than 1 cold run and 1 cache hit, or a 0 ms cache-hit average, yields `n/a`.",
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

/**
 * Concise, honest Markdown snippet for the clipboard "Copy summary" action.
 * Contains only recorded session metrics; missing/unmeasurable values are n/a.
 */
export function buildJudgeSummaryMarkdown(
  entries: RunHistoryEntry[],
  now: Date = new Date(),
): string {
  const report = buildTelemetryReport(entries, now);
  const metrics = report.sessionMetrics;
  const p50 =
    metrics.p50TotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.p50TotalMs)} ms`;
  const p95 =
    metrics.p95TotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.p95TotalMs)} ms`;
  const speedup =
    metrics.cacheSpeedupFactor === null
      ? "n/a"
      : metrics.cacheSpeedupLabel;
  const preflight = `${formatBytes(metrics.preflightSavedBytes)}${
    metrics.preflightSavedPercent === null
      ? ""
      : ` (${metrics.preflightSavedPercent.toFixed(1)}% of original bytes)`
  }`;
  return [
    "# FitProof Studio — Judge benchmark summary",
    "",
    `Generated: ${report.generatedAt} · Schema: \`${report.schema}\``,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Runs | ${report.runCount} |`,
    `| Cold runs | ${metrics.coldRuns} |`,
    `| Cache hits | ${metrics.cacheHits} |`,
    `| P50 total latency (nearest-rank) | ${p50} |`,
    `| P95 total latency (nearest-rank) | ${p95} |`,
    `| Cache speedup | ${speedup} |`,
    `| Credits saved | ${metrics.creditsSaved} |`,
    `| Pre-flight byte savings | ${preflight} |`,
    "",
    "Honesty: `demo` = simulated API flow with no AI image; `live` = Clothsy API call; `cache_hit` = served from the API SHA-256 cache for 0 credits. Missing values are `n/a` and never estimated or fabricated. P50/P95 use the nearest-rank method over all recorded runs; cache speedup is `n/a` unless there is at least 1 cold run and 1 cache hit with a measurable >0 ms cache-hit average.",
    "",
  ].join("\n");
}

/**
 * Strict HTML entity escaper for every dynamic string interpolated into the
 * self-contained HTML benchmark report. Escapes &, <, >, ", and '.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildTelemetryHtml(
  entries: RunHistoryEntry[],
  now: Date = new Date(),
): string {
  const report = buildTelemetryReport(entries, now);
  const metrics = report.sessionMetrics;
  const coldAvgLabel =
    metrics.avgColdTotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.avgColdTotalMs)} ms`;
  const hitAvgLabel =
    metrics.avgCacheHitTotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.avgCacheHitTotalMs)} ms`;
  const speedupDetail =
    metrics.cacheSpeedupFactor === null
      ? metrics.avgColdTotalMs !== null && metrics.avgCacheHitTotalMs !== null
        ? "cache-hit average was 0 ms — speedup is not measurable without fabricating"
        : "needs at least 1 cold run and 1 cache hit"
      : `${coldAvgLabel} average non-cached total ÷ ${hitAvgLabel} average cache_hit total`;
  const p50Label =
    metrics.p50TotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.p50TotalMs)} ms`;
  const p95Label =
    metrics.p95TotalMs === null
      ? "n/a"
      : `${formatNumber(metrics.p95TotalMs)} ms`;
  const preflightPercentLabel =
    metrics.preflightSavedPercent === null
      ? "n/a reduction of original bytes"
      : `${metrics.preflightSavedPercent.toFixed(1)}% reduction of original bytes`;

  const sourceRows = SOURCE_ORDER.map((source) => {
    const group = entries.filter((entry) => runSourceLabel(entry) === source);
    const credits = group.reduce((sum, entry) => sum + entry.creditsUsed, 0);
    return `<tr>
          <td><span class="tag tag-${source}">${escapeHtml(source)}</span></td>
          <td class="num">${escapeHtml(String(group.length))}</td>
          <td class="num">${escapeHtml(formatNumber(credits))}</td>
          <td class="num">${escapeHtml(formatAverage(group.map((entry) => entry.timingsMs.total)))}</td>
          <td class="num">${escapeHtml(formatAverage(group.map((entry) => entry.timingsMs.upload)))}</td>
          <td class="num">${escapeHtml(formatAverage(group.map((entry) => entry.timingsMs.generation)))}</td>
        </tr>`;
  }).join("\n        ");

  const totalCredits = entries.reduce((sum, entry) => sum + entry.creditsUsed, 0);

  const runRows = report.runs
    .map((run, index) => {
      const completedLabel =
        run.timestamp === null
          ? "n/a"
          : formatUtc(new Date(run.timestamp).getTime());
      const preflightMs =
        run.timingsMs.clientPreflight === undefined
          ? "n/a"
          : `${formatNumber(run.timingsMs.clientPreflight)} ms`;
      const percent = run.preflightSavings.savedPercent;
      const savedLabel = `${formatBytes(run.preflightSavings.savedBytes)} of ${formatBytes(
        run.preflightSavings.originalBytes,
      )}${percent === null ? "" : ` (${percent.toFixed(1)}%)`}`;
      // Re-validate every result URL through safeHttpUrl before it can become
      // an href; non-http(s) or malformed values render as n/a.
      const verifiedUrl =
        run.resultUrl === null ? null : safeHttpUrl(run.resultUrl);
      const resultCell =
        verifiedUrl === null
          ? '<span class="muted">n/a</span>'
          : `<a href="${escapeHtml(verifiedUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(verifiedUrl)}</a>`;
      return `<tr>
          <td class="num">${escapeHtml(String(index + 1))}</td>
          <td class="mono">${escapeHtml(completedLabel)}</td>
          <td class="title-cell">${escapeHtml(run.garmentTitle)}</td>
          <td><span class="tag tag-${escapeHtml(run.source)}">${escapeHtml(run.source)}</span></td>
          <td>${escapeHtml(run.mode)}</td>
          <td>${escapeHtml(String(run.cacheHit))}</td>
          <td class="num">${escapeHtml(formatNumber(run.timingsMs.total))}</td>
          <td class="num">${escapeHtml(formatNumber(run.timingsMs.upload))}</td>
          <td class="num">${escapeHtml(formatNumber(run.timingsMs.generation))}</td>
          <td class="waterfall-cell">${renderWaterfallBar(run.timingsMs)}</td>
          <td class="num">${escapeHtml(preflightMs)}</td>
          <td class="num">${escapeHtml(formatNumber(run.creditsUsed))}</td>
          <td>${escapeHtml(savedLabel)}</td>
          <td class="url-cell">${resultCell}</td>
        </tr>`;
    })
    .join("\n        ");

  const runsContent =
    report.runs.length === 0
      ? `<p class="empty">No completed runs were recorded in this browser session.</p>`
      : `<div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Completed (UTC)</th>
            <th scope="col">Garment title</th>
            <th scope="col">Source</th>
            <th scope="col">Mode</th>
            <th scope="col">Cache hit</th>
            <th scope="col">Total ms</th>
            <th scope="col">Upload ms</th>
            <th scope="col">Generation ms</th>
            <th scope="col">Waterfall</th>
            <th scope="col">Client pre-flight ms</th>
            <th scope="col">Credits</th>
            <th scope="col">Pre-flight savings</th>
            <th scope="col">Result URL</th>
          </tr>
        </thead>
        <tbody>
        ${runRows}
        </tbody>
      </table>
    </div>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>FitProof Studio — Telemetry benchmark report</title>
  <style>
    :root {
      color-scheme: dark;
      --ink: #0c0c0b;
      --ink-2: #131311;
      --ink-3: #1a1a17;
      --paper: #f2eee3;
      --acid: #d7ff45;
      --coral: #ff6b4a;
      --amber: #fbbf24;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      background: var(--ink);
      color: var(--paper);
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 14px;
      line-height: 1.55;
      padding: 32px 20px 48px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .shell { max-width: 1180px; margin: 0 auto; }
    .mono { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; }
    header { border-bottom: 1px solid rgba(242, 238, 227, 0.14); padding-bottom: 20px; margin-bottom: 24px; }
    .eyebrow {
      margin: 0 0 8px;
      font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
      font-size: 10px;
      letter-spacing: 0.24em;
      text-transform: uppercase;
      color: rgba(242, 238, 227, 0.5);
    }
    h1 {
      margin: 0;
      font-family: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif;
      font-size: 38px;
      line-height: 1.02;
      letter-spacing: -0.02em;
      font-weight: 600;
    }
    h1 em { color: var(--acid); font-style: italic; }
    .meta { margin: 12px 0 0; font-size: 12px; color: rgba(242, 238, 227, 0.55); }
    .meta span { margin-right: 18px; }
    h2 {
      margin: 32px 0 10px;
      font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace;
      font-size: 11px;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: rgba(242, 238, 227, 0.5);
    }
    .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; background: rgba(242, 238, 227, 0.12); border: 1px solid rgba(242, 238, 227, 0.12); border-radius: 8px; overflow: hidden; }
    .metric { background: var(--ink-2); padding: 16px; min-width: 0; }
    .metric .label { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; font-size: 9px; letter-spacing: 0.18em; text-transform: uppercase; color: rgba(242, 238, 227, 0.42); }
    .metric .value { margin-top: 6px; font-family: "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif; font-size: 30px; line-height: 1; color: var(--acid); font-weight: 600; overflow-wrap: anywhere; }
    .metric .value.paper { color: var(--paper); }
    .metric .sub { margin-top: 6px; font-size: 11px; line-height: 1.4; color: rgba(242, 238, 227, 0.42); }
    .note { margin: 14px 0 0; border: 1px solid rgba(215, 255, 69, 0.28); background: rgba(215, 255, 69, 0.05); border-radius: 8px; padding: 12px 14px; font-size: 12px; line-height: 1.6; color: rgba(242, 238, 227, 0.72); }
    .note strong { color: var(--acid); font-weight: 600; }
    .table-wrap { overflow-x: auto; border: 1px solid rgba(242, 238, 227, 0.12); border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 9px 10px; text-align: left; vertical-align: top; border-bottom: 1px solid rgba(242, 238, 227, 0.08); }
    th { background: var(--ink-3); font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; font-size: 9px; letter-spacing: 0.12em; text-transform: uppercase; color: rgba(242, 238, 227, 0.5); white-space: nowrap; }
    tbody tr:last-child td { border-bottom: 0; }
    tbody tr:nth-child(even) { background: rgba(242, 238, 227, 0.02); }
    td.num, th.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    td.mono { white-space: nowrap; color: rgba(242, 238, 227, 0.6); }
    .title-cell { min-width: 180px; max-width: 280px; color: var(--paper); font-weight: 500; overflow-wrap: anywhere; }
    .url-cell { min-width: 180px; max-width: 300px; overflow-wrap: anywhere; }
    td a { color: var(--acid); text-decoration: underline; text-underline-offset: 3px; }
    .muted { color: rgba(242, 238, 227, 0.35); }
    .tag { display: inline-block; border-radius: 4px; padding: 2px 6px; font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; font-size: 10px; letter-spacing: 0.06em; border: 1px solid rgba(242, 238, 227, 0.22); color: rgba(242, 238, 227, 0.75); white-space: nowrap; }
    .tag-demo { border-color: rgba(251, 191, 36, 0.45); color: var(--amber); }
    .tag-live { border-color: rgba(215, 255, 69, 0.5); color: var(--acid); }
    .tag-cache_hit { border-color: rgba(242, 238, 227, 0.24); color: rgba(242, 238, 227, 0.65); }
    .empty { border: 1px dashed rgba(242, 238, 227, 0.2); border-radius: 8px; padding: 24px; text-align: center; color: rgba(242, 238, 227, 0.5); }
    .footnote { margin: 16px 0 0; font-size: 11px; line-height: 1.6; color: rgba(242, 238, 227, 0.42); }
    footer { margin-top: 32px; border-top: 1px solid rgba(242, 238, 227, 0.12); padding-top: 14px; font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; font-size: 9px; letter-spacing: 0.18em; text-transform: uppercase; color: rgba(242, 238, 227, 0.32); }
    .waterfall-wrap { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace; font-size: 10px; }
    .waterfall-label { color: rgba(242, 238, 227, 0.45); margin-bottom: 2px; }
    .waterfall-track { height: 6px; width: 100%; background: rgba(242, 238, 227, 0.10); border-radius: 3px; overflow: hidden; display: flex; }
    .waterfall-segment { height: 100%; }
    .waterfall-segment.waterfall-preflight { background: rgba(242, 238, 227, 0.50); }
    .waterfall-segment.waterfall-upload { background: var(--acid); }
    .waterfall-segment.waterfall-generation { background: var(--coral); }
    .waterfall-segment.waterfall-overhead { background: rgba(242, 238, 227, 0.20); }
    .waterfall-value { color: rgba(242, 238, 227, 0.70); margin-top: 2px; }
    @media (max-width: 760px) {
      body { padding: 20px 12px 32px; }
      h1 { font-size: 30px; }
      .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media print {
      body { padding: 0; }
      .table-wrap { overflow: visible; }
      tr, .metric { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header>
      <p class="eyebrow">FitProof Studio · Try-on commerce</p>
      <h1>Telemetry <em>benchmark</em> report</h1>
      <p class="meta">
        <span>Schema: <strong class="mono">${escapeHtml(report.schema)}</strong></span>
        <span>Generated: <strong class="mono">${escapeHtml(report.generatedAt)}</strong></span>
        <span>Runs recorded: <strong>${escapeHtml(String(report.runCount))}</strong></span>
      </p>
    </header>

    <main>
      <h2>Session metrics summary</h2>
      <section class="metrics" aria-label="Session metrics summary">
        <div class="metric">
          <div class="label">Cold / non-cached runs</div>
          <div class="value">${escapeHtml(String(metrics.coldRuns))}</div>
          <div class="sub">Recorded runs without a cache hit</div>
        </div>
        <div class="metric">
          <div class="label">Cache hits</div>
          <div class="value paper">${escapeHtml(String(metrics.cacheHits))}</div>
          <div class="sub">Served from the API SHA-256 cache for 0 credits</div>
        </div>
        <div class="metric">
          <div class="label">Credits saved</div>
          <div class="value">${escapeHtml(String(metrics.creditsSaved))}</div>
          <div class="sub">cache_hits count = saved upstream calls</div>
        </div>
        <div class="metric">
          <div class="label">Cache speedup</div>
          <div class="value">${escapeHtml(metrics.cacheSpeedupLabel)}</div>
          <div class="sub">${escapeHtml(speedupDetail)}</div>
        </div>
        <div class="metric">
          <div class="label">P50 total latency</div>
          <div class="value paper">${escapeHtml(p50Label)}</div>
          <div class="sub">Nearest-rank across all recorded runs</div>
        </div>
        <div class="metric">
          <div class="label">P95 total latency</div>
          <div class="value paper">${escapeHtml(p95Label)}</div>
          <div class="sub">Nearest-rank across all recorded runs</div>
        </div>
        <div class="metric">
          <div class="label">Pre-flight bytes saved</div>
          <div class="value">${escapeHtml(`${formatBytes(metrics.preflightSavedBytes)}`)}</div>
          <div class="sub">${escapeHtml(preflightPercentLabel)}</div>
        </div>
        <div class="metric">
          <div class="label">Cold vs. cache-hit avg</div>
          <div class="value paper">${escapeHtml(`${coldAvgLabel} / ${hitAvgLabel}`)}</div>
          <div class="sub">${escapeHtml(`${metrics.coldRuns} cold run(s) · ${metrics.cacheHits} cache hit(s)`)}</div>
        </div>
      </section>

      <p class="note">
        <strong>Honest labeling:</strong> <strong>demo</strong> = simulated API flow with no AI image generated;
        <strong>live</strong> = real Clothsy API call; <strong>cache_hit</strong> = served from the API SHA-256 cache for 0 credits
        (<span class="mono">mode</span> still records whether the API ran in demo or live mode). Derived metrics appear only when
        recorded runs support them (cacheSpeedupFactor = average non-cached total ms ÷ average cache_hit total ms, shown as n/a
        unless there is at least 1 cold run and 1 cache hit with a measurable &gt;0 ms cache-hit average). p50TotalMs and p95TotalMs use the nearest-rank method over all
        recorded runs' total latency and are shown as n/a with no runs. Missing values are shown as n/a and are never estimated or
        fabricated. This report contains browser session metadata only — no photos or image bytes are stored.
      </p>

      <h2>Summary by source</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col" class="num">Runs</th>
              <th scope="col" class="num">Credits used</th>
              <th scope="col" class="num">Avg total ms</th>
              <th scope="col" class="num">Avg upload ms</th>
              <th scope="col" class="num">Avg generation ms</th>
            </tr>
          </thead>
          <tbody>
        ${sourceRows}
            <tr>
              <td><strong>total</strong></td>
              <td class="num"><strong>${escapeHtml(String(entries.length))}</strong></td>
              <td class="num"><strong>${escapeHtml(formatNumber(totalCredits))}</strong></td>
              <td class="num"><strong>${escapeHtml(formatAverage(entries.map((entry) => entry.timingsMs.total)))}</strong></td>
              <td class="num"><strong>${escapeHtml(formatAverage(entries.map((entry) => entry.timingsMs.upload)))}</strong></td>
              <td class="num"><strong>${escapeHtml(formatAverage(entries.map((entry) => entry.timingsMs.generation)))}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Full runs table</h2>
      ${runsContent}

      <p class="footnote">
        Pre-flight savings compare original file sizes with the browser-optimized uploads for both photos (client-side timing and bytes).
        Result URLs are validated as absolute http(s) URLs through safeHttpUrl before rendering; missing or invalid values are shown as n/a.
      </p>
    </main>

    <footer>FitProof Studio — self-contained benchmark report · ${escapeHtml(report.schema)}</footer>
  </div>
</body>
</html>
`;
}

export function telemetryFilename(
  extension: "json" | "md" | "html",
  now: Date = new Date(),
): string {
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
