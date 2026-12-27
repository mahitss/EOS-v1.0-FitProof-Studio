"use client";

import { useEffect, useState } from "react";
import type { RunHistoryEntry } from "@/lib/history";
import { classNames } from "@/lib/format";

type CompareStripProps = {
  /** 1–3 pinned completed runs, newest first. */
  entries: RunHistoryEntry[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onExport: () => void;
  exportBusy?: boolean;
  personPreviewUrl: string | null;
  /** Currently chosen Top Pick (M034.1). */
  winnerId: string | null;
  onPickWinner: (id: string) => void;
  /** Copies the ready-to-paste verdict, returns true on success (M034.1). */
  onCopySummary: () => Promise<boolean>;
};

/**
 * Slim side-by-side comparison of pinned looks (max 3). Renders only after
 * a user pins 2+ results, so the initial studio stays at 82 visible words.
 */
export function CompareStrip({
  entries,
  activeId,
  onSelect,
  onExport,
  exportBusy = false,
  personPreviewUrl,
  winnerId,
  onPickWinner,
  onCopySummary,
}: CompareStripProps) {
  const [copied, setCopied] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (entries.length < 2) {
    return null;
  }

  async function handleCopy(): Promise<void> {
    if (copyBusy) {
      return;
    }
    setCopyBusy(true);
    try {
      const ok = await onCopySummary();
      if (ok) {
        setCopied(true);
      }
    } finally {
      setCopyBusy(false);
    }
  }

  return (
    <section
      data-compare-strip="true"
      aria-label="Pinned lookbook comparison"
      className="mx-auto max-w-[1440px] px-5 pb-2 sm:px-8"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
          Compare · {entries.length} pinned
          {winnerId !== null ? " · top pick chosen" : ""}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={copyBusy}
            data-compare-copy="true"
            className={classNames(
              "inline-flex h-7 items-center rounded-sm border px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-50",
              copied
                ? "border-acid/60 bg-acid text-ink"
                : "border-paper/20 text-paper/70 hover:border-acid/50 hover:text-acid",
            )}
          >
            {copied ? "Copied ✓" : copyBusy ? "Copying…" : "Copy summary"}
          </button>
          <button
            type="button"
            onClick={onExport}
            disabled={exportBusy}
            data-compare-export="true"
            className="inline-flex h-7 items-center rounded-sm border border-acid/40 bg-acid/[0.06] px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-50"
          >
            {exportBusy ? "Rendering…" : "Contact sheet PNG"}
          </button>
        </div>
      </div>
      <div
        className={classNames(
          "grid gap-2.5",
          entries.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3",
        )}
      >
        {entries.map((entry) => {
          const active = entry.id === activeId;
          const winner = entry.id === winnerId;
          const hasLiveImage = entry.resultUrl.length > 0;
          return (
            <div key={entry.id} className="relative min-w-0">
              <button
                type="button"
                data-compare-entry={entry.id}
                data-top-pick={winner ? "true" : "false"}
                aria-pressed={active}
                onClick={() => onSelect(entry.id)}
                className={classNames(
                  "flex h-[68px] w-full min-w-0 items-center gap-2.5 rounded-md border bg-ink-2 p-2 pr-12 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                  winner
                    ? "border-acid/70 ring-1 ring-acid/30"
                    : active
                      ? "border-acid/60 bg-acid/[0.06]"
                      : "border-paper/10 hover:border-paper/30",
                )}
              >
                <span className="flex h-12 w-10 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-paper/10 bg-ink-3 font-display text-sm text-paper/35">
                  {hasLiveImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote Clothsy result URL is not compatible with next/image optimization
                    <img
                      src={entry.resultUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : personPreviewUrl !== null ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local blob preview is not compatible with next/image optimization
                    <img
                      src={personPreviewUrl}
                      alt=""
                      className="h-full w-full object-cover opacity-60"
                    />
                  ) : (
                    "◫"
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-paper">
                    {entry.garmentTitle}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-paper/45">
                    {Math.round(entry.timingsMs.total)}ms ·{" "}
                    {entry.cacheHit ? "HIT" : "MISS"}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onPickWinner(entry.id);
                }}
                data-pick-winner={entry.id}
                aria-pressed={winner}
                aria-label={`Mark ${entry.garmentTitle} as Top pick`}
                title={winner ? "Top pick — click to clear" : "Mark as Top pick"}
                className={classNames(
                  "absolute right-2 top-1/2 flex h-7 -translate-y-1/2 items-center gap-1 rounded-sm border px-1.5 font-mono text-[9px] uppercase tracking-[0.1em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                  winner
                    ? "border-acid/60 bg-acid/15 text-acid"
                    : "border-paper/15 text-paper/40 hover:border-acid/50 hover:text-acid",
                )}
              >
                <span aria-hidden="true">♛</span>
                {winner ? (
                  <span data-top-pick-chip="true" className="hidden sm:inline">
                    Top pick
                  </span>
                ) : null}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
