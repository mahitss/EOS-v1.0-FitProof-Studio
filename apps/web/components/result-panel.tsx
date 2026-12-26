"use client";

import { useEffect, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui";
import { BeforeAfterSlider } from "@/components/before-after-slider";
import { LatencyWaterfall } from "@/components/latency-waterfall";
import { PipelineTimeline } from "@/components/pipeline-timeline";
import {
  openVerifiedUrlInNewTab,
  triggerBlobDownload,
} from "@/lib/download";
import { formatDuration, safeHttpUrl } from "@/lib/format";
import type { PreflightSavings } from "@/lib/history";
import { saveLookbookCardPng } from "@/lib/lookbook-card";
import type { RunFailure, RunState } from "@/lib/run";
import type { CompleteEvent, TryOnEvent } from "@/lib/types";

export type ResultLookbookInfo = {
  garmentTitle: string;
  preflightSavings: PreflightSavings | null;
};

type ResultPanelProps = {
  run: RunState;
  personPreviewUrl: string | null;
  canRetry: boolean;
  onRetry: () => void;
  /** Epoch ms when the current live result finished; enables the expiry countdown. */
  completedAt?: number | null;
  /** Snapshot of the completed run's title and pre-flight savings for the Lookbook card. */
  lookbook?: ResultLookbookInfo | null;
  /** Loads sample pair 1 (fetch + optimize + preflight), used by the hero preview CTA. */
  onLoadSample?: (() => void) | (() => Promise<void>) | null;
  /** Reports tactile confirmations such as a saved 1200x630 PNG card. */
  onToast?: (message: string) => void;
};

const PIPELINE_STAGES = [
  "validated",
  "cache_check",
  "uploading",
  "queued",
  "polling",
  "complete",
] as const;

type BadgeItem = { tone: BadgeTone; label: string };

function IdleState({ onLoadSample }: { onLoadSample?: (() => void) | (() => Promise<void>) | null }) {
  return (
    <div className="relative px-5 py-12 sm:px-10 sm:py-16" data-hero-preview="true">
      <div className="mx-auto max-w-lg">
        <div className="rounded-lg border border-paper/12 bg-ink p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
              Editorial showcase
            </p>
            <h3 className="mt-1 font-display text-2xl leading-tight text-paper">
              How FitProof works
            </h3>
          </div>
          <p className="mt-3 text-sm leading-6 text-paper/70 max-w-md">
            Three pillars power every try-on: browser pre-flight, the Go API
            gateway, and honest audit export. Load a sample pair, confirm
            consent, and generate to see the full pipeline in action.
          </p>
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="rounded-md border border-paper/10 bg-ink/30 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-paper/15 bg-acid/10 mb-3">
                <span className="text-acid font-display text-lg">▸</span>
              </div>
              <h4 className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper mb-1">
                Client pre-flight
              </h4>
              <p className="text-xs leading-5 text-paper/60">
                EXIF/GPS stripped, resized under 4 MB, quality signals checked
                before upload.
              </p>
            </div>
            <div className="rounded-md border border-paper/10 bg-ink/30 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-paper/15 bg-acid/10 mb-3">
                <span className="text-acid font-display text-lg">▸</span>
              </div>
              <h4 className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper mb-1">
                Go API gateway
              </h4>
              <p className="text-xs leading-5 text-paper/60">
                Consent gate, SHA-256 cache, rate limits, SSE stage telemetry.
              </p>
            </div>
            <div className="rounded-md border border-paper/10 bg-ink/30 p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-md border border-paper/15 bg-acid/10 mb-3">
                <span className="text-acid font-display text-lg">▸</span>
              </div>
              <h4 className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper mb-1">
                Audit &amp; export
              </h4>
              <p className="text-xs leading-5 text-paper/60">
                PNG lookbook cards, JSON/Markdown/HTML reports, replay
                waterfall.
              </p>
            </div>
          </div>
          <div className="mt-6 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                onLoadSample?.();
              }}
              disabled={!onLoadSample}
              aria-label="Load sample pair 1"
              className="inline-flex h-9 items-center gap-2 rounded-sm border border-acid/60 bg-acid px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-ink hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-acid">
                Load Sample 1
              </span>
              <span aria-hidden="true" className="text-acid">▸</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DemoCompletedCard({ result }: { result: CompleteEvent }) {
  return (
    <div className="rounded-md border border-amber-400/25 bg-amber-400/[0.04] p-4 sm:p-5">
      <h3 className="font-display text-2xl leading-tight text-paper sm:text-3xl">
        Pipeline complete — no live AI image was generated.
      </h3>
      <p className="mt-2 max-w-prose text-sm leading-6 text-paper/65">
        The API is running in demo mode. The full M002.1 flow ran cleanly —
        bounded validation, SHA-256 hashing, cache check, singleflight
        coalescing, credit accounting and this live SSE telemetry stream —
        using short simulated delays and without calling Clothsy&apos;s live API.
        Because no try-on image exists for this run, none is shown and{" "}
        <code className="font-mono text-paper/80">result_url</code> stays empty.
      </p>
      <ul className="mt-4 grid gap-2 text-sm leading-6 text-paper/70 sm:grid-cols-2">
        <li className="flex gap-2">
          <span aria-hidden="true" className="text-acid">
            ✓
          </span>
          Both images validated (JPEG/PNG, ≤ 4 MB)
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="text-acid">
            ✓
          </span>
          Cache {result.cache_hit ? "hit" : "miss"} recorded by the API
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="text-acid">
            ✓
          </span>
          {result.credits_used === 0
            ? "0 credits used"
            : `${result.credits_used} credit${result.credits_used === 1 ? "" : "s"} used`}{" "}
          · {result.credits_remaining} remaining
        </li>
        <li className="flex gap-2">
          <span aria-hidden="true" className="text-acid">
            ✓
          </span>
          SSE stages streamed live to this panel
        </li>
      </ul>
      <p className="mt-4 text-xs leading-5 text-paper/45">
        For a real AI-generated preview, run the API in live mode with a
        Clothsy API key configured on the server. FitProof never fabricates a
        demo image or result URL.
      </p>
    </div>
  );
}

const RESULT_TTL_MS = 24 * 60 * 60 * 1000;

function formatRemainingTime(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s remaining`;
}

function resultFilename(url: string, contentType: string): string {
  const mime = contentType.toLowerCase();
  let extension = "jpg";
  if (mime.includes("png")) {
    extension = "png";
  } else if (mime.includes("webp")) {
    extension = "webp";
  } else if (mime.includes("gif")) {
    extension = "gif";
  } else if (!mime.includes("jpeg") && !mime.includes("jpg")) {
    try {
      const match = /\.(png|jpe?g|webp|gif)$/i.exec(
        new URL(url).pathname,
      );
      if (match) {
        extension = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
      }
    } catch {
      // URL was already validated by safeHttpUrl; keep the safe default.
    }
  }
  return `fitproof-result-${Date.now()}.${extension}`;
}

function CompleteView({
  result,
  personPreviewUrl,
  completedAt,
  lookbook,
  onToast,
}: {
  result: CompleteEvent;
  personPreviewUrl: string | null;
  completedAt?: number | null;
  lookbook?: ResultLookbookInfo | null;
  onToast?: (message: string) => void;
}) {
  const liveUrl = safeHttpUrl(result.result_url);
  const isLiveImage = !result.is_demo && liveUrl !== null;
  const hasLiveUrl = liveUrl !== null && !result.is_demo;
  const hasTimestamp =
    typeof completedAt === "number" &&
    Number.isFinite(completedAt) &&
    completedAt > 0;
  const [now, setNow] = useState<number>(() => Date.now());
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardStatus, setCardStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!hasLiveUrl || !hasTimestamp) {
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasLiveUrl, hasTimestamp]);

  const remainingMs =
    hasLiveUrl && hasTimestamp && typeof completedAt === "number"
      ? completedAt + RESULT_TTL_MS - now
      : null;
  const expired = remainingMs !== null && remainingMs <= 0;

  async function handleSaveOrOpen(): Promise<void> {
    if (liveUrl === null || saveBusy) {
      return;
    }
    setSaveBusy(true);
    setSaveStatus(null);
    try {
      const response = await fetch(liveUrl, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Result download failed with HTTP ${response.status}`);
      }
      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error("Result download was empty");
      }
      const filename = resultFilename(liveUrl, blob.type);
      triggerBlobDownload(blob, filename);
      setSaveStatus(`Downloaded ${filename}`);
    } catch {
      openVerifiedUrlInNewTab(liveUrl);
      setSaveStatus(
        "Download unavailable (CORS or network) — opened the verified result in a new tab.",
      );
    } finally {
      setSaveBusy(false);
    }
  }

  async function handleSaveCardPng(): Promise<void> {
    if (cardBusy) {
      return;
    }
    setCardBusy(true);
    setCardStatus(null);
    const exportTimestamp =
      hasTimestamp && typeof completedAt === "number" ? completedAt : Date.now();
    try {
      const outcome = await saveLookbookCardPng({
        garmentTitle: lookbook?.garmentTitle ?? "",
        isDemo: result.is_demo,
        cacheHit: result.cache_hit,
        totalLatencyMs: result.timings_ms.total,
        preflightSavings: lookbook?.preflightSavings ?? null,
        timestamp: exportTimestamp,
        resultImageUrl: result.is_demo ? null : liveUrl,
      });
      const detail = outcome.imageIncluded
        ? "result image included"
        : `text + metrics only — ${outcome.note ?? "no result image"}`;
      setCardStatus(
        `Saved ${outcome.filename} (1200×630 PNG, ${detail}).`,
      );
      onToast?.("PNG saved · 1200×630 card");
    } catch (error) {
      setCardStatus(
        error instanceof Error && error.message
          ? `Card export failed: ${error.message}`
          : "Card export failed.",
      );
    } finally {
      setCardBusy(false);
    }
  }

  const saveCardButton = (
    <button
      type="button"
      onClick={() => void handleSaveCardPng()}
      disabled={cardBusy}
      aria-busy={cardBusy}
      title="Download a 1200×630 editorial lookbook card as PNG (rendered in your browser)"
      className="inline-flex h-9 items-center rounded-sm border border-acid/60 bg-acid/[0.06] px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-60"
    >
      {cardBusy ? "Rendering…" : "Save card (PNG)"}
    </button>
  );

  const badges: BadgeItem[] = [];
  if (isLiveImage) {
    badges.push({ tone: "acid", label: "AI-generated preview" });
  }
  if (result.is_demo) {
    badges.push({ tone: "amber", label: "Demo mode" });
    badges.push({ tone: "outline", label: "No live AI image" });
  } else {
    badges.push({ tone: "outline", label: "Live API run" });
    if (liveUrl === null) {
      badges.push({ tone: "amber", label: "Completed without image" });
    }
  }
  if (result.cache_hit) {
    badges.push({ tone: "acid", label: "Cache hit · 0 credits" });
  } else if (result.credits_used === 0) {
    badges.push({ tone: "neutral", label: "Shared in-flight run · 0 extra credits" });
  } else {
    badges.push({
      tone: "neutral",
      label: `${result.credits_used} credit${result.credits_used === 1 ? "" : "s"} used`,
    });
  }

  return (
    <div className="result-card-enter rounded-lg border border-paper/12 bg-ink p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        {badges.map((badge) => (
          <Badge key={badge.label} tone={badge.tone}>
            {badge.label}
          </Badge>
        ))}
      </div>

      <p className="mt-3 text-sm leading-6 text-paper/70">{result.message}</p>

      <LatencyWaterfall
        timings={result.timings_ms}
        cacheHit={result.cache_hit}
        title="Pipeline latency waterfall"
        className="mt-4"
      />

      <div className="mt-4">
        {isLiveImage && liveUrl !== null ? (
          <>
            <BeforeAfterSlider
              beforeSrc={personPreviewUrl}
              afterSrc={liveUrl}
              beforeAlt="Original person photo, before the try-on"
              afterAlt="AI-generated try-on preview"
              beforeLabel="Before · your photo"
              afterLabel="After · AI preview"
            />
            <p className="mt-3 max-w-prose text-xs leading-5 text-paper/60">
              Drag the divider, or focus the handle and use the{" "}
              <kbd className="font-mono text-paper/80">←</kbd>{" "}
              <kbd className="font-mono text-paper/80">→</kbd> keys (hold Shift
              for 10% steps), <kbd className="font-mono text-paper/80">Home</kbd>{" "}
              or <kbd className="font-mono text-paper/80">End</kbd>, to compare.
              AI-generated preview — illustrative only; fit, fabric and color
              may differ from the physical garment.
            </p>

            <div className="mt-3 rounded-md border border-amber-400/25 bg-amber-400/[0.04] px-3 py-2.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-300">
                Link expires ~24 h after generation
              </p>
              <p
                className={
                  expired
                    ? "mt-1 text-xs leading-5 text-coral"
                    : "mt-1 text-xs leading-5 text-paper/55"
                }
              >
                {remainingMs === null
                  ? "Remaining time is unavailable for this run."
                  : expired
                    ? "The 24 h window has passed — the link may no longer load."
                    : `${formatRemainingTime(remainingMs)} — save the image if you want to keep it.`}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <button
                type="button"
                onClick={() => void handleSaveOrOpen()}
                disabled={saveBusy}
                aria-busy={saveBusy}
                className="inline-flex h-9 items-center rounded-sm bg-acid px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-ink transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-60"
              >
                {saveBusy ? "Preparing…" : "Save / Open Result"}
              </button>
              {saveCardButton}
              <a
                href={liveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[11px] uppercase tracking-[0.14em] text-acid underline underline-offset-4 transition-colors hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-acid"
              >
                Open full result ↗
              </a>
            </div>

            {saveStatus !== null ? (
              <p
                role="status"
                className="mt-2 break-words text-xs leading-5 text-paper/50"
              >
                {saveStatus}
              </p>
            ) : null}
          </>
        ) : result.is_demo ? (
          <DemoCompletedCard result={result} />
        ) : (
          <div className="rounded-md border border-amber-400/30 bg-amber-400/[0.05] p-4 text-sm leading-6 text-paper/70">
            The run completed in live mode without a usable result URL.
            FitProof will not invent one — retry the run, or check the API
            logs if this repeats.
          </div>
        )}
        {!(isLiveImage && liveUrl !== null) ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {saveCardButton}
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/35">
              1200×630 PNG · rendered locally
            </span>
          </div>
        ) : null}
        {cardStatus !== null ? (
          <p
            role="status"
            className="mt-2 break-words text-xs leading-5 text-paper/50"
          >
            {cardStatus}
          </p>
        ) : null}
      </div>

      <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-paper/10 pt-3 font-mono text-[11px] text-paper/40">
        <div className="flex gap-1.5">
          <dt>credits_used</dt>
          <dd className="text-paper/70">{result.credits_used}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>credits_remaining</dt>
          <dd className="text-paper/70">{result.credits_remaining}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>cache_hit</dt>
          <dd className="text-paper/70">{String(result.cache_hit)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>is_demo</dt>
          <dd className="text-paper/70">{String(result.is_demo)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>timings_ms.total</dt>
          <dd className="text-paper/70">
            {formatDuration(result.timings_ms.total)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function failureHint(failure: RunFailure): string | null {
  switch (failure.code) {
    case "CREDIT_BUDGET_EXHAUSTED":
      return "The API's credit budget is fully reserved. Wait for in-flight runs to finish, then retry, or raise the server's budget cap.";
    case "REQUEST_CANCELLED":
      return "The shared run was cancelled and its credit reservation was refunded. Retry when ready.";
    case "INVALID_API_KEY":
      return "The API's upstream key was rejected. Check the server's live-mode credentials.";
    case "INSUFFICIENT_CREDITS":
      return "The connected Clothsy account has no credits left. The local reservation was refunded.";
    case "RATE_LIMITED":
      return "The upstream service rate-limited this run. Wait a moment and retry.";
    case "TRYON_FAILED":
      return "Clothsy could not complete this try-on (for example, it rejected the photo). Try a clearer, front-facing person photo or a different garment shot, then retry.";
    case "UPSTREAM_TIMEOUT":
    case "TRYON_TIMEOUT":
      return "The upstream run timed out. The local credit reservation was refunded; you can retry.";
    case "UPSTREAM_UNREACHABLE":
      return "The API could not reach Clothsy. Check the server's outbound connection and retry.";
    case "CONSENT_REQUIRED":
      return "Confirm the 18+ consent checkbox and try again.";
    case "INVALID_TITLE":
      return "Adjust the garment title so it is 3–120 plain-text characters.";
    case "IMAGE_TOO_LARGE":
    case "PAYLOAD_TOO_LARGE":
      return "An image exceeded the server's size limit. Replace it so pre-flight can re-optimize it.";
    case "UNSUPPORTED_IMAGE_TYPE":
      return "The server detected bytes that are not JPEG or PNG. Replace the image.";
    case "API_NOT_CONFIGURED":
      return "Set NEXT_PUBLIC_API_URL for this build and rebuild the web app.";
    case "NETWORK_ERROR":
      return "Start the API and confirm its ALLOWED_ORIGIN includes this site's origin.";
    default:
      return null;
  }
}

function FailureView({
  failure,
  canRetry,
  onRetry,
}: {
  failure: RunFailure;
  canRetry: boolean;
  onRetry: () => void;
}) {
  const hint = failureHint(failure);
  return (
    <div
      role="alert"
      className="rounded-lg border border-coral/35 bg-coral/[0.06] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="coral">Run failed</Badge>
        <span className="rounded-sm border border-coral/30 px-2 py-0.5 font-mono text-[10px] text-coral">
          {failure.code}
        </span>
        {typeof failure.status === "number" ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45">
            HTTP {failure.status}
          </span>
        ) : null}
        {failure.source === "sse" ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45">
            SSE error event
          </span>
        ) : failure.source === "api" ? (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45">
            Rejected before streaming
          </span>
        ) : null}
      </div>

      {/* API messages are rendered strictly as plain text. */}
      <p className="mt-3 break-words text-sm leading-6 text-paper/85">
        {failure.message}
      </p>

      {hint !== null ? (
        <p className="mt-2 text-sm leading-6 text-paper/60">{hint}</p>
      ) : null}

      {failure.code === "CREDIT_BUDGET_EXHAUSTED" && failure.mode !== undefined ? (
        <p className="mt-2 font-mono text-[11px] leading-5 text-amber-300/90">
          Billing mode hint: mode: {failure.mode}.{" "}
          {failure.mode === "demo"
            ? "The API is in demo mode; raise CREDIT_BUDGET_CAP on the server or wait for active runs to finish."
            : "The API is in live mode; wait for active runs to finish or raise the server's budget cap."}
        </p>
      ) : null}

      {typeof failure.creditsRemaining === "number" ? (
        <p className="mt-3 font-mono text-[11px] text-paper/45">
          credits_used: 0 · credits_remaining: {failure.creditsRemaining} ·
          reservation refunded
        </p>
      ) : null}

      {canRetry ? (
        <div className="mt-4">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 items-center rounded-sm border border-paper/25 px-4 font-mono text-[10px] uppercase tracking-[0.18em] text-paper/80 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Retry run
          </button>
        </div>
      ) : null}
    </div>
  );
}

function CancelledView() {
  return (
    <div
      role="status"
      className="rounded-lg border border-paper/15 bg-paper/[0.03] p-4 sm:p-5"
    >
      <Badge>Run cancelled</Badge>
      <p className="mt-3 font-display text-2xl leading-tight sm:text-3xl">
        Stopped at your request.
      </p>
      <p className="mt-2 max-w-prose text-sm leading-6 text-paper/60">
        The browser aborted the SSE stream. The API observes the disconnect,
        stops the shared run, refunds the reserved credit and skips the cache
        write.
      </p>
    </div>
  );
}

function EventLog({ events }: { events: TryOnEvent[] }) {
  if (events.length === 0) {
    return null;
  }
  return (
    <details className="mt-5 border-t border-paper/10 pt-4">
      <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40 transition-colors hover:text-paper/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid">
        Raw telemetry events ({events.length})
      </summary>
      <ol className="mt-3 space-y-1.5 font-mono text-[11px] leading-5 text-paper/55">
        {events.map((event, index) => (
          <li key={`${index}-${event.stage}`} className="flex gap-3">
            <span className="w-12 shrink-0 text-right text-paper/30">
              {event.elapsed_ms}ms
            </span>
            <span
              className={
                event.stage === "complete"
                  ? "w-24 shrink-0 text-acid"
                  : event.stage === "error"
                    ? "w-24 shrink-0 text-coral"
                    : "w-24 shrink-0 text-paper/60"
              }
            >
              {event.stage}
            </span>
            <span className="min-w-0 break-words">{event.message}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function ResultPanel({
  run,
  personPreviewUrl,
  canRetry,
  onRetry,
  completedAt = null,
  lookbook = null,
  onLoadSample,
  onToast,
}: ResultPanelProps) {
  if (run.status === "idle") {
    return <IdleState onLoadSample={onLoadSample} />;
  }

  const showTimeline = !(run.status === "failed" && run.events.length === 0);
  const finishedAt = run.status === "streaming" ? null : run.finishedAt;
  const activeStage = run.events[run.events.length - 1]?.stage ?? "validated";
  // Shimmer during the queued / polling (and upload) phases while the API
  // generates the preview; the result fades in via FadeImage on completion.
  const shimmerActive =
    run.status === "streaming" &&
    (activeStage === "uploading" ||
      activeStage === "queued" ||
      activeStage === "polling");
  const stageIndex = PIPELINE_STAGES.indexOf(
    activeStage as (typeof PIPELINE_STAGES)[number],
  );
  const progressPct =
    run.status === "complete"
      ? 100
      : Math.round(((Math.max(0, stageIndex) + 1) / PIPELINE_STAGES.length) * 100);

  return (
    <div className="relative p-5 sm:p-6">
      <div
        data-pipeline-progress="true"
        data-progress={progressPct}
        data-stage={run.status === "complete" ? "complete" : activeStage}
        className="absolute inset-x-0 top-0 h-0.5 bg-paper/[0.06]"
      >
        <div
          className="studio-progress-fill h-full bg-acid"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      {showTimeline ? (
        <div className={run.status === "streaming" ? "" : "mb-5"}>
          <PipelineTimeline
            events={run.events}
            status={run.status}
            startedAt={run.startedAt}
            finishedAt={finishedAt}
          />
        </div>
      ) : null}

      {run.status === "streaming" ? (
        <>
          <div
            data-result-skeleton="true"
            data-skeleton-active={shimmerActive ? "true" : "false"}
            data-skeleton-stage={activeStage}
            className="result-skeleton mt-4 flex aspect-[4/5] max-h-[380px] flex-col items-center justify-center gap-3 rounded-lg border border-paper/12 bg-ink-2 p-6 text-center"
          >
            <span
              aria-hidden="true"
              className="h-7 w-7 animate-spin rounded-full border-2 border-paper/15 border-t-acid"
            />
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-acid">
              Preparing your preview
            </p>
            <p className="max-w-xs text-xs leading-5 text-paper/45">
              {shimmerActive
                ? "Queued for generation — streaming live stages."
                : "Validating inputs and checking the cache…"}
            </p>
          </div>
          <p
            role="status"
            aria-live="polite"
            className="mt-4 text-sm leading-6 text-paper/55"
          >
            Streaming live from the API — keep this tab open. Use Cancel to stop
            the run and release the reserved credit.
          </p>
        </>
      ) : null}

      {run.status === "complete" ? (
        <CompleteView
          key={run.runId}
          result={run.result}
          personPreviewUrl={personPreviewUrl}
          completedAt={completedAt}
          lookbook={lookbook}
          onToast={onToast}
        />
      ) : null}

      {run.status === "failed" ? (
        <FailureView
          failure={run.failure}
          canRetry={canRetry}
          onRetry={onRetry}
        />
      ) : null}

      {run.status === "cancelled" ? <CancelledView /> : null}

      <EventLog events={run.events} />
    </div>
  );
}
