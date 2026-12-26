"use client";

import { classNames } from "@/lib/format";
import {
  safeStorageGetItem,
  safeStorageRemoveItem,
  safeStorageSetItem,
} from "@/lib/safe-storage";

export const WALKTHROUGH_DISMISSED_STORAGE_KEY =
  "fitproof_walkthrough_dismissed_v1";

export function loadWalkthroughDismissed(): boolean {
  return safeStorageGetItem(WALKTHROUGH_DISMISSED_STORAGE_KEY) === "1";
}

export function saveWalkthroughDismissed(dismissed: boolean): void {
  if (dismissed) {
    safeStorageSetItem(WALKTHROUGH_DISMISSED_STORAGE_KEY, "1");
  } else {
    safeStorageRemoveItem(WALKTHROUGH_DISMISSED_STORAGE_KEY);
  }
}

type WalkthroughStepKey = "sample" | "consent" | "telemetry";

const WALKTHROUGH_STEPS: readonly {
  key: WalkthroughStepKey;
  label: string;
  shortLabel: string;
}[] = [
  { key: "sample", label: "Load sample", shortLabel: "Load sample" },
  { key: "consent", label: "Consent", shortLabel: "Consent" },
  { key: "telemetry", label: "Run", shortLabel: "Run" },
];

type JudgeWalkthroughProps = {
  /** True once both the person and garment photos have passed pre-flight. */
  sampleReady: boolean;
  /** True only after the user manually ticks the 18+ consent checkbox. */
  consentConfirmed: boolean;
  /** True once at least one run has completed and is stored in history. */
  runCompleted: boolean;
  onDismiss: () => void;
  className?: string;
};

/**
 * Slim, dismissible single-line progress chip. Every step reflects live app
 * state — it only observes, never checks consent or triggers a run itself.
 */
export function JudgeWalkthrough({
  sampleReady,
  consentConfirmed,
  runCompleted,
  onDismiss,
  className,
}: JudgeWalkthroughProps) {
  const completion: Record<WalkthroughStepKey, boolean> = {
    sample: sampleReady,
    consent: consentConfirmed,
    telemetry: runCompleted,
  };
  const doneCount = WALKTHROUGH_STEPS.filter(
    (step) => completion[step.key],
  ).length;

  return (
    <section
      aria-label="Guided judge walkthrough"
      data-judge-walkthrough="true"
      className={classNames(
        "flex h-8 items-center justify-between gap-2 rounded-full border border-acid/25 bg-acid/[0.04] px-3",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2 overflow-hidden">
        <span
          data-walkthrough-progress="true"
          className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-acid"
        >
          {doneCount}/3 steps
        </span>
        <span aria-hidden="true" className="text-paper/25">
          ·
        </span>
        <ol
          aria-label="Walkthrough steps"
          className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em]"
        >
          {WALKTHROUGH_STEPS.map((step, index) => {
            const done = completion[step.key];
            return (
              <li
                key={step.key}
                data-walkthrough-step={step.key}
                data-step-state={done ? "done" : "todo"}
                aria-label={`Step ${index + 1}: ${step.label} — ${done ? "complete" : "pending"}`}
                className={classNames(
                  "flex shrink-0 items-center gap-1",
                  done ? "text-paper/85" : "text-paper/45",
                )}
              >
                <span aria-hidden="true" className={done ? "text-acid" : ""}>
                  {done ? "✓" : "○"}
                </span>
                <span className="hidden sm:inline">{step.shortLabel}</span>
                {index < WALKTHROUGH_STEPS.length - 1 ? (
                  <span aria-hidden="true" className="text-paper/20">
                    →
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss judge walkthrough"
        title="Hide the judge walkthrough (you can restart it from the footer)"
        className="inline-flex h-6 shrink-0 items-center rounded-sm border border-paper/15 px-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/50 transition-colors hover:border-paper/40 hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
      >
        Dismiss
      </button>
    </section>
  );
}
