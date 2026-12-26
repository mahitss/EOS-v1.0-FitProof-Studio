"use client";

import { useEffect, useRef, useState } from "react";
import { ApiFetchError, fetchStats } from "@/lib/api";
import { formatAvgMs, formatDuration, isAbortError } from "@/lib/format";
import type { RunHistoryEntry } from "@/lib/history";
import {
  deriveSessionMetrics,
  formatLatencyMs,
  formatSpeedupFactor,
} from "@/lib/session-metrics";
import type { ApiMode, StatsResponse } from "@/lib/types";
import { Badge, StatCell } from "@/components/ui";

type StatsStripProps = {
  /** Bump after each run to refresh the aggregates from the API. */
  refreshToken: number;
  /** Completed runs from browser session history (metadata only). */
  runs?: RunHistoryEntry[];
  /** Reports the API mode from /api/stats so demo-only tools stay gated. */
  onModeChange?: (mode: ApiMode) => void;
  /** Reports whether the most recent /api/stats request succeeded. */
  onStatsLiveChange?: (live: boolean) => void;
  /** Reports live aggregates for the compact "Under the Hood" summary line. */
  onStatsSnapshotChange?: (snapshot: {
    avgTotalMs: number;
    mode: ApiMode;
    cacheHits: number;
  }) => void;
};

function describeStatsError(error: unknown): string {
  if (error instanceof ApiFetchError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Could not load API stats.";
}

export function StatsStrip({
  refreshToken,
  runs = [],
  onModeChange,
  onStatsLiveChange,
  onStatsSnapshotChange,
}: StatsStripProps) {
  const [data, setData] = useState<StatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [manualBusy, setManualBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [tick, setTick] = useState(0);
  const requestIdRef = useRef(0);
  const activeControllersRef = useRef<Set<AbortController>>(new Set());
  const metrics = deriveSessionMetrics(runs);
  const speedupLabel = formatSpeedupFactor(metrics.cacheSpeedupFactor);
  const speedupDetail =
    metrics.avgColdTotalMs !== null && metrics.avgCacheHitTotalMs !== null
      ? metrics.avgCacheHitTotalMs > 0
        ? `${formatDuration(metrics.avgColdTotalMs)} cold avg ÷ ${formatDuration(metrics.avgCacheHitTotalMs)} cache-hit avg`
        : "cache-hit avg 0 ms — speedup unmeasurable"
      : "needs ≥1 cold run + ≥1 cache hit";

  useEffect(() => {
    // Let a superseded /api/stats request finish and ignore its result instead
    // of aborting it: rapid sequential refreshes (e.g. the 3-pass benchmark)
    // would otherwise surface as spurious net::ERR_ABORTED failed requests.
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const controller = new AbortController();
    const activeControllers = activeControllersRef.current;
    activeControllers.add(controller);
    // Cold-start honesty: if the stats request is still pending after 2.5 s,
    // surface a waking indicator instead of looking hung on placeholder dots.
    const slowTimer = window.setTimeout(() => {
      if (requestIdRef.current === requestId) {
        setSlow(true);
      }
    }, 2500);

    async function load(): Promise<void> {
      try {
        const stats = await fetchStats(controller.signal);
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setData(stats);
        setError(null);
        setSlow(false);
        onModeChange?.(stats.mode);
        onStatsLiveChange?.(true);
        onStatsSnapshotChange?.({
          avgTotalMs: stats.avg_total_ms,
          mode: stats.mode,
          cacheHits: stats.cache_hits,
        });
      } catch (caught) {
        if (controller.signal.aborted || isAbortError(caught)) {
          return;
        }
        if (requestIdRef.current !== requestId) {
          return;
        }
        setError(describeStatsError(caught));
        setSlow(false);
        onStatsLiveChange?.(false);
      } finally {
        window.clearTimeout(slowTimer);
        activeControllers.delete(controller);
        if (!controller.signal.aborted && requestIdRef.current === requestId) {
          setLoading(false);
          setManualBusy(false);
        }
      }
    }

    void load();
    return () => window.clearTimeout(slowTimer);
  }, [
    refreshToken,
    tick,
    onModeChange,
    onStatsLiveChange,
    onStatsSnapshotChange,
  ]);

  useEffect(
    () => () => {
      // Unmount is the only time in-flight stats requests are cancelled.
      requestIdRef.current += 1;
      for (const controller of activeControllersRef.current) {
        controller.abort();
      }
      activeControllersRef.current.clear();
    },
    [],
  );

  function handleRefresh(): void {
    setManualBusy(true);
    setSlow(false);
    if (data === null) {
      // Retrying from the error card: clear the stale error so the waking
      // state can surface while the retry is in flight.
      setError(null);
      setLoading(true);
    }
    setTick((value) => value + 1);
  }

  return (
    <section aria-label="API telemetry" className="border-t border-paper/10 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-paper/45">
          API signal{" "}
          <span className="text-paper/25">/ GET /api/stats</span>
        </p>
        <div className="flex items-center gap-2.5">
          {data !== null ? (
            <Badge tone={data.mode === "live" ? "acid" : "amber"}>
              mode: {data.mode}
            </Badge>
          ) : null}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={manualBusy}
            className="inline-flex h-7 items-center gap-1.5 rounded-sm border border-paper/15 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/55 transition-colors hover:border-paper/40 hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:opacity-40"
          >
            <span
              aria-hidden="true"
              className={manualBusy ? "inline-block animate-spin" : "inline-block"}
            >
              ↻
            </span>
            Refresh
          </button>
        </div>
      </div>

      {data === null && error !== null ? (
        <div
          role="status"
          className="mt-3 rounded-md border border-coral/30 bg-coral/[0.05] px-4 py-4 text-sm leading-6 text-paper/70"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-coral">
            Stats unavailable
          </p>
          <p className="mt-1.5">{error}</p>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={manualBusy}
            className="mt-3 inline-flex h-7 items-center rounded-sm border border-coral/45 bg-coral/10 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-coral transition-colors hover:bg-coral/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
          >
            {manualBusy ? "Retrying…" : "Retry stats"}
          </button>
        </div>
      ) : data === null && loading && slow ? (
        <div
          role="status"
          className="mt-3 rounded-md border border-amber-400/35 bg-amber-400/[0.06] px-4 py-4"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-amber-300">
            Waking API (free tier can take ~30–50 s)…
          </p>
          <p className="mt-1.5 text-sm leading-6 text-paper/60">
            Waiting for GET /api/stats to answer. Free hosting can sleep after
            inactivity; the request stays open while it boots.
          </p>
        </div>
      ) : (
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 sm:grid-cols-3 lg:grid-cols-6">
          <StatCell
            label="Total requests"
            value={data !== null ? data.total_requests : loading ? "···" : "—"}
          />
          <StatCell
            label="Cache hits"
            value={data !== null ? data.cache_hits : loading ? "···" : "—"}
          />
          <StatCell
            label="Credits left"
            value={data !== null ? data.credits_remaining : loading ? "···" : "—"}
            sub={data !== null ? `used ${data.credits_used}` : undefined}
          />
          <StatCell
            label="Runs (live / demo)"
            value={
              data !== null
                ? `${data.live_runs} / ${data.demo_runs}`
                : loading
                  ? "···"
                  : "—"
            }
          />
          <StatCell
            label="Avg total"
            value={
              data !== null ? formatAvgMs(data.avg_total_ms) : loading ? "···" : "—"
            }
          />
          <StatCell
            label="Avg pre-flight"
            value={
              data !== null
                ? formatAvgMs(data.avg_client_preflight_ms)
                : loading
                  ? "···"
                  : "—"
            }
          />
        </dl>
      )}

      {data !== null && error !== null ? (
        <p role="status" className="mt-2 text-xs leading-5 text-amber-300/90">
          Showing the last successful snapshot — refresh failed: {error}
        </p>
      ) : null}

      <div className="mt-3">
        <dl
          aria-label="Derived session metrics from recorded runs"
          className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 sm:grid-cols-4"
        >
          <StatCell
            label="P50 latency"
            value={formatLatencyMs(metrics.p50TotalMs)}
            sub="all recorded runs"
          />
          <StatCell
            label="P95 latency"
            value={formatLatencyMs(metrics.p95TotalMs)}
            sub="all recorded runs"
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
        </dl>
      </div>
    </section>
  );
}
