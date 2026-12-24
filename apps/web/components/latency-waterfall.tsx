import { classNames } from "@/lib/format";
import type { TimingsMs } from "@/lib/types";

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
  const preflight = hasPreflight
    ? recordedMs(timings.client_preflight)
    : 0;
  const overhead = Math.max(0, total - upload - generation);
  // Shared denominator; always >= 1 so no division by zero or NaN is possible.
  const scale = Math.max(total, preflight, upload + generation, 1);
  const widthPercent = (value: number): number =>
    Math.min(100, Math.max(0, (value / scale) * 100));
  const totalIsZero = total === 0 && upload === 0 && generation === 0;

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

      <div className="mt-2.5 space-y-2" aria-hidden="true">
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
          <dd className="text-paper/75">
            {formatRecordedMs(timings.upload)}
          </dd>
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
          <dd className="text-paper/75">
            {formatRecordedMs(timings.generation)}
          </dd>
        </div>
        <div className="flex items-center gap-1">
          <dt>Total</dt>
          {" "}
          <dd className="text-paper/75">
            {formatRecordedMs(timings.total)}
          </dd>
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
