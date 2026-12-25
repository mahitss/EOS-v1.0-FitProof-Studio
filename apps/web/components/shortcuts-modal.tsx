"use client";

import { useEffect, useRef } from "react";

type ShortcutsModalProps = {
  open: boolean;
  onClose: () => void;
};

type ShortcutRow = {
  keys: string[];
  note?: string;
  description: string;
};

const SHORTCUT_ROWS: ShortcutRow[] = [
  {
    keys: ["Ctrl/Cmd", "Enter"],
    description:
      "Run try-on when both photos are ready, the title is valid and 18+ consent is checked.",
  },
  {
    keys: ["←", "→"],
    note: "Shift for ±10% · Home/End jump to 0%/100%",
    description:
      "Move the Before/After comparison slider divider when its handle is focused.",
  },
  {
    keys: ["Escape"],
    description: "Close the A/B comparison drawer or this shortcuts dialog.",
  },
  {
    keys: ["?"],
    description:
      "Toggle this keyboard shortcuts dialog (ignored while typing in a field).",
  },
  {
    keys: ["S"],
    note: "Ignored while typing in a field · demo/live cache stats require completed runs",
    description: "Open the editorial showcase presentation of the last completed run.",
  },
  {
    keys: ["N"],
    note: "Ignored while typing in a field · only inside Showcase Mode",
    description: "Toggle presenter notes during the showcase presentation.",
  },
  {
    keys: ["Ctrl/Cmd", "K"],
    note: "Ignored while typing in a field",
    description: "Open the command palette to run actions quickly.",
  },
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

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
        // Capture phase so an open dialog closes before (and without) also
        // closing the A/B comparison drawer behind it.
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "?" && !event.repeat) {
        // The dialog is the topmost layer: '?' toggles it closed once and the
        // page-level listener does not also re-open it.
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
        root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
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
        previouslyFocused.focus();
      }
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      data-shortcuts-backdrop="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-sm"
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
        aria-labelledby="shortcuts-modal-title"
        aria-describedby="shortcuts-modal-description"
        tabIndex={-1}
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg border border-acid/30 bg-ink-2 shadow-2xl shadow-black/70 focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-paper/10 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-acid">
              Studio keyboard
            </p>
            <h2
              id="shortcuts-modal-title"
              className="mt-1 font-display text-2xl leading-tight text-paper"
            >
              Keyboard shortcuts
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
          <ul className="space-y-3" aria-label="Keyboard shortcuts list">
            {SHORTCUT_ROWS.map((row) => (
              <li
                key={row.description}
                className="flex flex-col gap-1.5 border-b border-paper/10 pb-3 last:border-b-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <p className="min-w-0 break-words text-sm leading-5 text-paper/75">
                  {row.description}
                </p>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {row.keys.map((key, index) => (
                    <span
                      key={`${row.description}-${key}`}
                      className="inline-flex items-center gap-1.5"
                    >
                      {index > 0 ? (
                        <span
                          aria-hidden="true"
                          className="font-mono text-[10px] text-paper/30"
                        >
                          +
                        </span>
                      ) : null}
                      <kbd className="rounded-sm border border-paper/25 bg-ink px-2 py-1 font-mono text-[10px] leading-none text-paper/85">
                        {key}
                      </kbd>
                    </span>
                  ))}
                  {row.note !== undefined ? (
                    <span className="basis-full font-mono text-[9px] leading-4 text-paper/40">
                      {row.note}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>

          <p
            id="shortcuts-modal-description"
            className="mt-4 text-xs leading-5 text-paper/45"
          >
            Plain-key shortcuts like{" "}
            <kbd className="font-mono text-paper/70">?</kbd> and the slider
            arrows are ignored while you are typing inside an input, textarea,
            select or contenteditable field. Press{" "}
            <kbd className="font-mono text-paper/70">Escape</kbd> or click the
            backdrop to close.
          </p>
        </div>
      </div>
    </div>
  );
}
