"use client";

import { useEffect, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import { saveLookbookCardPng } from "@/lib/lookbook-card";
import { safeHttpUrl } from "@/lib/format";
import { deriveSessionMetrics } from "@/lib/session-metrics";
import { scoreTitleQuality } from "@/lib/title";
import { Badge } from "@/components/ui";
import { BeforeAfterSlider } from "@/components/before-after-slider";
import { LatencyWaterfall } from "@/components/latency-waterfall";
import type { ApiMode, CompleteEvent } from "@/lib/types";
import type { ResultLookbookInfo } from "@/components/result-panel";
import type { RunHistoryEntry } from "@/lib/history";

const SHOWCASE_SOURCE_LABELS: Record<"demo" | "live" | "cache_hit", string> =
  {
    demo: "DEMO MODE",
    live: "LIVE",
    cache_hit: "CACHE HIT",
  };

type ShowcaseModalProps = {
  open: boolean;
  onClose: () => void;
  /** The active completed run result, if any. */
  result: CompleteEvent | null;
  personPreviewUrl: string | null;
  garmentTitle: string;
  /** Epoch ms when the current live result finished. */
  completedAt: number | null;
  /** Snapshot of the completed run's title and pre-flight savings. */
  lookbook: ResultLookbookInfo | null;
  /** Completed-run history, used for session P50/P95 and pre-flight savings. */
  history: RunHistoryEntry[];
  /** Optional historical run (from the lookbook grid) to present instead of the live run. */
  historicalEntry?: RunHistoryEntry | null;
  /**
   * Starts one-click fresh demo round: cancels any active run, clears the
   * result/error, restores the walkthrough and loads Sample 1 without ever
   * auto-checking 18+ consent.
   */
  onStartFreshDemo?: (() => void) | null;
  /** True only after /healthz succeeded in this tab; drives the readiness dot. */
  apiReachable: boolean;
  /** Mode reported by /healthz, shown as factual readiness detail. */
  apiMode: ApiMode | null;
  /** True when both person and garment photos have finished pre-flight. */
  inputsLoaded: boolean;
  /** True when both pre-flight results are valid, API-acceptable blobs. */
  preflightReady: boolean;
  /** React-state mirror of the 18+ consent checkbox; never mutated here. */
  consentConfirmed: boolean;
};

type ReadinessKey = "api" | "inputs" | "preflight" | "consent";

type ReadinessCheck = {
  key: ReadinessKey;
  label: string;
  met: boolean;
  detail: string;
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
    ) !== null
  );
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ShowcaseModal({
  open,
  onClose,
  result,
  personPreviewUrl,
  garmentTitle,
  completedAt,
  lookbook,
  history,
  historicalEntry = null,
  onStartFreshDemo = null,
  apiReachable,
  apiMode,
  inputsLoaded,
  preflightReady,
  consentConfirmed,
}: ShowcaseModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const printButtonRef = useRef<HTMLButtonElement>(null);
  const notesButtonRef = useRef<HTMLButtonElement>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const root = dialogRef.current;
    if (root === null) {
      return;
    }
    // Capture a non-null reference so the keyboard handler below never sees a
    // possibly-null value after the guard above.
    const rootElement: HTMLDivElement = root;

    const focusable = Array.from(
      rootElement.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((element) => element.tabIndex !== -1);
    const target = closeButtonRef.current ?? focusable[0] ?? rootElement;
    target.focus();

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.isComposing) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "n" || event.key === "N") {
        // Toggle presenter notes; ignored while typing in a field.
        if (isEditableTarget(event.target)) {
          return;
        }
        event.preventDefault();
        setNotesOpen((previous) => !previous);
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      if (focusable.length === 0) {
        event.preventDefault();
        rootElement.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const activeInside =
        active instanceof Node && rootElement.contains(active);
      if (event.shiftKey) {
        if (active === first || !activeInside) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !activeInside) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (
        previouslyFocusedRef.current !== null &&
        document.contains(previouslyFocusedRef.current)
      ) {
        previouslyFocusedRef.current.focus();
      }
    };
  }, [open, onClose]);

  // A historical entry (from the lookbook grid) overrides the live run so the
  // showcase can present any completed outfit from session history.
  const effectiveResult =
    historicalEntry !== null
      ? {
          stage: "complete" as const,
          elapsed_ms: historicalEntry.timingsMs.total,
          message: "Historical run",
          result_url: historicalEntry.resultUrl,
          is_demo: historicalEntry.mode === "demo",
          cache_hit: historicalEntry.cacheHit,
          credits_used: historicalEntry.creditsUsed,
          timings_ms: {
            total: historicalEntry.timingsMs.total,
            upload: historicalEntry.timingsMs.upload,
            generation: historicalEntry.timingsMs.generation,
          },
        }
      : result;
  const effectiveGarmentTitle =
    historicalEntry !== null ? historicalEntry.garmentTitle : garmentTitle;
  const effectiveCompletedAt =
    historicalEntry !== null ? historicalEntry.timestamp : completedAt;
  const effectiveLookbook =
    historicalEntry !== null
      ? {
          garmentTitle: historicalEntry.garmentTitle,
          preflightSavings: historicalEntry.preflightSavings,
        }
      : lookbook;

  const hasCompleteRun =
    effectiveResult !== null && effectiveResult.stage === "complete";
  const liveUrl = hasCompleteRun
    ? safeHttpUrl(effectiveResult.result_url)
    : null;
  const isLiveImage =
    hasCompleteRun && !effectiveResult.is_demo && liveUrl !== null;

  const mode = hasCompleteRun
    ? (
        effectiveResult.cache_hit
          ? "cache_hit"
          : effectiveResult.is_demo
            ? "demo"
            : "live"
      )
    : null;
  const modeLabel = mode === null ? "—" : SHOWCASE_SOURCE_LABELS[mode];

  const quality = scoreTitleQuality(effectiveGarmentTitle);
  const metrics = deriveSessionMetrics(history);

  async function handleSaveCard(): Promise<void> {
    if (saveBusy || !hasCompleteRun) {
      return;
    }
    setSaveBusy(true);
    setSaveStatus(null);
    try {
      const exportTimestamp =
        effectiveCompletedAt !== null && effectiveCompletedAt > 0
          ? effectiveCompletedAt
          : Date.now();
      const outcome = await saveLookbookCardPng({
        garmentTitle: effectiveLookbook?.garmentTitle ?? effectiveGarmentTitle,
        isDemo: effectiveResult!.is_demo,
        cacheHit: effectiveResult!.cache_hit,
        totalLatencyMs: effectiveResult!.timings_ms.total,
        preflightSavings: effectiveLookbook?.preflightSavings ?? null,
        timestamp: exportTimestamp,
        resultImageUrl:
          effectiveResult!.is_demo
            ? null
            : (safeHttpUrl(effectiveResult!.result_url) ?? null),
      });
      const detail = outcome.imageIncluded
        ? "result image included"
        : `text + metrics only — ${outcome.note ?? "no result image"}`;
      setSaveStatus(
        `Saved ${outcome.filename} (1200×630 PNG, ${detail}).`,
      );
    } catch (error) {
      setSaveStatus(
        error instanceof Error && error.message
          ? `Card export failed: ${error.message}`
          : "Card export failed.",
      );
    } finally {
      setSaveBusy(false);
    }
  }

  function handlePrint(): void {
    setPrinting(true);
    window.print();
    setPrinting(false);
  }

  const qualityTone: Record<string, "acid" | "amber" | "coral"> = {
    Strong: "acid",
    Good: "amber",
    "Vague — add detail": "coral",
  };

  const pills = [
    { key: "garment", label: "Garment", met: quality.signals.garment },
    { key: "color", label: "Color", met: quality.signals.color },
    { key: "fabric", label: "Fabric", met: quality.signals.fabric },
    { key: "cut", label: "Cut", met: quality.signals.cut },
  ];

  // Compact, factual 4-dot readiness bar derived strictly from live React
  // state: /healthz reachability, loaded inputs, valid pre-flight output and
  // the user's manual 18+ consent. It only observes and never checks consent.
  const readinessChecks: ReadinessCheck[] = [
    {
      key: "api",
      label: "API",
      met: apiReachable,
      detail: apiReachable
        ? apiMode !== null
          ? `${apiMode} mode`
          : "reachable"
        : "not reachable",
    },
    {
      key: "inputs",
      label: "Inputs",
      met: inputsLoaded,
      detail: inputsLoaded ? "2/2 photos" : "0/2 photos",
    },
    {
      key: "preflight",
      label: "Pre-flight",
      met: preflightReady,
      detail: preflightReady ? "outputs valid" : "awaiting both photos",
    },
    {
      key: "consent",
      label: "Consent",
      met: consentConfirmed,
      detail: consentConfirmed ? "verified" : "awaiting 18+ tick",
    },
  ];
  const readinessCount = readinessChecks.filter((check) => check.met).length;
  const demoReady = readinessCount === readinessChecks.length;

  return (
    <div
      data-showcase-modal="true"
      className={classNames(
        "fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6",
        open ? "" : "hidden",
        printing ? "showcase-printing" : "",
      )}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="showcase-modal-title"
        aria-describedby="showcase-modal-description"
        tabIndex={-1}
        className={classNames(
          "showcase-sheet showcase-no-print",
          "relative z-50 w-full max-w-4xl overflow-y-auto rounded-lg border border-acid/40 bg-ink shadow-2xl shadow-black/70 focus:outline-none",
          "showcase-enter",
        )}
      >
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-paper/10 px-5 py-4 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
              Editorial showcase
            </p>
            <h2
              id="showcase-modal-title"
              className="mt-1 font-display text-2xl leading-tight text-paper"
            >
              FitProof Studio — Showcase
            </h2>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {onStartFreshDemo !== null ? (
              <button
                type="button"
                onClick={onStartFreshDemo}
                data-start-fresh-demo="true"
                aria-label="Start Fresh Demo — reset studio and load Sample 1"
                title="Cancel any active run, clear the result, restore the walkthrough and load Sample 1. 18+ consent is never checked automatically."
                className="inline-flex min-h-8 shrink-0 items-center justify-center rounded-sm border border-acid/60 bg-acid/10 px-3 py-1 text-center font-mono text-[10px] uppercase leading-4 tracking-[0.14em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid showcase-no-print"
              >
                <span className="sm:hidden">Start Fresh</span>
                <span className="hidden sm:inline">Start Fresh Demo</span>
              </button>
            ) : null}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close showcase"
              className="inline-flex h-8 shrink-0 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid showcase-no-print"
            >
              Close
            </button>
          </div>
        </div>

        <div
          data-demo-readiness="true"
          data-readiness-all-ready={demoReady}
          data-readiness-count={readinessCount}
          aria-label={`Demo readiness: ${readinessCount} of ${readinessChecks.length} checks ready`}
          className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-paper/10 bg-ink px-5 py-2.5 sm:px-6 showcase-no-print"
        >
          <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-paper/45">
            Demo readiness
          </span>
          <span
            data-readiness-count-label="true"
            className={classNames(
              "inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]",
              demoReady
                ? "border-acid/50 bg-acid/10 text-acid"
                : "border-paper/20 bg-paper/[0.03] text-paper/55",
            )}
          >
            {readinessCount}/{readinessChecks.length}
            {demoReady ? " ready" : ""}
          </span>
          <ul
            aria-label="Demo readiness checks"
            className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
          >
            {readinessChecks.map((check) => (
              <li
                key={check.key}
                data-readiness-item={check.key}
                data-readiness-state={check.met ? "ready" : "pending"}
                title={`${check.label}: ${check.detail}`}
                aria-label={`${check.label}: ${check.met ? "ready" : "pending"} — ${check.detail}`}
                className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[10px] leading-4"
              >
                <span
                  aria-hidden="true"
                  className={classNames(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    check.met
                      ? "bg-acid"
                      : "border border-paper/35 bg-transparent",
                  )}
                />
                <span
                  className={classNames(
                    check.met ? "text-paper/80" : "text-paper/40",
                  )}
                >
                  {check.label}
                </span>
                <span className="hidden text-paper/35 sm:inline">
                  {check.detail}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-5 sm:p-6" id="showcase-modal-description">
          {/* Empty state when no run is complete yet */}
          {!hasCompleteRun ? (
            <div className="rounded-lg border border-paper/12 bg-ink/30 p-8 sm:p-10 text-center">
              <span
                aria-hidden="true"
                className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-paper/15 font-display text-3xl text-paper/20"
              >
                ◐
              </span>
              <h3 className="mt-6 font-display text-xl leading-tight text-paper">
                No completed run to showcase yet
              </h3>
              <p className="mt-3 max-w-md mx-auto text-sm leading-6 text-paper/60">
                Load a sample pair, confirm 18+ consent and generate a run.
                Once a run completes, open this view again to present the
                result as an editorial tear-sheet.
              </p>
              <p className="mt-4 text-xs leading-5 text-paper/40">
                Tip: press <kbd className="font-mono text-paper/70">S</kbd> to
                open this showcase when a run is complete.
              </p>
              {onStartFreshDemo !== null ? (
                <div className="mt-5 flex justify-center">
                  <button
                    type="button"
                    onClick={onStartFreshDemo}
                    data-start-fresh-demo-empty="true"
                    className="inline-flex min-h-10 items-center justify-center rounded-sm border border-acid bg-acid px-4 py-2 text-center font-mono text-[10px] font-semibold uppercase leading-4 tracking-[0.16em] text-ink transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid showcase-no-print"
                  >
                    Start Fresh Demo — Load Sample 1
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              {/* Mode badge + title */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-2">
                  <Badge
                    tone={
                      mode === "demo"
                        ? "amber"
                        : mode === "cache_hit"
                          ? "acid"
                          : "acid"
                    }
                  >
                    {modeLabel}
                  </Badge>
                  {isLiveImage ? (
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/50">
                      AI-generated preview · illustrative only
                    </span>
                  ) : null}
                </div>
                <button
                  ref={printButtonRef}
                  type="button"
                  onClick={handlePrint}
                  aria-label="Print showcase tear-sheet"
                  className="inline-flex h-9 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid showcase-no-print"
                >
                  Print
                </button>
                <button
                  ref={notesButtonRef}
                  type="button"
                  onClick={() => setNotesOpen((previous) => !previous)}
                  aria-pressed={notesOpen}
                  aria-label="Toggle presenter notes"
                  className={classNames(
                    "inline-flex h-9 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid showcase-no-print",
                    notesOpen
                      ? "border-acid/60 bg-acid/10 text-acid"
                      : "border-paper/20 text-paper/70 hover:border-acid hover:text-acid",
                  )}
                >
                  {notesOpen ? "Hide notes" : "Notes"}
                </button>
              </div>

              <h3 className="font-display text-lg leading-snug text-paper sm:text-xl mb-2">
                {effectiveGarmentTitle.length > 0
                  ? effectiveGarmentTitle
                  : "Untitled try-on"}
              </h3>

              {/* Title quality score + 4-pill breakdown */}
              <div className="rounded-md border border-paper/10 bg-ink/30 p-4 sm:p-5 mb-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40">
                    Title quality score
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge tone={qualityTone[quality.label]}>
                      {quality.label}
                    </Badge>
                    <span className="font-mono text-[11px] text-paper/65">
                      {quality.score}/100
                    </span>
                  </div>
                </div>
                <ul
                  aria-label="Title score breakdown"
                  className="flex flex-wrap gap-1.5"
                >
                  {pills.map((pill) => {
                    const stateLabel = pill.met ? "present" : "missing";
                    return (
                      <li
                        key={pill.key}
                        data-title-check={pill.key}
                        data-check-state={stateLabel}
                        aria-label={`${pill.label}: ${stateLabel}`}
                        className={classNames(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em]",
                          pill.met
                            ? "border-acid/45 bg-acid/10 text-acid"
                            : "border-paper/20 bg-paper/[0.03] text-paper/45",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className="text-[11px] leading-none"
                        >
                          {pill.met ? "✓" : "○"}
                        </span>
                        <span>{pill.label}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Before/After slider + waterfall */}
              <div className="grid gap-6 sm:grid-cols-2 lg:gap-8 mb-6">
                <div className="rounded-lg border border-paper/12 bg-ink p-4 sm:p-5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40 mb-3">
                    Before &amp; after
                  </p>
                  {isLiveImage && liveUrl !== null ? (
                    <>
                      <BeforeAfterSlider
                        beforeSrc={personPreviewUrl}
                        afterSrc={liveUrl}
                        beforeAlt="Original person photo"
                        afterAlt="AI-generated try-on preview"
                        beforeLabel="Before"
                        afterLabel="After"
                      />
                      <p className="mt-3 text-xs leading-5 text-paper/50">
                        AI-generated preview — illustrative only; fit, fabric
                        and color may differ from the physical garment.
                      </p>
                    </>
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-md border border-paper/10 bg-ink/20 text-paper/40 text-sm font-mono">
                      {effectiveResult.is_demo
                        ? "No live AI image in demo mode."
                        : "Completed without a usable result image."}
                    </div>
                  )}
                </div>
                <div>
                  <LatencyWaterfall
                    timings={effectiveResult.timings_ms}
                    cacheHit={effectiveResult.cache_hit}
                    title="Pipeline latency waterfall"
                    className="mb-4"
                  />
                  {/* Session P50/P95 + pre-flight savings */}
                  <div className="rounded-md border border-paper/10 bg-ink/30 p-4 sm:p-5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40 mb-3">
                      Session metrics
                    </p>
                    <dl className="grid gap-2 sm:grid-cols-2 text-sm font-mono">
                      <div className="flex items-baseline gap-1">
                        <dt className="text-paper/45">P50 total latency</dt>
                        <dd className="text-paper/70">
                          {formatLatencyMs(metrics.p50TotalMs)}
                        </dd>
                      </div>
                      <div className="flex items-baseline gap-1">
                        <dt className="text-paper/45">P95 total latency</dt>
                        <dd className="text-paper/70">
                          {formatLatencyMs(metrics.p95TotalMs)}
                        </dd>
                      </div>
                      <div className="flex items-baseline gap-1 sm:col-span-2">
                        <dt className="text-paper/45">Pre-flight savings</dt>
                        <dd className="text-paper/70">
                          {formatBytes(metrics.preflightSavedBytes)}
                          {metrics.preflightSavedPercent !== null ? (
                            <>
                              &nbsp;({metrics.preflightSavedPercent.toFixed(1)}%)
                            </>
                          ) : null}
                        </dd>
                      </div>
                      <div className="flex items-baseline gap-1 sm:col-span-2">
                        <dt className="text-paper/45">Runs recorded</dt>
                        <dd className="text-paper/70">
                          {metrics.totalRuns}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              </div>

              {/* Save card + status */}
              <div className="flex flex-wrap items-center gap-3 mb-6">
                <button
                  ref={saveButtonRef}
                  type="button"
                  onClick={() => void handleSaveCard()}
                  disabled={saveBusy}
                  aria-busy={saveBusy}
                  title="Download a 1200×630 editorial lookbook card as PNG"
                  className={classNames(
                    "inline-flex h-9 items-center rounded-sm border border-acid/60 bg-acid/[0.06] px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-60",
                    saveBusy && "cursor-wait",
                  )}
                >
                  {saveBusy ? "Rendering…" : "Save card (PNG)"}
                </button>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/35">
                  1200×630 PNG · rendered locally
                </span>
              </div>
              {saveStatus !== null ? (
                <p
                  role="status"
                  className="mt-2 break-words text-xs leading-5 text-paper/50"
                >
                  {saveStatus}
                </p>
              ) : null}

              {/* Presenter notes cue card */}
              {notesOpen && (
                <div
                  className="mt-6 rounded-lg border border-paper/12 bg-ink/30 p-4 sm:p-5"
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-acid">
                      Presenter notes
                    </p>
                    <span
                      className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper/40"
                    >
                      {notesOpen ? "Hide (N)" : "Show (N)"}
                    </span>
                  </div>
                  <p className="text-sm leading-6 text-paper/70">
                    {!hasCompleteRun ? (
                      <>
                        No run to present yet. Load a sample pair, tick 18+
                        consent, then generate. Once a run completes, open this
                        view to present the result as an editorial tear-sheet.
                      </>
                    ) : mode === "cache_hit" ? (
                      <>
                        Cache hit recorded — this outfit was served from the
                        SHA-256 cache for 0 credits. Highlight the cache speedup
                        and credits saved to the judge.
                      </>
                    ) : (
                      <>
                        Cold run complete — photos were pre-flighted (EXIF
                        stripped and resized when re-encoded, metadata-free
                        originals kept as-is, always under 4 MB), the server
                        pipeline was timed, and pre-flight savings were applied.
                        Highlight the end-to-end latency and honest demo/live
                        state.
                      </>
                    )}
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function formatLatencyMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${value} ms`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(1)} MB`;
}
