"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import type { RunHistoryEntry } from "@/lib/history";

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
  backendMode: string | null;
  consent: boolean;
  consentCheckboxChecked: () => boolean;
  runs: RunHistoryEntry[];
  onRunSample: (sampleId: string) => void;
  onRunAllSamples: () => Promise<void>;
  onStartFreshDemo: () => void;
  onRunBenchmark: () => void;
  onCopySummary: () => void;
  onCopySnapshotLink: () => void;
  onExportHtml: () => void;
  onExportJson: () => void;
  onExportMarkdown: () => void;
  onOpenShowcase: () => void;
  onResetStudio: () => void;
  onOpenROI: () => void;
};

type CommandItem = {
  id: string;
  label: string;
  description: string;
  hint?: string;
  disabled: boolean;
  disabledReason?: string;
  action: () => void;
};

const COMMAND_ITEMS: CommandItem[] = [
  {
    id: "load-sample-1",
    label: "Load Sample 1: Camel Oversized Coat",
    description: "Load the camel wool blend oversized coat sample pair.",
    hint: "1",
    disabled: false,
    action: () => {},
  },
  {
    id: "load-sample-2",
    label: "Load Sample 2: White Fitted Tee",
    description: "Load the white cotton fitted tee sample pair.",
    hint: "2",
    disabled: false,
    action: () => {},
  },
  {
    id: "load-sample-3",
    label: "Load Sample 3: Black Midi Dress",
    description: "Load the black silk satin midi dress sample pair.",
    hint: "3",
    disabled: false,
    action: () => {},
  },
  {
    id: "start-fresh-demo",
    label: "Start Fresh Demo",
    description:
      "Cancel any active run, clear the result, restore the walkthrough and load Sample 1 — 18+ consent stays unchecked.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "open-showcase",
    label: "Open Showcase Mode",
    description: "Open the editorial showcase presentation.",
    hint: "S",
    disabled: false,
    action: () => {},
  },
  {
    id: "run-benchmark",
    label: "Run 3× Benchmark",
    description: "Run the 3-pass demo benchmark (1 cold run + 2 repeat runs).",
    hint: "",
    disabled: false,
    disabledReason: "",
    action: () => {},
  },
  {
    id: "copy-summary",
    label: "Copy Judge Summary",
    description: "Copy an honest Markdown benchmark summary to the clipboard.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "copy-snapshot",
    label: "Copy Snapshot Link",
    description: "Copy a read-only session snapshot link (#snapshot=...) to the clipboard.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "export-html",
    label: "Export HTML Report",
    description: "Export a self-contained printable HTML benchmark report.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "export-json",
    label: "Export JSON Report",
    description: "Export the telemetry report as JSON.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "export-markdown",
    label: "Export Markdown Report",
    description: "Export the telemetry report as Markdown.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "keyboard-shortcuts",
    label: "Keyboard Shortcuts",
    description: "Open the keyboard shortcuts dialog.",
    hint: "?",
    disabled: false,
    action: () => {},
  },
  {
    id: "reset-studio",
    label: "Reset Studio",
    description: "Clear both photos, title, 18+ consent and the active result.",
    hint: "",
    disabled: false,
    action: () => {},
  },
  {
    id: "open-roi",
    label: "Merchant ROI Calculator",
    description: "Estimate monthly credits saved and net impact from your real cache telemetry.",
    hint: "",
    disabled: false,
    action: () => {},
  },
];

export function CommandPalette({
  open,
  onClose,
  backendMode,
  consent,
  consentCheckboxChecked,
  runs,
  onRunSample,
  onStartFreshDemo,
  onRunBenchmark,
  onCopySummary,
  onCopySnapshotLink,
  onExportHtml,
  onExportJson,
  onExportMarkdown,
  onOpenShowcase,
  onResetStudio,
  onOpenROI,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const items: CommandItem[] = useMemo(() => {
    const runSample = (sampleId: string) => () => onRunSample(sampleId);
    return COMMAND_ITEMS.map((item) => {
      let action = item.action;
      let disabled = item.disabled;
      let disabledReason = item.disabledReason;
      switch (item.id) {
        case "load-sample-1":
          action = runSample("camel-oversized-coat");
          break;
        case "load-sample-2":
          action = runSample("white-fitted-tee");
          break;
        case "load-sample-3":
          action = runSample("black-midi-dress");
          break;
        case "start-fresh-demo":
          action = onStartFreshDemo;
          break;
        case "open-showcase":
          action = onOpenShowcase;
          break;
        case "run-benchmark":
          action = onRunBenchmark;
          disabled =
            backendMode !== "demo" ||
            !consent ||
            !consentCheckboxChecked();
          disabledReason =
            backendMode !== "demo"
              ? "Demo mode only — the API is not in demo mode."
              : !consent || !consentCheckboxChecked()
                ? "Tick 18+ consent first."
                : "";
          break;
        case "copy-summary":
          action = onCopySummary;
          disabled = runs.length === 0;
          disabledReason = "No completed runs to summarize.";
          break;
        case "copy-snapshot":
          action = onCopySnapshotLink;
          disabled = runs.length === 0;
          disabledReason = "No completed runs to snapshot.";
          break;
        case "export-html":
        case "export-json":
        case "export-markdown":
          action =
            item.id === "export-html"
              ? onExportHtml
                : item.id === "export-json"
                  ? onExportJson
                  : onExportMarkdown;
          disabled = runs.length === 0;
          disabledReason = "No completed runs to export.";
          break;
        case "keyboard-shortcuts":
          action = () => {
            onClose();
          };
          break;
        case "reset-studio":
          action = onResetStudio;
          break;
        case "open-roi":
          action = onOpenROI;
          break;
      }
      return { ...item, action, disabled, disabledReason };
    });
  }, [
    backendMode,
    consent,
    consentCheckboxChecked,
    runs.length,
    onRunSample,
    onStartFreshDemo,
    onRunBenchmark,
    onCopySummary,
    onCopySnapshotLink,
    onExportHtml,
    onExportJson,
    onExportMarkdown,
    onOpenShowcase,
    onResetStudio,
    onOpenROI,
    onClose,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.toLowerCase().trim();
    if (!q) {
      return items;
    }
    return items.filter((item) => {
      const haystack = `${item.label} ${item.description}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [query, items]);

  useEffect(() => {
    if (!open) {
      return;
    }
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    inputRef.current?.focus();
    const initialize = () => {
      setSelectedIndex(0);
    };
    initialize();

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
      if (event.key === "Enter" && !event.repeat) {
        event.preventDefault();
        const active = filteredItems[selectedIndex];
        if (active && !active.disabled) {
          active.action();
        }
        onClose();
        return;
      }
      if (event.key === "ArrowDown" && !event.repeat) {
        event.preventDefault();
        setSelectedIndex((prev) =>
          (prev + 1) % Math.max(filteredItems.length, 1),
        );
        return;
      }
      if (event.key === "ArrowUp" && !event.repeat) {
        event.preventDefault();
        setSelectedIndex((prev) =>
          (prev - 1 + Math.max(filteredItems.length, 1)) %
            Math.max(filteredItems.length, 1),
        );
        return;
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      if (previouslyFocusedRef.current !== null && document.contains(previouslyFocusedRef.current)) {
        previouslyFocusedRef.current.focus();
      }
    };
  }, [open, onClose, filteredItems.length, filteredItems, selectedIndex]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-command-palette="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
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
        aria-labelledby="command-palette-title"
        aria-describedby="command-palette-description"
        tabIndex={-1}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-acid/40 bg-ink shadow-2xl shadow-black/70 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-paper/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
              Command palette
            </p>
            <h2
              id="command-palette-title"
              className="mt-1 font-display text-2xl leading-tight text-paper"
            >
              Command palette
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 shrink-0 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Close
          </button>
        </div>

        <div className="p-4 sm:p-5">
          <div className="mb-4">
            <input
              ref={inputRef}
              type="text"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search actions…"
              className="w-full h-10 rounded-sm border border-paper/15 bg-ink px-3 text-sm text-paper placeholder:text-paper/25 transition-colors focus:border-acid focus:outline-none focus-visible:ring-2 focus-visible:ring-acid/35"
            />
          </div>

          <ul className="space-y-1" aria-label="Commands">
            {filteredItems.length === 0 ? (
              <div className="px-4 py-4 text-center text-sm text-paper/50">
                No matching actions.
              </div>
            ) : (
              filteredItems.map((item, index) => {
                const isSelected = index === selectedIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.disabled) {
                        item.action();
                      }
                      onClose();
                    }}
                    disabled={item.disabled}
                    data-command-item={item.id}
                    aria-pressed={isSelected}
                    className={classNames(
                      "flex flex-col items-start gap-1 px-4 py-3 rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                      isSelected
                        ? "border-acid bg-acid/10"
                        : "border-paper/10 hover:border-paper/30",
                      item.disabled
                        ? "border-paper/20 text-paper/30 cursor-not-allowed opacity-50"
                        : "",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-sm leading-5 text-paper">
                          {item.label}
                        </p>
                        <p className="font-mono text-[9px] leading-4 text-paper/40">
                          {item.description}
                        </p>
                      </div>
                      {item.hint && (
                        <span
                          className="inline-flex h-5 shrink-0 items-center rounded-sm border border-paper/20 px-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/60"
                        >
                          {item.hint}
                        </span>
                      )}
                    </div>
                    {item.disabled && item.disabledReason && (
                      <p className="mt-1 font-mono text-[9px] leading-4 text-coral">
                        {item.disabledReason}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </ul>
        </div>

        <p className="mt-4 text-xs leading-5 text-paper/45">
          Press{" "}
          <kbd className="font-mono text-paper/70">⌃</kbd>{" "}
          <kbd className="font-mono text-paper/70">K</kbd>{" "}
          to open, arrow keys to navigate, Enter to execute, Escape to close.
        </p>
      </div>
    </div>
  );
}
