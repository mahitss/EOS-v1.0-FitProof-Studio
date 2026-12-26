"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  describePreflightError,
  optimizeImage,
  type PreflightResult,
  type QualityDiagnostics,
} from "@/lib/preflight";
import { classNames, formatBytes } from "@/lib/format";
import { useObjectUrl } from "@/lib/use-object-url";
import { FadeImage } from "@/components/fade-image";

type UploadCardProps = {
  fieldId: string;
  index: string;
  label: string;
  hint: string;
  value: PreflightResult | null;
  onChange: (next: PreflightResult | null) => void;
  disabled?: boolean;
};

function QualitySignals({ quality }: { quality: QualityDiagnostics }) {
  const hasWarnings = quality.signals.some((signal) => signal.level === "warn");
  return (
    <div
      role="group"
      aria-label="Quality signals"
      className="mt-3 rounded-md border border-paper/10 bg-ink px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
          Quality signals
        </p>
        <p className="font-mono text-[10px] leading-4 text-paper/35">
          brightness {Math.round(quality.meanLuminance)}/255 · detail{" "}
          {quality.laplacianVariance.toFixed(1)} · ratio{" "}
          {quality.aspectRatio.toFixed(2)}
        </p>
      </div>
      <ul className="mt-2 grid gap-1.5">
        {quality.signals.map((signal) => (
          <li
            key={signal.code}
            className="flex items-start gap-2 text-xs leading-5"
          >
            <span
              aria-hidden="true"
              className={classNames(
                "mt-[7px] inline-block h-1.5 w-1.5 shrink-0 rounded-full",
                signal.level === "warn" ? "bg-amber-300" : "bg-acid",
              )}
            />
            <span className="min-w-0 break-words">
              <span
                className={classNames(
                  "font-medium",
                  signal.level === "warn"
                    ? "text-amber-300"
                    : "text-paper/80",
                )}
              >
                {signal.label}
              </span>
              <span className="text-paper/45"> · {signal.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      {hasWarnings ? (
        <p className="mt-2 text-[11px] leading-4 text-paper/40">
          Advisory only — upload is never blocked.
        </p>
      ) : null}
    </div>
  );
}

export function UploadCard({
  fieldId,
  index,
  label,
  hint,
  value,
  onChange,
  disabled = false,
}: UploadCardProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const requestIdRef = useRef(0);
  const previewUrl = useObjectUrl(value?.blob ?? null);

  useEffect(
    () => () => {
      // Invalidate any in-flight optimization when this card unmounts.
      requestIdRef.current += 1;
    },
    [],
  );

  async function handleFile(file: File | null | undefined): Promise<void> {
    if (!file || disabled) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setBusy(true);
    setError(null);
    if (value !== null) {
      onChange(null);
    }
    try {
      const result = await optimizeImage(file);
      if (requestIdRef.current !== requestId) {
        return;
      }
      onChange(result);
    } catch (caught) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setError(describePreflightError(caught));
    } finally {
      if (requestIdRef.current === requestId) {
        setBusy(false);
      }
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    // Reset so selecting the same file again still fires a change event.
    event.target.value = "";
    void handleFile(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    if (disabled || busy) {
      return;
    }
    void handleFile(event.dataTransfer.files?.[0]);
  }

  function handleRemove(): void {
    if (disabled || busy) {
      return;
    }
    requestIdRef.current += 1;
    setBusy(false);
    setError(null);
    onChange(null);
  }

  const outputLabel =
    value === null
      ? ""
      : value.outputType === "image/png"
        ? "PNG"
        : value.sourceType === "image/png"
          ? "JPEG (from PNG)"
          : "JPEG";

  return (
    <div className="studio-card rounded-lg border border-paper/12 bg-ink-2 p-3.5 sm:p-4">
      <div className="flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-paper/45">
            <span className="text-acid">{index}</span> · {label}
          </p>
          <p className="mt-0.5 truncate text-xs leading-5 text-paper/55">{hint}</p>
        </div>
        {value !== null ? (
          <span
            data-preflight-savings-chip="true"
            className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-acid/35 bg-acid/[0.08] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-acid"
          >
            {value.keptOriginal
              ? "Metadata-free"
              : `−${formatBytes(Math.max(0, value.originalBytes - value.optimizedBytes))} · EXIF stripped`}
          </span>
        ) : null}
      </div>

      <div className="mt-3">
        {busy ? (
          <div
            role="status"
            aria-live="polite"
            className="flex aspect-[4/3] min-h-[112px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-acid/40 bg-acid/[0.04] px-4 py-3 text-center"
          >
            <span
              aria-hidden="true"
              className="h-5 w-5 animate-spin rounded-full border-2 border-paper/20 border-t-acid"
            />
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-acid">
              Optimizing in your browser…
            </p>
            <p className="text-xs text-paper/50">
              Resizing, re-encoding and stripping metadata.
            </p>
          </div>
        ) : value !== null ? (
          <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
            <div className="relative aspect-[4/5] overflow-hidden rounded-md border border-paper/12 bg-ink-3">
              {previewUrl !== null ? (
                <FadeImage
                  src={previewUrl}
                  alt={`${label} pre-flight preview`}
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex h-full items-center justify-center font-mono text-[10px] uppercase tracking-[0.18em] text-paper/30">
                  Loading…
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium leading-5 text-paper">
                  {formatBytes(value.originalBytes)} →{" "}
                  {formatBytes(value.optimizedBytes)} ·{" "}
                  {value.keptOriginal ? "Metadata-free" : "EXIF stripped"} ·
                  Ready
                </p>
                <p className="mt-1.5 break-words font-mono text-[11px] leading-5 text-paper/45">
                  {value.resized
                    ? `${value.originalWidth}×${value.originalHeight} → ${value.width}×${value.height} px`
                    : `${value.width}×${value.height} px`}{" "}
                  · {outputLabel} · {value.clientPreflightMs} ms in browser
                </p>
                {value.transparencyFlattened ? (
                  <p className="mt-1.5 text-xs leading-5 text-amber-300/90">
                    PNG converted to JPEG on a white matte to stay comfortably
                    under 4 MB.
                  </p>
                ) : null}
                {value.keptOriginal ? (
                  <p className="mt-1.5 text-xs leading-5 text-paper/45">
                    Already compact &amp; metadata-free — original bytes kept
                    as-is.
                  </p>
                ) : !value.resized &&
                  value.originalBytes === value.optimizedBytes ? (
                  <p className="mt-1.5 text-xs leading-5 text-paper/45">
                    Already compact — re-encoded cleanly.
                  </p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label
                  className={classNames(
                    "relative inline-flex h-8 cursor-pointer items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/75 transition-colors hover:border-paper/45 hover:text-paper focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-acid",
                    disabled && "pointer-events-none opacity-40",
                  )}
                >
                  Replace
                  <input
                    type="file"
                    accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                    disabled={disabled}
                    onChange={handleInputChange}
                    aria-label={`Replace ${label}`}
                    className="sr-only"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleRemove}
                  disabled={disabled}
                  className="inline-flex h-8 items-center rounded-sm border border-paper/15 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/55 transition-colors hover:border-coral/50 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:pointer-events-none disabled:opacity-40"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div
            data-drag-state={dragging ? "active" : "idle"}
            onDragOver={(event) => {
              if (!disabled) {
                event.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={(event) => {
              const related = event.relatedTarget;
              if (related instanceof Node && event.currentTarget.contains(related)) {
                return;
              }
              setDragging(false);
            }}
            onDrop={handleDrop}
            className={classNames(
              "studio-dropzone relative flex aspect-[4/3] min-h-[112px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed px-3 py-3 text-center focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-acid",
              dragging
                ? "scale-[1.01] border-acid bg-acid/[0.08] shadow-[0_0_0_3px_rgba(215,255,69,0.08)]"
                : "border-paper/20 bg-paper/[0.02] hover:border-paper/40",
              disabled && "opacity-50",
            )}
          >
            <input
              id={fieldId}
              type="file"
              accept="image/jpeg,image/png,.jpg,.jpeg,.png"
              disabled={disabled}
              onChange={handleInputChange}
              aria-label={`Upload ${label}`}
              aria-describedby={`${fieldId}-help`}
              className="absolute inset-0 h-full w-full cursor-pointer rounded-md opacity-0 focus-visible:outline-none disabled:cursor-not-allowed"
            />
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              className={classNames(
                "h-5 w-5",
                dragging ? "text-acid" : "text-paper/45",
              )}
            >
              <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" strokeLinecap="round" />
            </svg>
            <p className="text-xs text-paper/75">
              {dragging ? "Drop to pre-flight" : "Drop image or browse"}
            </p>
            <p id={`${fieldId}-help`} className="font-mono text-[9px] leading-4 tracking-[0.06em] text-paper/40">
              JPEG/PNG · EXIF stripped · ≤ 4 MB
            </p>
          </div>
        )}

        {value !== null && value.quality !== null ? (
          <QualitySignals quality={value.quality} />
        ) : null}

        {error !== null ? (
          <p
            role="alert"
            className="mt-3 rounded-md border border-coral/35 bg-coral/[0.07] px-3 py-2 text-xs leading-5 text-coral"
          >
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
