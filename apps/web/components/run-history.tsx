"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, StatCell, type BadgeTone } from "@/components/ui";
import { FadeImage } from "@/components/fade-image";
import { EditorialEmptyState } from "@/components/editorial-empty-state";
import { LatencyWaterfall } from "@/components/latency-waterfall";
import {
  formatBytes,
  formatDuration,
  safeHttpUrl,
  classNames,
} from "@/lib/format";
import {
  runSourceLabel,
  type RunHistoryEntry,
  type RunSourceLabel,
} from "@/lib/history";
import {
  deriveSessionMetrics,
  formatLatencyMs,
  formatSpeedupFactor,
} from "@/lib/session-metrics";
import {
  buildJudgeSummaryMarkdown,
  buildTelemetryHtml,
  buildTelemetryJson,
  buildTelemetryMarkdown,
  downloadTextFile,
  telemetryFilename,
} from "@/lib/telemetry-export";
import {
  buildSnapshotHash,
  type SnapshotSummary,
} from "@/lib/snapshot";
import type { ApiMode } from "@/lib/types";

export type BenchmarkControl = {
  /** API mode reported by /healthz or /api/stats; null until known. */
  backendMode: ApiMode | null;
  /** Inputs ready, consent checked, and no run in flight. */
  eligible: boolean;
  running: boolean;
  pass: number;
  total: number;
  message: string | null;
  disabledReason: string | null;
};

type RunHistoryProps = {
  runs: RunHistoryEntry[];
  onClear: () => void;
  benchmark?: BenchmarkControl;
  onRunBenchmark?: () => void;
  /** Loads sample pair 1 from an empty history. */
  onLoadSample?: () => void;
  /** Reports tactile confirmations such as a copied #snapshot= link. */
  onToast?: (message: string) => void;
};

const SOURCE_BADGES: Record<RunSourceLabel, { tone: BadgeTone; label: string }> = {
  demo: { tone: "amber", label: "demo" },
  live: { tone: "acid", label: "live" },
  cache_hit: { tone: "neutral", label: "cache_hit" },
};

function formatUtcTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "Unknown time";
  }
  return `${date.toISOString().slice(0, 19).replace("T", " ")} UTC`;
}

function formatSignedNumber(delta: number): string {
  const rounded = Math.round(delta * 10) / 10;
  if (rounded === 0) {
    return "0";
  }
  return `${rounded > 0 ? "+" : ""}${rounded}`;
}

function formatSignedMs(delta: number): string {
  const value = formatSignedNumber(delta);
  return value === "0" ? "0 ms" : `${value} ms`;
}

function describeTitleDiff(
  a: RunHistoryEntry,
  b: RunHistoryEntry,
): { same: boolean; text: string } {
  const titleA = a.garmentTitle.trim();
  const titleB = b.garmentTitle.trim();
  if (titleA === titleB) {
    return { same: true, text: `Same title: ${titleA}` };
  }
  return { same: false, text: `A: ${titleA} → B: ${titleB}` };
}

function ResultImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] leading-4 text-paper/40">
        Result image unavailable — the link may have expired.
      </div>
    );
  }
  return (
    <FadeImage
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

function AbComparisonDrawer({
  a,
  b,
  onClose,
}: {
  a: RunHistoryEntry;
  b: RunHistoryEntry;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const titleDiff = describeTitleDiff(a, b);
  const latencyDelta = b.timingsMs.total - a.timingsMs.total;
  const creditsDelta = b.creditsUsed - a.creditsUsed;
  const pair: Array<{ label: "A" | "B"; run: RunHistoryEntry }> = [
    { label: "A", run: a },
    { label: "B", run: b },
  ];

  return (
    <aside
      role="region"
      aria-label="A/B comparison"
      className="fixed inset-x-3 bottom-3 z-40 max-h-[85vh] overflow-y-auto rounded-lg border border-acid/35 bg-ink-2 shadow-2xl shadow-black/70 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[46rem] sm:max-w-[calc(100vw-3rem)]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-paper/10 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
            A/B comparison
          </p>
          <h3 className="mt-1 font-display text-xl leading-tight text-paper sm:text-2xl">
            Run A vs Run B
          </h3>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onClose}
          className="inline-flex h-8 shrink-0 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          Close
        </button>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        <dl className="grid gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 sm:grid-cols-3">
          <div className="min-w-0 bg-ink px-3 py-2.5">
            <dt className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
              Title diff
            </dt>
            <dd className="mt-1 break-words text-sm leading-5 text-paper/85">
              {titleDiff.text}
            </dd>
          </div>
          <div className="min-w-0 bg-ink px-3 py-2.5">
            <dt className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
              Latency delta (B - A)
            </dt>
            <dd className="mt-1 font-display text-xl leading-none text-acid">
              {formatSignedMs(latencyDelta)}
            </dd>
            <dd className="mt-1 font-mono text-[10px] leading-4 text-paper/40">
              A {formatDuration(a.timingsMs.total)} · B{" "}
              {formatDuration(b.timingsMs.total)}
            </dd>
          </div>
          <div className="min-w-0 bg-ink px-3 py-2.5">
            <dt className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
              Credits used
            </dt>
            <dd className="mt-1 font-display text-xl leading-none text-paper">
              A {a.creditsUsed} · B {b.creditsUsed}
            </dd>
            <dd className="mt-1 font-mono text-[10px] leading-4 text-paper/40">
              delta {formatSignedNumber(creditsDelta)}
            </dd>
          </div>
        </dl>

        <div className="grid grid-cols-2 gap-3">
          {pair.map(({ label, run }) => {
            const source = runSourceLabel(run);
            const badge = SOURCE_BADGES[source];
            const liveUrl =
              run.mode === "live" ? safeHttpUrl(run.resultUrl) : null;
            const preflightMs = run.timingsMs.client_preflight;
            return (
              <div
                key={`${label}-${run.id}`}
                className="min-w-0 rounded-md border border-paper/10 bg-ink p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-acid/50 bg-acid/10 font-mono text-[10px] font-semibold text-acid">
                    {label}
                  </span>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                  {run.cacheHit ? (
                    <Badge tone="outline">mode: {run.mode}</Badge>
                  ) : null}
                </div>
                <p className="mt-2 break-words text-sm font-medium leading-5 text-paper">
                  {run.garmentTitle}
                </p>
                <p className="mt-0.5 font-mono text-[10px] leading-4 text-paper/40">
                  {formatUtcTimestamp(run.timestamp)}
                </p>

                <div className="mt-2 aspect-[4/5] overflow-hidden rounded-sm border border-paper/10 bg-ink-3">
                  {liveUrl !== null ? (
                    <ResultImage
                      key={liveUrl}
                      src={liveUrl}
                      alt={`Run ${label} AI try-on result for ${run.garmentTitle}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-1 px-2 text-center">
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper/35">
                        {run.mode === "demo"
                          ? "Demo run · no image"
                          : "No result URL"}
                      </span>
                      <span className="text-[11px] leading-4 text-paper/40">
                        No live result image is available — nothing is
                        fabricated.
                      </span>
                    </div>
                  )}
                </div>

                {liveUrl !== null ? (
                  <a
                    href={liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block font-mono text-[10px] uppercase tracking-[0.14em] text-acid underline underline-offset-4 transition-colors hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
                  >
                    Open result ↗
                  </a>
                ) : null}

                <LatencyWaterfall
                  timings={run.timingsMs}
                  cacheHit={run.cacheHit}
                  title={`Run ${label} waterfall`}
                  className="mt-3"
                />

                <dl className="mt-3 space-y-1 border-t border-paper/10 pt-2 font-mono text-[10px] leading-4">
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">latency</dt>
                    <dd className="text-right text-paper/75">
                      {formatDuration(run.timingsMs.total)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">upload</dt>
                    <dd className="text-right text-paper/75">
                      {formatDuration(run.timingsMs.upload)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">generation</dt>
                    <dd className="text-right text-paper/75">
                      {formatDuration(run.timingsMs.generation)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">pre-flight</dt>
                    <dd className="text-right text-paper/75">
                      {preflightMs !== undefined
                        ? formatDuration(preflightMs)
                        : "n/a"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">credits</dt>
                    <dd className="text-right text-paper/75">
                      {run.creditsUsed}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">cache_hit</dt>
                    <dd className="text-right text-paper/75">
                      {String(run.cacheHit)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-paper/40">pre-flight saved</dt>
                    <dd className="text-right text-paper/75">
                      {formatBytes(run.preflightSavings.savedBytes)}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>

        <p className="text-[11px] leading-4 text-paper/40">
          Metadata only — photos and image bytes are never stored in history.
          Side-by-side images load from the API&apos;s live result URL when one
          is present.
        </p>
      </div>
    </aside>
  );
}

export function RunHistory({
  runs,
  onClear,
  benchmark,
  onRunBenchmark,
  onLoadSample,
  onToast,
}: RunHistoryProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const clearConfirmTimerRef = useRef<number | null>(null);
  const closeComparison = useCallback(() => setSelectedIds([]), []);
  const metrics = deriveSessionMetrics(runs);
  const speedupLabel = formatSpeedupFactor(metrics.cacheSpeedupFactor);
  const speedupDetail =
    metrics.avgColdTotalMs !== null && metrics.avgCacheHitTotalMs !== null
      ? metrics.avgCacheHitTotalMs > 0
        ? `${formatDuration(metrics.avgColdTotalMs)} ÷ ${formatDuration(metrics.avgCacheHitTotalMs)} avg`
        : "cache-hit avg 0 ms — speedup unmeasurable"
      : "needs ≥1 cold run + ≥1 cache hit";
  const coldVsHitLabel =
    metrics.avgColdTotalMs !== null && metrics.avgCacheHitTotalMs !== null
      ? `${formatDuration(metrics.avgColdTotalMs)} / ${formatDuration(metrics.avgCacheHitTotalMs)}`
      : "—";
  const preflightPercentDetail =
    metrics.preflightSavedPercent === null
      ? `${metrics.totalRuns} recorded run${metrics.totalRuns === 1 ? "" : "s"}`
      : `${metrics.preflightSavedPercent.toFixed(1)}% of original bytes · ${metrics.totalRuns} run${metrics.totalRuns === 1 ? "" : "s"}`;
  const benchmarkMode = benchmark?.backendMode ?? null;
  const benchmarkLive = benchmarkMode === "live";
  const benchmarkReady =
    benchmark !== undefined &&
    benchmarkMode === "demo" &&
    benchmark.eligible &&
    !benchmark.running;
  const benchmarkLabel = benchmarkLive
    ? "Demo mode only"
    : benchmark?.running
      ? `Benchmarking ${benchmark.pass}/${benchmark.total}…`
      : "Run 3× Benchmark";
  const benchmarkTitle = benchmarkLive
    ? "The API is in live mode — the 3-pass benchmark only runs in demo mode so it never spends live Clothsy credits."
    : benchmarkMode === null
      ? "Waiting for the API mode from /healthz or /api/stats."
      : benchmark?.running
        ? "Benchmark in progress — 1 cold run followed by 2 repeat runs."
        : (benchmark?.disabledReason ??
          "Demo-only: 1 cold run + 2 repeat runs through the real pipeline (never calls Clothsy).");

  const activeSelection = selectedIds
    .map((id) => runs.find((run) => run.id === id))
    .filter((run): run is RunHistoryEntry => run !== undefined)
    .slice(0, 2);
  const selectionFull = activeSelection.length >= 2;

  function toggleSelection(id: string): void {
    setSelectedIds((previous) => {
      const current = previous
        .filter((selectedId) => runs.some((run) => run.id === selectedId))
        .slice(0, 2);
      if (current.includes(id)) {
        return current.filter((selectedId) => selectedId !== id);
      }
      if (current.length >= 2) {
        return current;
      }
      return [...current, id];
    });
  }

  function handleExport(format: "json" | "md" | "html"): void {
    const now = new Date();
    if (format === "json") {
      const filename = telemetryFilename("json", now);
      downloadTextFile(
        filename,
        buildTelemetryJson(runs, now),
        "application/json;charset=utf-8",
      );
      setLastExport(`Exported ${filename}`);
      return;
    }
    if (format === "html") {
      const filename = telemetryFilename("html", now);
      downloadTextFile(
        filename,
        buildTelemetryHtml(runs, now),
        "text/html;charset=utf-8",
      );
      setLastExport(`Exported ${filename}`);
      return;
    }
    const filename = telemetryFilename("md", now);
    downloadTextFile(
      filename,
      buildTelemetryMarkdown(runs, now),
      "text/markdown;charset=utf-8",
    );
    setLastExport(`Exported ${filename}`);
  }

  function clearArmTimer(): void {
    if (clearConfirmTimerRef.current !== null) {
      window.clearTimeout(clearConfirmTimerRef.current);
      clearConfirmTimerRef.current = null;
    }
  }

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      if (clearConfirmTimerRef.current !== null) {
        window.clearTimeout(clearConfirmTimerRef.current);
        clearConfirmTimerRef.current = null;
      }
    },
    [],
  );

  async function handleCopySummary(): Promise<void> {
    if (runs.length === 0) {
      return;
    }
    const markdown = buildJudgeSummaryMarkdown(runs);
    try {
      if (
        typeof navigator === "undefined" ||
        navigator.clipboard === undefined ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(markdown);
      setCopyState("copied");
      setLastExport("Copied Judge summary to clipboard");
    } catch {
      setCopyState("failed");
      setLastExport("Copy failed — clipboard unavailable in this browser");
    } finally {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopyState("idle");
      }, 2000);
    }
  }

  async function handleCopySnapshotLink(): Promise<void> {
    if (runs.length === 0) {
      return;
    }
    const metrics = deriveSessionMetrics(runs);
    const summary: SnapshotSummary = {
      version: "1",
      mode: benchmark?.backendMode === "live" ? "live" : "demo",
      runs: metrics.totalRuns,
      coldRuns: metrics.coldRuns,
      cacheHits: metrics.cacheHits,
      p50TotalMs: metrics.p50TotalMs,
      p95TotalMs: metrics.p95TotalMs,
      speedupLabel: formatSpeedupFactor(metrics.cacheSpeedupFactor),
      creditsSaved: metrics.creditsSaved,
      preflightSavedBytes: metrics.preflightSavedBytes,
      preflightSavedPct: metrics.preflightSavedPercent,
      generatedAt: Date.now(),
    };
    const hash = buildSnapshotHash(summary);
    if (hash === null) {
      setSnapshotStatus("Snapshot too large to copy.");
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      if (
        typeof navigator === "undefined" ||
        navigator.clipboard === undefined ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(url);
      setSnapshotStatus("Copied snapshot link to clipboard.");
      onToast?.("#snapshot= link copied");
    } catch {
      setSnapshotStatus("Copy failed — clipboard unavailable in this browser.");
    }
  }

  function handleArmClear(): void {
    if (runs.length === 0 || (benchmark?.running ?? false)) {
      return;
    }
    setConfirmingClear(true);
    clearArmTimer();
    // Inline 2-step confirm: auto-cancel if the user does not confirm within 4 s.
    clearConfirmTimerRef.current = window.setTimeout(() => {
      clearConfirmTimerRef.current = null;
      setConfirmingClear(false);
    }, 4000);
  }

  function handleCancelClear(): void {
    clearArmTimer();
    setConfirmingClear(false);
  }

  function handleClear(): void {
    clearArmTimer();
    setConfirmingClear(false);
    setSelectedIds([]);
    setLastExport(null);
    setCopyState("idle");
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    onClear();
  }

  const selectionHint =
    activeSelection.length === 2
      ? "2 selected — A/B comparison open."
      : activeSelection.length === 1
        ? "1 of 2 selected — pick one more run to compare."
        : "Select any 2 runs to open A/B comparison (first is A, second is B).";

  return (
    <div className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
          {runs.length} / 20 runs saved
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {benchmark !== undefined ? (
            <button
              type="button"
              onClick={onRunBenchmark}
              disabled={!benchmarkReady}
              aria-busy={benchmark.running}
              title={benchmarkTitle}
              className={classNames(
                "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40",
                benchmarkReady
                  ? "border-acid/50 bg-acid/10 text-acid hover:bg-acid hover:text-ink"
                  : "border-paper/20 text-paper/75",
              )}
            >
              {benchmark.running ? (
                <span
                  aria-hidden="true"
                  className="h-3 w-3 animate-spin rounded-full border-2 border-paper/25 border-t-current"
                />
              ) : null}
              {benchmarkLabel}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => handleExport("json")}
            disabled={runs.length === 0}
            className="inline-flex h-8 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/75 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => handleExport("md")}
            disabled={runs.length === 0}
            className="inline-flex h-8 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/75 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
          >
            Export Markdown
          </button>
          <button
            type="button"
            onClick={() => handleExport("html")}
            disabled={runs.length === 0}
            title="Self-contained printable HTML report — no external fonts or scripts"
            className="inline-flex h-8 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/75 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
          >
            Export HTML
          </button>
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            disabled={runs.length === 0}
            title="Copy an honest Markdown benchmark summary of session metrics to the clipboard"
            className={classNames(
              "inline-flex h-8 items-center rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40",
              copyState === "copied"
                ? "border-acid/60 bg-acid/10 text-acid"
                : copyState === "failed"
                  ? "border-coral/50 text-coral"
                  : "border-paper/20 text-paper/75 hover:border-acid hover:text-acid",
            )}
          >
            {copyState === "copied"
              ? "Copied ✓"
              : copyState === "failed"
                ? "Copy failed"
                : "Copy summary"}
          </button>
          <button
            type="button"
            onClick={() => void handleCopySnapshotLink()}
            disabled={runs.length === 0}
            title="Copy a read-only session snapshot link (#snapshot=...) to the clipboard"
            className={classNames(
              "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40",
              snapshotStatus === "Copied snapshot link to clipboard."
                ? "border-acid/60 bg-acid/10 text-acid"
                : snapshotStatus === "Copy failed — clipboard unavailable in this browser."
                  ? "border-coral/50 text-coral"
                  : "border-paper/20 text-paper/75 hover:border-acid hover:text-acid",
            )}
          >
            {snapshotStatus === "Copied snapshot link to clipboard."
              ? "Snapshot copied ✓"
              : "Copy snapshot link"}
          </button>
          {confirmingClear ? (
            <div
              role="group"
              aria-label="Confirm clear history"
              data-clear-confirm="true"
              className="inline-flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                onClick={handleClear}
                disabled={runs.length === 0 || (benchmark?.running ?? false)}
                title="Permanently erase stored run history from this browser"
                className="inline-flex h-8 items-center rounded-sm border border-coral/60 bg-coral/15 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-coral transition-colors hover:bg-coral hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
              >
                Confirm clear
              </button>
              <button
                type="button"
                onClick={handleCancelClear}
                className="inline-flex h-8 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-paper/45 hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleArmClear}
              disabled={runs.length === 0 || (benchmark?.running ?? false)}
              title="Clear stored run history (asks for inline confirmation first)"
              className="inline-flex h-8 items-center rounded-sm border border-paper/15 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/55 transition-colors hover:border-coral/50 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear history
            </button>
          )}
        </div>
      </div>

      <p className="mt-2 text-xs leading-5 text-paper/45" aria-live="polite">
        {selectionHint}
        {lastExport !== null ? ` ${lastExport}.` : ""}
      </p>
      {snapshotStatus !== null ? (
        <p className="mt-2 text-xs leading-5 text-paper/50" aria-live="polite">
          {snapshotStatus}
        </p>
      ) : null}
      {confirmingClear ? (
        <p
          role="status"
          aria-live="assertive"
          className="mt-2 text-xs leading-5 text-coral"
        >
          Clear history armed — press Confirm clear to erase {runs.length} saved
          run{runs.length === 1 ? "" : "s"} from this browser, or Cancel.
          Auto-cancels in 4 s.
        </p>
      ) : null}
      {benchmark?.message !== null &&
      benchmark?.message !== undefined ? (
        <p
          role="status"
          aria-live="polite"
          className={classNames(
            "mt-2 rounded-sm border px-3 py-2 text-xs leading-5",
            benchmark.running
              ? "border-acid/30 bg-acid/[0.04] text-paper/75"
              : "border-paper/15 bg-paper/[0.03] text-paper/60",
          )}
        >
          {benchmark.message}
        </p>
      ) : null}
      {benchmarkLive ? (
        <p className="mt-2 text-xs leading-5 text-paper/45">
          The 3× benchmark is available only while the API runs in demo mode —
          it never spends live Clothsy credits.
        </p>
      ) : null}

      <dl
        aria-label="Derived session metrics from recorded runs"
        className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 sm:grid-cols-3"
      >
        <StatCell
          label="P50 total latency"
          value={formatLatencyMs(metrics.p50TotalMs)}
          sub="nearest-rank · all recorded runs"
        />
        <StatCell
          label="P95 total latency"
          value={formatLatencyMs(metrics.p95TotalMs)}
          sub="nearest-rank · all recorded runs"
        />
        <StatCell
          label="Cold / cache-hit avg"
          value={coldVsHitLabel}
          sub={`${metrics.coldRuns} cold · ${metrics.cacheHits} cache hit${metrics.cacheHits === 1 ? "" : "s"}`}
        />
        <StatCell
          label="Cache speedup"
          value={speedupLabel}
          sub={speedupDetail}
        />
        <StatCell
          label="Credits saved"
          value={metrics.creditsSaved}
          sub={`${metrics.cacheHits} cache hit${metrics.cacheHits === 1 ? "" : "s"} · saved upstream calls`}
        />
        <StatCell
          label="Pre-flight bytes saved"
          value={formatBytes(metrics.preflightSavedBytes)}
          sub={preflightPercentDetail}
        />
      </dl>

      {runs.length === 0 ? (
        <div className="mt-4">
          <EditorialEmptyState
            variant="history"
            testId="history"
            sentence="Completed runs are recorded here as metadata only — never photos."
            ctaLabel="Load Sample #1"
            onCta={() => onLoadSample?.()}
          />
        </div>
      ) : (
        <ul className="mt-4 grid gap-2.5" aria-label="Completed runs">
          {runs.map((run) => {
            const source = runSourceLabel(run);
            const badge = SOURCE_BADGES[source];
            const selectedIndex = activeSelection.findIndex(
              (item) => item.id === run.id,
            );
            const selected = selectedIndex >= 0;
            const unavailable = selectionFull && !selected;
            return (
              <li key={run.id}>
                <button
                  type="button"
                  onClick={() => toggleSelection(run.id)}
                  aria-pressed={selected}
                  disabled={unavailable}
                  title={
                    unavailable
                      ? "Two runs are already selected — deselect one to choose another."
                      : undefined
                  }
                  className={classNames(
                    "w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                    selected
                      ? "border-acid/45 bg-acid/[0.05]"
                      : "border-paper/10 bg-ink hover:border-paper/35",
                    unavailable && "cursor-not-allowed opacity-45",
                  )}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={classNames(
                        "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-semibold",
                        selected
                          ? "border-acid bg-acid text-ink"
                          : "border-paper/20 text-paper/40",
                      )}
                    >
                      {selected ? (selectedIndex === 0 ? "A" : "B") : "+"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                        {run.cacheHit ? (
                          <Badge tone="outline">mode: {run.mode}</Badge>
                        ) : null}
                        <span className="font-mono text-[10px] leading-4 text-paper/40">
                          {formatUtcTimestamp(run.timestamp)}
                        </span>
                      </div>
                      <p className="mt-1.5 break-words text-sm font-medium leading-5 text-paper">
                        {run.garmentTitle}
                      </p>
                      <p className="mt-1 break-words font-mono text-[10px] leading-4 text-paper/45">
                        {formatDuration(run.timingsMs.total)} total ·{" "}
                        {run.creditsUsed} credit
                        {run.creditsUsed === 1 ? "" : "s"} used · pre-flight
                        saved {formatBytes(run.preflightSavings.savedBytes)}
                        {run.resultUrl.length > 0 ? " · result image available" : " · no result image"}
                      </p>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {activeSelection.length === 2 ? (
        <AbComparisonDrawer
          key={`${activeSelection[0].id}-${activeSelection[1].id}`}
          a={activeSelection[0]}
          b={activeSelection[1]}
          onClose={closeComparison}
        />
      ) : null}
    </div>
  );
}
