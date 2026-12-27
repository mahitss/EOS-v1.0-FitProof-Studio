"use client";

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
}: CompareStripProps) {
  if (entries.length < 2) {
    return null;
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
        </p>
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
      <div
        className={classNames(
          "grid gap-2.5",
          entries.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3",
        )}
      >
        {entries.map((entry) => {
          const active = entry.id === activeId;
          const hasLiveImage = entry.resultUrl.length > 0;
          return (
            <button
              key={entry.id}
              type="button"
              data-compare-entry={entry.id}
              aria-pressed={active}
              onClick={() => onSelect(entry.id)}
              className={classNames(
                "flex min-w-0 items-center gap-2.5 rounded-md border bg-ink-2 p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                active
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
          );
        })}
      </div>
    </section>
  );
}
