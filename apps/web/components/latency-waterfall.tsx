"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import type { TimingsMs } from "@/lib/types";

const REPLAY_DURATION_MS = 1400;

type LatencyWaterfallProps = {
  timings: TimingsMs;
  cacheHit?: boolean;
  title?: string;
  className?: string;
};

function recordedMs(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function formatRecordedMs(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }
  if (Number.isInteger(value)) {
    return `${value} ms`;
  }
  return `${Math.round(value * 10) / 10} ms`;
}

function stageForProgress(
  progress: number,
  preflightFraction: number,
  uploadFraction: number,
): "pre-flight" | "upload" | "generation" | "done" {
  if (progress < preflightFraction) {
    return "pre-flight";
  }
  if (progress < uploadFraction) {
    return "upload";
  }
  if (progress < 1) {
    return "generation";
  }
  return "done";
}

/**
 * Zero-dependency horizontal latency waterfall built from plain CSS bars.
 *
 * The client-side pre-flight optimize time and the server-side total are on
 * different clocks, so they are rendered as two rows sharing one time axis
 * (scale = the largest recorded duration). The server row stacks Upload +
 * Generation + the remaining server overhead so the segments add up to the
 * recorded server total. A 0 ms cache hit renders an empty bar and an honest
 * zero-state note instead of dividing by zero.
 */
export function LatencyWaterfall({
  timings,
  cacheHit = false,
  title = "Latency waterfall",
  className,
}: LatencyWaterfallProps) {
  const total = recordedMs(timings.total);
  const upload = recordedMs(timings.upload);
  const generation = recordedMs(timings.generation);
  const hasPreflight =
    typeof timings.client_preflight === "number" &&
    Number.isFinite(timings.client_preflight);
  const preflight = hasPreflight ? recordedMs(timings.client_preflight) : 0;
  const overhead = Math.max(0, total - upload - generation);
  // Shared denominator; always >= 1 so no division by zero or NaN is possible.
  const scale = Math.max(total, preflight, upload + generation, 1);
  const widthPercent = (value: number) =>
    Math.min(100, Math.max(0, (value / scale) * 100));
  const totalIsZero = total === 0 && upload === 0 && generation === 0;

  // Replay state: animates a progress cursor across the recorded bars over
  // ~1.4 s, updating the active stage label live.
  const [replaying, setReplaying] = useState(false);
  const [replayProgress, setReplayProgress] = useState(0);
  const [activeStage, setActiveStage] = useState<
    "pre-flight" | "upload" | "generation" | "done" | null
  >(null);
  const replayRef = useRef<number | null>(null);

  // Combined timeline: pre-flight (client) followed by the server total.
  // Progress 0..1 maps across pre-flight → upload → generation → done.
  const timelineTotal = preflight + total;
  const preflightFraction =
    timelineTotal > 0 ? preflight / timelineTotal : 0;
  const uploadFraction =
    timelineTotal > 0 ? (preflight + upload) / timelineTotal : 0;


  const stageLabelMap: Record<string, string> = {
    "pre-flight": "Pre-flight",
    upload: "Upload",
    generation: "Generation",
    done: "Done",
  };

  const reducedMotion =
    typeof matchMedia !== "undefined" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;

  const startReplay = useCallback(() => {
    if (totalIsZero || replaying) {
      return;
    }
    setReplaying(true);
    setReplayProgress(0);
    setActiveStage("pre-flight");
    if (reducedMotion) {
      setActiveStage("done");
      setReplaying(false);
      return;
    }
    const startTime = performance.now();
    const loop = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / REPLAY_DURATION_MS, 1);
      setReplayProgress(progress);
      setActiveStage(stageForProgress(progress, preflightFraction, uploadFraction));
      if (progress < 1) {
        replayRef.current = requestAnimationFrame(loop);
      } else {
        setReplaying(false);
        setActiveStage("done");
      }
    };
    replayRef.current = requestAnimationFrame(loop);
  }, [replaying, totalIsZero, preflightFraction, uploadFraction, reducedMotion]);

  useEffect(() => {
    return () => {
      if (replayRef.current !== null) {
        cancelAnimationFrame(replayRef.current);
      }
    };
  }, []);

  const activeStageLabel =
    activeStage === null ? "" : stageLabelMap[activeStage];

  return (
    <figure
      data-latency-waterfall="true"
      className={classNames(
        "min-w-0 rounded-md border border-paper/10 bg-ink/60 p-3",
        className,
      )}
    >
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/45">
          {title}
        </span>
        <span className="font-mono text-[10px] leading-4 text-paper/70">
          {formatRecordedMs(timings.total)} total
        </span>
      </figcaption>

      {/* Replay control: animates a progress cursor across the recorded bars. */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={startReplay}
          disabled={totalIsZero || replaying}
          aria-label={totalIsZero ? "No data to replay" : "Replay waterfall"}
          title={
            totalIsZero
              ? "0 ms cache hit — nothing to replay"
              : "Animate a progress cursor across the recorded waterfall stages"
          }
          className={classNames(
            "inline-flex h-6 items-center gap-1.5 rounded-sm border px-2 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40",
            replaying
              ? "border-acid/50 bg-acid/10 text-acid cursor-wait"
              : totalIsZero
                ? "border-paper/20 text-paper/45"
                : "border-paper/15 text-paper/60 hover:border-acid hover:text-acid",
          )}
        >
          {replaying ? "Replaying…" : "Replay"}
        </button>
        {activeStage !== null && (
          <span className="font-mono text-[9px] text-paper/60">
            {activeStageLabel}
          </span>
        )}
      </div>

      <div className="mt-2.5 space-y-2 relative" aria-hidden="true">
        {/* Replay cursor: sweeps left to right across the recorded bars. */}
        {replaying && (
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-acid"
            style={{ left: `${replayProgress * 100}%` }}
          />
        )}
        <div>
          <div className="flex items-baseline justify-between gap-2 font-mono text-[9px] leading-4">
            <span className="text-paper/45">Pre-flight · client</span>
            <span className="shrink-0 text-paper/65">
              {hasPreflight
                ? formatRecordedMs(timings.client_preflight)
                : "n/a"}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-paper/10">
            {hasPreflight && preflight > 0 ? (
              <div
                data-waterfall-segment="preflight"
                className="h-full rounded-sm bg-paper/50"
                style={{ width: `${widthPercent(preflight)}%` }}
              />
            ) : null}
          </div>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-2 font-mono text-[9px] leading-4">
            <span className="text-paper/45">Total · server</span>
            <span className="shrink-0 text-paper/65">
              {formatRecordedMs(timings.total)}
            </span>
          </div>
          <div className="mt-1 flex h-2.5 w-full overflow-hidden rounded-sm bg-paper/10">
            {upload > 0 ? (
              <div
                data-waterfall-segment="upload"
                className="h-full bg-acid"
                style={{ width: `${widthPercent(upload)}%` }}
              />
            ) : null}
            {generation > 0 ? (
              <div
                data-waterfall-segment="generation"
                className="h-full bg-coral"
                style={{ width: `${widthPercent(generation)}%` }}
              />
            ) : null}
            {overhead > 0 ? (
              <div
                data-waterfall-segment="overhead"
                className="h-full bg-paper/20"
                style={{ width: `${widthPercent(overhead)}%` }}
              />
            ) : null}
          </div>
        </div>
      </div>

      <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[9px] leading-4 text-paper/45">
        <div className="flex items-center gap-1">
          <dt className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-paper/50"
            />
            Pre-flight
          </dt>
          {" "}
          <dd className="text-paper/75">
            {hasPreflight ? formatRecordedMs(timings.client_preflight) : "n/a"}
          </dd>
        </div>
        <div className="flex items-center gap-1">
          <dt className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-acid"
            />
            Upload
          </dt>
          {" "}
          <dd className="text-paper/75">{formatRecordedMs(timings.upload)}</dd>
        </div>
        <div className="flex items-center gap-1">
          <dt className="flex items-center gap-1">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-coral"
            />
            Generation
          </dt>
          {" "}
          <dd className="text-paper/75">{formatRecordedMs(timings.generation)}</dd>
        </div>
        <div className="flex items-center gap-1">
          <dt>Total</dt>
          {" "}
          <dd className="text-paper/75">{formatRecordedMs(timings.total)}</dd>
        </div>
      </dl>

      {totalIsZero ? (
        <p className="mt-2 font-mono text-[9px] leading-4 text-paper/45">
          {cacheHit
            ? "0 ms cache hit — server upload and generation were skipped."
            : "0 ms recorded — no server upload or generation time."}
        </p>
      ) : (
        <p className="mt-2 font-mono text-[9px] leading-4 text-paper/35">
          Bar widths share one time axis; server total includes validation,
          cache check and queue overhead.
        </p>
      )}
    </figure>
  );
}
