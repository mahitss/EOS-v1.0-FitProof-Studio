"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import type { RunHistoryEntry } from "@/lib/history";
import { triggerBlobDownload } from "@/lib/download";
import {
  calculateROI,
  type ROIInputs,
  formatCredits,
  formatPct,
  formatUSD,
} from "@/lib/roi";
import { deriveSessionMetrics } from "@/lib/session-metrics";

type ROIDrawerProps = {
  open: boolean;
  onClose: () => void;
  /** Completed runs from session history; used for the measured cache rate. */
  runs: RunHistoryEntry[];
  /** Optional preset monthly try-on volume (e.g. from a merchant profile). */
  defaultMonthlyTryOns?: number | null;
  /** Optional preset average order value ($). */
  defaultAOV?: number | null;
  /** Optional preset return rate (%). */
  defaultReturnRatePct?: number | null;
  /** Optional preset cost per run ($). */
  defaultCostPerRun?: number | null;
};

/** Number of completed runs needed before the measured cache rate is trusted. */
const MEASURED_MIN_RUNS = 2;

/** Default slider bounds. */
const SLIDER_MIN = 0;
const SLIDER_MAX_TRY_ONS = 100_000;
const SLIDER_MAX_AOV = 1000;
const SLIDER_MAX_RETURN = 100;
const SLIDER_MAX_COST = 50;

type FormState = {
  monthlyTryOns: string;
  aov: string;
  returnRatePct: string;
  costPerRun: string;
};

type ROIDrawerDefaults = {
  defaultMonthlyTryOns?: number | null;
  defaultAOV?: number | null;
  defaultReturnRatePct?: number | null;
  defaultCostPerRun?: number | null;
};

function initialForm(defaults: ROIDrawerDefaults): FormState {
  return {
    monthlyTryOns:
      defaults.defaultMonthlyTryOns !== null &&
      defaults.defaultMonthlyTryOns !== undefined
        ? String(defaults.defaultMonthlyTryOns)
        : "",
    aov:
      defaults.defaultAOV !== null && defaults.defaultAOV !== undefined
        ? String(defaults.defaultAOV)
        : "",
    returnRatePct:
      defaults.defaultReturnRatePct !== null &&
      defaults.defaultReturnRatePct !== undefined
        ? String(defaults.defaultReturnRatePct)
        : "",
    costPerRun:
      defaults.defaultCostPerRun !== null &&
      defaults.defaultCostPerRun !== undefined
        ? String(defaults.defaultCostPerRun)
        : "",
  };
}

export function ROIDrawer({
  open,
  onClose,
  runs,
  defaultMonthlyTryOns = null,
  defaultAOV = null,
  defaultReturnRatePct = null,
  defaultCostPerRun = null,
}: ROIDrawerProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [form, setForm] = useState<FormState>(() =>
    initialForm({
      defaultMonthlyTryOns,
      defaultAOV,
      defaultReturnRatePct,
      defaultCostPerRun,
    }),
  );
  const [copyConfirmed, setCopyConfirmed] = useState(false);

  // Computed from the form inputs + the real measured session cache rate.
  const metrics = useMemo(() => {
    const measured = deriveSessionMetrics(runs);
    const totalRuns = measured.totalRuns;
    const measuredRate =
      totalRuns >= MEASURED_MIN_RUNS && measured.cacheHits > 0
        ? measured.cacheHits / totalRuns
        : null;
    const inputs: ROIInputs = {
      monthlyTryOns: Number(form.monthlyTryOns) || 0,
      aov: Number(form.aov) || 0,
      returnRatePct: Number(form.returnRatePct) || 0,
      costPerRun: Number(form.costPerRun) || 0,
      cacheHitRate: measuredRate,
    };
    return calculateROI(inputs);
  }, [form, runs]);

  // Modal lifecycle: focus trap / restore, Escape, backdrop.
  useEffect(() => {
    if (!open) {
      return;
    }
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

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
      if (event.key !== "Tab") {
        return;
      }
      const root = dialogRef.current;
      if (root === null) {
        return;
      }
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.tabIndex !== -1);
      if (focusable.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const activeInside = active instanceof Node && root.contains(active);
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
      if (previouslyFocused !== null && document.contains(previouslyFocused)) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, onClose]);

  const buildROIMarkdown = useCallback(() => {
    const modeLabel =
      metrics.cacheHitRateMode === "measured"
        ? `Measured session cache rate: ${formatPct(metrics.cacheHitRate)} (${runs.length} completed runs)`
        : `Modeled cache-hit assumption: ${formatPct(metrics.cacheHitRate)} (fewer than 2 completed runs)`;
    const monthlyTryOns = Number(form.monthlyTryOns) || 0;
    const lines = [
      "FitProof Studio · Merchant ROI brief",
      "",
      "Inputs:",
      `  Monthly try-ons: ${monthlyTryOns}`,
      `  Average order value: ${formatUSD(Number(form.aov) || 0)}`,
      `  Return rate: ${form.returnRatePct || "0"}%`,
      `  Cost per run: ${formatUSD(Number(form.costPerRun) || 0)}`,
      "",
      "Results:",
      `  Credits saved / month: ${formatCredits(metrics.creditsSavedMonthly)}`,
      `  Cache savings / month: ${formatUSD(metrics.cacheSavingsMonthly)}`,
      `  Projected return savings / month: ${formatUSD(metrics.projectedReturnSavings.low)} – ${formatUSD(metrics.projectedReturnSavings.high)}`,
      `  Net monthly impact: ${formatUSD(metrics.netMonthlyImpact)}`,
      "",
      modeLabel,
      "Notes: Cache savings are measured from real session telemetry; return savings are modeled retail assumptions (5–15% of return cost avoided), not guaranteed outcomes.",
    ];
    return lines.join("\n");
  }, [form, metrics, runs]);

  const copyText = useMemo(() => buildROIMarkdown(), [buildROIMarkdown]);

  if (!open) {
    return null;
  }

  function handleInput(field: keyof FormState, value: string): void {
    const sanitized = value.replace(/[^0-9.]/g, "");
    setForm((prev) => ({ ...prev, [field]: sanitized }));
  }

  function handleCopy(): void {
    if (
      typeof navigator === "undefined" ||
      navigator.clipboard === undefined ||
      typeof navigator.clipboard.writeText !== "function"
    ) {
      return;
    }
    navigator.clipboard.writeText(copyText);
    setCopyConfirmed(true);
    window.setTimeout(() => setCopyConfirmed(false), 2200);
  }

  function handleDownloadMarkdown(): void {
    const markdown = buildROIMarkdown();
    const timestamp = new Date().toISOString().slice(0, 10);
    const filename = `fitproof-roi-brief-${timestamp}.md`;
    triggerBlobDownload(
      new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
      filename,
    );
  }

  const inputsReady =
    Number(form.monthlyTryOns) > 0 &&
    Number(form.aov) > 0 &&
    Number(form.costPerRun) > 0;

  return (
    <div
      data-roi-drawer-backdrop="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/85 p-4 backdrop-blur-sm"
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
        aria-labelledby="roi-drawer-title"
        aria-describedby="roi-drawer-description"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-acid/35 bg-ink-2 shadow-2xl shadow-black/70 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-paper/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
              Merchant ROI
            </p>
            <h2
              id="roi-drawer-title"
              className="mt-1 font-display text-2xl leading-tight text-paper"
            >
              ROI Calculator
            </h2>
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

        <div className="p-4 sm:p-5">
          <p id="roi-drawer-description" className="mt-2 mb-4 text-sm leading-6 text-paper/60">
            Connect your real FitProof session telemetry (cache hits, latency)
            to honest e-commerce economics. Cache savings are measured from your
            completed runs; return savings are modeled retail assumptions.
          </p>

          {/* Inputs */}
          <div className="space-y-3 mb-6">
            {[
              {
                id: "monthlyTryOns",
                label: "Monthly try-ons",
                sub: "Try-on volume per month",
                min: SLIDER_MIN,
                max: SLIDER_MAX_TRY_ONS,
                step: 100,
                unit: "",
              },
              {
                id: "aov",
                label: "Average order value ($)",
                sub: "Avg revenue per converted order",
                min: SLIDER_MIN,
                max: SLIDER_MAX_AOV,
                step: 10,
                unit: "$",
              },
              {
                id: "returnRatePct",
                label: "Return rate (%)",
                sub: "Share of orders returned",
                min: SLIDER_MIN,
                max: SLIDER_MAX_RETURN,
                step: 1,
                unit: "%",
              },
              {
                id: "costPerRun",
                label: "Cost per run ($)",
                sub: "Cost of one paid try-on",
                min: SLIDER_MIN,
                max: SLIDER_MAX_COST,
                step: 0.1,
                unit: "$",
              },
            ].map((field) => {
              const value = form[field.id as keyof FormState];
              return (
                <div
                  key={field.id}
                  className="flex flex-col gap-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor={`roi-${field.id}`}
                      className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/60"
                    >
                      {field.label}
                    </label>
                    <span
                      className="font-mono text-xs font-medium text-paper"
                      data-roi-slider-value={field.id}
                    >
                      {value.length > 0 ? value + field.unit : String(field.min)}
                    </span>
                  </div>
                  <input
                    id={`roi-${field.id}`}
                    type="range"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={
                      value.length > 0
                        ? String(
                            Math.min(
                              Math.max(Number(value) || field.min, field.min),
                              field.max,
                            ),
                          )
                        : String(field.min)
                    }
                    onInput={(event) =>
                      handleInput(
                        field.id as keyof FormState,
                        (event.target as HTMLInputElement).value,
                      )
                    }
                    className="w-full accent-acid cursor-pointer"
                  />
                </div>
              );
            })}
          </div>

          {/* Cache rate note (measured vs modeled) */}
          <div
            className="rounded-md border border-paper/10 bg-paper/[0.02] px-3 py-2.5 mb-6"
          >
            <p className="font-mono text-[9px] leading-5 text-paper/55">
              {metrics.cacheHitRateMode === "measured"
                ? `Cache rate: ${formatPct(metrics.cacheHitRate)} measured from ${runs.length} completed session runs.`
                : `Cache rate: ${formatPct(metrics.cacheHitRate)} modeled assumption (fewer than 2 completed runs — run try-ons to measure your real rate).`}
            </p>
          </div>

          {/* Outputs */}
          <div className="grid gap-3 mb-6 sm:grid-cols-3">
            <div className="rounded-md border border-paper/10 bg-ink px-3 py-3">
              <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper/40">
                Credits saved / month
              </dt>
              <dd className="mt-1 font-display text-lg leading-tight text-acid">
                {formatCredits(metrics.creditsSavedMonthly)}
              </dd>
            </div>
            <div className="rounded-md border border-paper/10 bg-ink px-3 py-3">
              <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-paper/40">
                Cache savings / month
              </dt>
              <dd className="mt-1 font-display text-lg leading-tight text-paper">
                {formatUSD(metrics.cacheSavingsMonthly)}
              </dd>
            </div>
            <div className="rounded-md border border-acid/40 bg-acid/10 px-3 py-3">
              <dt className="font-mono text-[9px] uppercase tracking-[0.14em] text-acid/70">
                Net monthly impact
              </dt>
              <dd className="mt-1 font-display text-lg leading-tight text-acid">
                {formatUSD(metrics.netMonthlyImpact)}
              </dd>
            </div>
          </div>

          <p className="mb-4 font-mono text-[9px] leading-5 text-paper/50">
            Projected return savings / month:{ " "}
            <span className="font-mono text-paper/70">
              {formatUSD(metrics.projectedReturnSavings.low)} –
              {formatUSD(metrics.projectedReturnSavings.high)}
            </span>{" "}
            (modeled: 5–15% of return cost avoided).
          </p>

          <div className="pt-4 border-t border-paper/10 flex flex-wrap items-center justify-between gap-3 sm:justify-end">
            <p className="font-mono text-[9px] leading-5 text-paper/45">
              Modeled figures are retail assumptions, not guarantees.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!inputsReady}
                data-roi-copy="true"
                className={classNames(
                  "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-50",
                  copyConfirmed
                    ? "border-acid/60 bg-acid text-ink"
                    : "border-paper/20 text-paper/70 hover:border-acid/50 hover:text-acid",
                )}
              >
                {copyConfirmed ? "Copied ✓" : "Copy ROI brief"}
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                disabled={!inputsReady}
                data-roi-download="true"
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-paper/20 px-3 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid hover:border-acid/50 hover:text-acid disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span aria-hidden="true">⤓</span> Download .md
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
