"use client";

import { classNames } from "@/lib/format";

export const WALKTHROUGH_DISMISSED_STORAGE_KEY =
  "fitproof_walkthrough_dismissed_v1";

export function loadWalkthroughDismissed(): boolean {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return false;
    }
    return (
      window.localStorage.getItem(WALKTHROUGH_DISMISSED_STORAGE_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export function saveWalkthroughDismissed(dismissed: boolean): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return;
    }
    if (dismissed) {
      window.localStorage.setItem(WALKTHROUGH_DISMISSED_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(WALKTHROUGH_DISMISSED_STORAGE_KEY);
    }
  } catch {
    // Storage may be blocked (private mode); the in-memory state still works.
  }
}

type WalkthroughStepKey = "sample" | "consent" | "telemetry";

type WalkthroughStep = {
  key: WalkthroughStepKey;
  label: string;
};

const WALKTHROUGH_STEPS: readonly WalkthroughStep[] = [
  { key: "sample", label: "Load a sample pair" },
  { key: "consent", label: "Confirm 18+ consent" },
  { key: "telemetry", label: "Run & inspect telemetry" },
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
 * Non-blocking 3-step guided judge walkthrough. Every step reflects live app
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
        "rounded-lg border border-acid/25 bg-acid/[0.04] px-4 py-3 sm:px-5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-sm border border-acid/40 bg-acid/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.18em] text-acid">
            Judge walkthrough
          </span>
          <span
            data-walkthrough-progress="true"
            className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45"
          >
            {doneCount}/3 steps complete
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss judge walkthrough"
          title="Hide the judge walkthrough (you can restart it from the footer)"
          className="inline-flex h-7 items-center rounded-sm border border-paper/15 px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-paper/55 transition-colors hover:border-paper/40 hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          Dismiss
        </button>
      </div>

      <ol
        aria-label="Walkthrough steps"
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2"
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
                "flex min-w-0 items-center gap-1.5 text-xs leading-5",
                done ? "text-paper/80" : "text-paper/50",
              )}
            >
              <span
                aria-hidden="true"
                className={classNames(
                  "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border font-mono text-[9px]",
                  done
                    ? "border-acid bg-acid text-ink"
                    : "border-paper/25 text-paper/45",
                )}
              >
                {done ? "✓" : "○"}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-paper/35">
                {index + 1}.
              </span>
              <span className="min-w-0 break-words">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
