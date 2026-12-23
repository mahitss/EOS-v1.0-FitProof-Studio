"use client";

import { useEffect, useState } from "react";
import { classNames, formatDuration } from "@/lib/format";
import type { RunStatus } from "@/lib/run";
import type {
  CompleteEvent,
  PipelineErrorEvent,
  ProgressEvent,
  ProgressStage,
  TryOnEvent,
} from "@/lib/types";

type PipelineTimelineProps = {
  events: TryOnEvent[];
  status: RunStatus;
  startedAt: number;
  finishedAt: number | null;
};

type RowState = "done" | "active" | "pending" | "skipped" | "error" | "cancelled";

type TimelineRow = {
  key: string;
  label: string;
  hint: string;
  state: RowState;
  elapsedMs: number | null;
  message: string;
  count?: number;
};

const STEP_DEFS: ReadonlyArray<{
  stage: ProgressStage;
  label: string;
  hint: string;
}> = [
  {
    stage: "validated",
    label: "Validated",
    hint: "Bounded multipart + JPEG/PNG magic-byte check",
  },
  {
    stage: "cache_check",
    label: "Cache check",
    hint: "SHA-256 lookup of person + garment + title",
  },
  {
    stage: "uploading",
    label: "Upload",
    hint: "Images sent to Clothsy, or simulated in demo mode",
  },
  {
    stage: "queued",
    label: "Queue",
    hint: "Try-on job accepted by Clothsy",
  },
  {
    stage: "polling",
    label: "Generate",
    hint: "Polling Clothsy every 2s for completion",
  },
];

function LiveClock({ since }: { since: number }) {
  const [now, setNow] = useState<number>(() => performance.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, []);

  return <>{formatDuration(Math.max(0, now - since))}</>;
}

function StepDot({ state, index }: { state: RowState; index: number }) {
  if (state === "active") {
    return (
      <span className="relative flex h-6 w-6 items-center justify-center rounded-full border border-acid bg-acid/10">
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-ping rounded-full bg-acid/20"
        />
        <span
          aria-hidden="true"
          className="relative h-2 w-2 rounded-full bg-acid"
        />
      </span>
    );
  }
  if (state === "done") {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-acid bg-acid text-ink">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          className="h-3 w-3"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-coral bg-coral/15 font-mono text-xs text-coral">
        !
      </span>
    );
  }
  if (state === "cancelled") {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-paper/30 bg-paper/[0.04] font-mono text-xs text-paper/55">
        ×
      </span>
    );
  }
  if (state === "skipped") {
    return (
      <span className="flex h-6 w-6 items-center justify-center rounded-full border border-paper/10 font-mono text-[10px] text-paper/25">
        –
      </span>
    );
  }
  return (
    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-paper/20 font-mono text-[10px] text-paper/35">
      {String(index).padStart(2, "0")}
    </span>
  );
}

export function PipelineTimeline({
  events,
  status,
  startedAt,
  finishedAt,
}: PipelineTimelineProps) {
  const progressByStage = new Map<ProgressStage, ProgressEvent[]>();
  for (const event of events) {
    if (event.stage === "complete" || event.stage === "error") {
      continue;
    }
    const existing = progressByStage.get(event.stage);
    if (existing) {
      existing.push(event);
    } else {
      progressByStage.set(event.stage, [event]);
    }
  }

  const completeEvent =
    events.find((event): event is CompleteEvent => event.stage === "complete") ??
    null;
  const errorEvent =
    events.find((event): event is PipelineErrorEvent => event.stage === "error") ??
    null;
  const latestEvent = events.length > 0 ? events[events.length - 1] : null;
  const isStreaming = status === "streaming";
  const terminalReached =
    completeEvent !== null ||
    errorEvent !== null ||
    status === "failed" ||
    status === "cancelled";

  let activeStage: ProgressStage | null = null;
  if (isStreaming) {
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.stage !== "complete" && event.stage !== "error") {
        activeStage = event.stage;
        break;
      }
    }
  }

  const rows: TimelineRow[] = STEP_DEFS.map((def) => {
    const stageEvents = progressByStage.get(def.stage) ?? [];
    const latest = stageEvents.length > 0 ? stageEvents[stageEvents.length - 1] : null;
    let state: RowState;
    if (latest !== null) {
      state = activeStage === def.stage && !terminalReached ? "active" : "done";
    } else {
      state = terminalReached ? "skipped" : "pending";
    }
    return {
      key: def.stage,
      label: def.label,
      hint: def.hint,
      state,
      elapsedMs: latest !== null ? latest.elapsed_ms : null,
      message:
        latest !== null
          ? latest.message
          : state === "skipped"
            ? "Skipped for this run."
            : def.hint,
      count: def.stage === "polling" && stageEvents.length > 0 ? stageEvents.length : undefined,
    };
  });

  const terminalRow: TimelineRow = (() => {
    if (completeEvent !== null) {
      return {
        key: "complete",
        label: "Complete",
        hint: "Terminal event",
        state: "done",
        elapsedMs: completeEvent.elapsed_ms,
        message: completeEvent.message,
      };
    }
    if (errorEvent !== null) {
      return {
        key: "error",
        label: "Error",
        hint: "Terminal event",
        state: "error",
        elapsedMs: errorEvent.elapsed_ms,
        message: `${errorEvent.code}: ${errorEvent.message}`,
      };
    }
    if (status === "failed") {
      return {
        key: "error",
        label: "Error",
        hint: "Terminal event",
        state: "error",
        elapsedMs: null,
        message: "Run failed before a terminal stream event arrived.",
      };
    }
    if (status === "cancelled") {
      return {
        key: "cancelled",
        label: "Cancelled",
        hint: "Client abort",
        state: "cancelled",
        elapsedMs:
          finishedAt !== null ? Math.max(0, finishedAt - startedAt) : null,
        message: "Cancelled by client; the reserved credit is refunded.",
      };
    }
    return {
      key: "complete",
      label: "Complete",
      hint: "Terminal event",
      state: "pending",
      elapsedMs: null,
      message: "Awaiting the terminal event from the API.",
    };
  })();

  const allRows = [...rows, terminalRow];

  const wallClock =
    finishedAt !== null ? Math.max(0, finishedAt - startedAt) : null;

  return (
    <div>
      <p className="sr-only" role="status" aria-live="polite">
        {latestEvent !== null
          ? `${latestEvent.stage}: ${latestEvent.message}`
          : "Waiting for the first pipeline event."}
      </p>

      <ol className="space-y-0">
        {allRows.map((row, index) => {
          const isLast = index === allRows.length - 1;
          const dim = row.state === "pending" || row.state === "skipped";
          return (
            <li key={row.key} className="flex gap-3">
              <div className="flex flex-col items-center">
                <StepDot state={row.state} index={index + 1} />
                {!isLast ? (
                  <span
                    aria-hidden="true"
                    className={classNames(
                      "mt-1.5 w-px flex-1",
                      row.state === "done" ? "bg-acid/35" : "bg-paper/10",
                    )}
                  />
                ) : null}
              </div>
              <div className={classNames("min-w-0 flex-1", !isLast && "pb-4")}>
                <div className="flex items-baseline justify-between gap-3">
                  <p
                    className={classNames(
                      "font-mono text-[11px] uppercase tracking-[0.18em]",
                      dim ? "text-paper/35" : "text-paper/85",
                      row.state === "error" && "text-coral",
                      row.state === "active" && "text-acid",
                    )}
                  >
                    {row.label}
                    {row.count !== undefined && row.count > 1 ? (
                      <span className="ml-1.5 text-paper/40">×{row.count}</span>
                    ) : null}
                  </p>
                  <span className="shrink-0 font-mono text-[11px] text-paper/40">
                    {row.elapsedMs !== null
                      ? formatDuration(row.elapsedMs)
                      : row.state === "skipped"
                        ? "skipped"
                        : "—"}
                  </span>
                </div>
                <p
                  className={classNames(
                    "mt-0.5 break-words text-xs leading-5",
                    dim ? "text-paper/35" : "text-paper/60",
                    row.state === "error" && "text-coral/90",
                  )}
                >
                  {row.message}
                </p>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 sm:grid-cols-5">
        <div className="bg-ink-2 px-3 py-2.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
            Wall clock
          </p>
          <p className="mt-1 font-display text-lg leading-none text-paper">
            {isStreaming ? (
              <LiveClock since={startedAt} />
            ) : wallClock !== null ? (
              formatDuration(wallClock)
            ) : (
              "—"
            )}
          </p>
        </div>
        <div className="bg-ink-2 px-3 py-2.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
            Server elapsed
          </p>
          <p className="mt-1 font-display text-lg leading-none text-paper">
            {latestEvent !== null ? formatDuration(latestEvent.elapsed_ms) : "—"}
          </p>
        </div>
        <div className="bg-ink-2 px-3 py-2.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
            Upload
          </p>
          <p className="mt-1 font-display text-lg leading-none text-paper">
            {completeEvent !== null
              ? formatDuration(completeEvent.timings_ms.upload)
              : "—"}
          </p>
        </div>
        <div className="bg-ink-2 px-3 py-2.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
            Generation
          </p>
          <p className="mt-1 font-display text-lg leading-none text-paper">
            {completeEvent !== null
              ? formatDuration(completeEvent.timings_ms.generation)
              : "—"}
          </p>
        </div>
        <div className="bg-ink-2 px-3 py-2.5">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
            Pre-flight
          </p>
          <p className="mt-1 font-display text-lg leading-none text-paper">
            {completeEvent !== null &&
            completeEvent.timings_ms.client_preflight !== undefined
              ? formatDuration(completeEvent.timings_ms.client_preflight)
              : "—"}
          </p>
        </div>
      </div>
    </div>
  );
}
