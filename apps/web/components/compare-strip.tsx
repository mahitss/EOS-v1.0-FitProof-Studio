"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { RunHistoryEntry } from "@/lib/history";
import { classNames } from "@/lib/format";
import { qrSvgPath } from "@/lib/qr";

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
  /** M035.1: optional 1-line fit notes keyed by garment title. */
  fitNotes: Record<string, string>;
  winnerTitle: string | null;
  onSetFitNote: (garmentTitle: string, note: string) => void;
  /** M036.1: explicitly inspect a pinned look (for ArrowLeft/ArrowRight). */
  onInspect: (id: string) => void;
  /** M036.1: export the 1080x1080 editorial Decision Card PNG. */
  onExportVerdict: () => Promise<boolean>;
  verdictBusy?: boolean;
  /** M037.1: current #snapshot= URL for the QR handoff. */
  snapshotUrl: string | null;
  /** M037.1: native Web Share with PNG/text fallback; returns inline feedback kind. */
  onShare: () => Promise<"shared" | "copied" | "cancelled">;
};

const FIT_NOTE_PRESETS = ["True to size", "Relaxed", "Layering"] as const;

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
  fitNotes,
  winnerTitle,
  onSetFitNote,
  onInspect,
  onExportVerdict,
  verdictBusy = false,
  snapshotUrl,
  onShare,
}: CompareStripProps) {
  const [copied, setCopied] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [verdictSaved, setVerdictSaved] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<"shared" | "copied" | null>(
    null,
  );
  const [shareBusy, setShareBusy] = useState(false);
  const qrTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!verdictSaved) {
      return;
    }
    const timer = window.setTimeout(() => setVerdictSaved(false), 2200);
    return () => window.clearTimeout(timer);
  }, [verdictSaved]);

  useEffect(() => {
    if (shareFeedback === null) {
      return;
    }
    const timer = window.setTimeout(() => setShareFeedback(null), 2200);
    return () => window.clearTimeout(timer);
  }, [shareFeedback]);

  useEffect(() => {
    if (!qrOpen) {
      return;
    }
    // Remember the element that opened the modal (the QR trigger) so focus can
    // be returned to it when the modal closes.
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : qrTriggerRef.current;
    function handleKey(event: globalThis.KeyboardEvent): void {
      if (event.key === "Escape") {
        closeQr();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [qrOpen]);

  function closeQr(): void {
    // Return focus to the QR trigger before unmounting the modal.
    const previous = previousFocusRef.current ?? qrTriggerRef.current;
    previousFocusRef.current = null;
    setQrOpen(false);
    window.requestAnimationFrame(() => {
      previous?.focus({ preventScroll: true });
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.closest('input, textarea, select, [contenteditable="true"]') !== null)
    ) {
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const currentIndex = entries.findIndex((entry) => entry.id === activeId);
      const step = event.key === "ArrowRight" ? 1 : -1;
      const nextIndex =
        currentIndex < 0
          ? 0
          : (currentIndex + step + entries.length) % entries.length;
      onInspect(entries[nextIndex].id);
      return;
    }
    if (event.key === "w" || event.key === "W") {
      event.preventDefault();
      const targetId =
        activeId ?? winnerId ?? entries[0]?.id ?? null;
      if (targetId !== null) {
        onPickWinner(targetId);
      }
    }
  }

  async function handleVerdict(): Promise<void> {
    if (verdictBusy) {
      return;
    }
    const ok = await onExportVerdict();
    if (ok) {
      setVerdictSaved(true);
    }
  }

  async function handleShare(): Promise<void> {
    if (shareBusy) {
      return;
    }
    setShareBusy(true);
    try {
      const result = await onShare();
      if (result === "shared" || result === "copied") {
        setShareFeedback(result);
      }
    } finally {
      setShareBusy(false);
    }
  }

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
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="mx-auto max-w-[1440px] rounded-sm px-5 pb-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid sm:px-8"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40">
          Compare · {entries.length} pinned
          {winnerId !== null ? " · top pick chosen" : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            ref={qrTriggerRef}
            onClick={() => setQrOpen(true)}
            disabled={snapshotUrl === null}
            data-qr-trigger="true"
            aria-label="Show QR code for snapshot link"
            title="Scan to open this compare on your phone"
            className="inline-flex h-7 items-center gap-1 rounded-sm border border-paper/20 px-2 font-mono text-[9px] uppercase tracking-[0.12em] text-paper/70 transition-colors hover:border-acid/50 hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span aria-hidden="true">▦</span> QR
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            disabled={shareBusy}
            data-share-trigger="true"
            className={classNames(
              "inline-flex h-7 items-center rounded-sm border px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-50",
              shareFeedback !== null
                ? "border-acid/60 bg-acid text-ink"
                : "border-paper/20 text-paper/70 hover:border-acid/50 hover:text-acid",
            )}
          >
            {shareBusy
              ? "Sharing…"
              : shareFeedback === "shared"
                ? "Shared ✓"
                : shareFeedback === "copied"
                  ? "Copied ✓"
                  : "Share"}
          </button>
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
            onClick={() => void handleVerdict()}
            disabled={verdictBusy}
            data-verdict-export="true"
            className={classNames(
              "inline-flex h-7 items-center rounded-sm border px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-50",
              verdictSaved
                ? "border-acid/60 bg-acid text-ink"
                : "border-acid/40 bg-acid/[0.06] text-acid hover:bg-acid hover:text-ink",
            )}
          >
            {verdictSaved
              ? "Saved ✓"
              : verdictBusy
                ? "Rendering…"
                : "Verdict PNG"}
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
                  <span
                    className="mt-0.5 block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-paper/45"
                    data-proof-audit={entry.id}
                    title="Browser pre-flight · server latency · cache · API mode — real telemetry only, no fabricated scores"
                  >
                    EXIF ✓ ·{" "}
                    {Math.round(entry.timingsMs.total)}ms ·{" "}
                    {entry.cacheHit ? "HIT" : "MISS"} ·{" "}
                    {entry.mode === "live" ? "LIVE" : "DEMO"}
                    {fitNotes[entry.garmentTitle] !== undefined &&
                    fitNotes[entry.garmentTitle].length > 0
                      ? ` · ${fitNotes[entry.garmentTitle]}`
                      : ""}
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

      {(() => {
        const target =
          entries.find((entry) => entry.id === winnerId) ??
          (winnerTitle !== null
            ? entries.find((entry) => entry.garmentTitle === winnerTitle)
            : undefined) ??
          entries.find((entry) => entry.id === activeId);
        if (target === undefined) {
          return null;
        }
        const currentNote = fitNotes[target.garmentTitle] ?? "";
        return (
          <div
            data-fit-note-row="true"
            className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-paper/10 bg-ink-2 px-2.5 py-1.5"
          >
            <span className="max-w-[180px] truncate font-mono text-[9px] uppercase tracking-[0.12em] text-paper/40">
              Fit note · {target.garmentTitle}
            </span>
            <input
              type="text"
              data-fit-note-input="true"
              value={currentNote}
              maxLength={80}
              onChange={(event) =>
                onSetFitNote(target.garmentTitle, event.target.value)
              }
              aria-label={`Fit note for ${target.garmentTitle}`}
              placeholder="One-line fit note"
              className="h-6 min-w-[120px] flex-1 rounded-sm border border-paper/15 bg-ink px-2 font-mono text-[10px] text-paper placeholder:text-paper/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            />
            <div className="flex items-center gap-1.5">
              {FIT_NOTE_PRESETS.map((preset) => {
                const selected = currentNote === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    data-fit-note-preset={preset}
                    aria-pressed={selected}
                    onClick={() =>
                      onSetFitNote(
                        target.garmentTitle,
                        selected ? "" : preset,
                      )
                    }
                    className={classNames(
                      "inline-flex h-6 items-center rounded-full border px-2 font-mono text-[9px] uppercase tracking-[0.08em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                      selected
                        ? "border-acid/60 bg-acid/15 text-acid"
                        : "border-paper/15 text-paper/50 hover:border-acid/50 hover:text-acid",
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {qrOpen && snapshotUrl !== null
        ? (() => {
            const qr = qrSvgPath(snapshotUrl);
            return (
              <div
                data-qr-backdrop="true"
                onClick={closeQr}
                className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/85 p-5 backdrop-blur-sm"
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="qr-modal-title"
                  aria-label="QR code for compare snapshot"
                  data-qr-modal="true"
                  className="w-full max-w-xs rounded-lg border border-paper/15 bg-ink-2 p-5 text-center shadow-2xl"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p
                      id="qr-modal-title"
                      className="font-mono text-[10px] uppercase tracking-[0.16em] text-acid"
                    >
                      Scan to open on phone
                    </p>
                    <button
                      type="button"
                      onClick={closeQr}
                      data-qr-close="true"
                      aria-label="Close QR code"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-paper/20 font-mono text-xs text-paper/60 hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
                    >
                      ×
                    </button>
                  </div>
                  {qr !== null ? (
                    <svg
                      data-qr-code="true"
                      data-qr-payload={snapshotUrl}
                      viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}
                      role="img"
                      aria-label="QR code encoding the compare snapshot link"
                      className="mx-auto mt-4 block h-56 w-56 rounded-sm bg-paper p-2"
                    >
                      <rect
                        x={-2}
                        y={-2}
                        width={qr.size + 4}
                        height={qr.size + 4}
                        fill="#f2eee3"
                      />
                      <path d={qr.path} fill="#0c0c0b" />
                    </svg>
                  ) : (
                    <p className="mt-4 text-xs text-coral">
                      Link too long for QR — use Copy summary instead.
                    </p>
                  )}
                  <p className="mt-3 break-all font-mono text-[9px] text-paper/40">
                    {snapshotUrl}
                  </p>
                </div>
              </div>
            );
          })()
        : null}
    </section>
  );
}
