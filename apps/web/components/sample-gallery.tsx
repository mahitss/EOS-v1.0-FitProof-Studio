"use client";

import { useEffect, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import {
  describePreflightError,
  optimizeImage,
  type PreflightResult,
} from "@/lib/preflight";
import { TITLE_PRESETS } from "@/lib/title";

export type SamplePair = {
  id: string;
  label: string;
  shortLabel: string;
  detail: string;
  personSrc: string;
  garmentSrc: string;
  personFileName: string;
  garmentFileName: string;
  /** Matches a TITLE_PRESETS entry applied after the pair is optimized. */
  presetId: string;
};

export const SAMPLE_PAIRS: readonly SamplePair[] = [
  {
    id: "camel-oversized-coat",
    label: "Camel Oversized Coat",
    shortLabel: "Camel Coat",
    detail: "Camel · Wool blend · Oversized · Coat",
    personSrc: "/samples/person-1.png",
    garmentSrc: "/samples/garment-1.png",
    personFileName: "sample-person-1.png",
    garmentFileName: "sample-garment-1.png",
    presetId: "oversized-coat",
  },
  {
    id: "white-fitted-tee",
    label: "White Fitted Tee",
    shortLabel: "White Tee",
    detail: "White · Cotton · Fitted · Tee",
    personSrc: "/samples/person-2.png",
    garmentSrc: "/samples/garment-2.png",
    personFileName: "sample-person-2.png",
    garmentFileName: "sample-garment-2.png",
    presetId: "fitted-tee",
  },
  {
    id: "black-midi-dress",
    label: "Black Midi Dress",
    shortLabel: "Midi Dress",
    detail: "Black · Silk satin · Midi · Dress",
    personSrc: "/samples/person-3.png",
    garmentSrc: "/samples/garment-3.png",
    personFileName: "sample-person-3.png",
    garmentFileName: "sample-garment-3.png",
    presetId: "midi-dress",
  },
];

export type SampleReadyPayload = {
  person: PreflightResult;
  garment: PreflightResult;
  presetId: string;
  /** Whitelisted sample pair ID that produced this payload. */
  sampleId: string;
};

type SampleGalleryProps = {
  onSampleReady: (payload: SampleReadyPayload) => void;
  disabled?: boolean;
  /** Whitelisted sample ID from ?sample= that should auto-load once on mount. */
  initialSampleId?: string | null;
  /** Currently loaded sample pair ID, used for Copy link. */
  activeSampleId?: string | null;
  /** Currently active title preset ID, used for Copy link. */
  activePresetId?: string | null;
  /** Compact single-row presentation for the above-the-fold studio (M028.1). */
  compact?: boolean;
  /** Optional small Reset action shown beside compact sample pills (M031.1). */
  onReset?: () => void;
};

async function fetchSampleFile(
  src: string,
  fileName: string,
): Promise<File> {
  const response = await fetch(src, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Sample asset request failed with HTTP ${response.status}.`);
  }
  const blob = await response.blob();
  const type = blob.type.startsWith("image/") ? blob.type : "image/png";
  return new File([blob], fileName, { type });
}

export function SampleGallery({
  onSampleReady,
  disabled = false,
  initialSampleId = null,
  activeSampleId = null,
  activePresetId = null,
  compact = false,
  onReset,
}: SampleGalleryProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const autoLoadedRef = useRef<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Invalidate an in-flight sample load if the gallery unmounts.
      requestIdRef.current += 1;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (initialSampleId === null) {
      return;
    }
    // Whitelist the query value against static sample IDs. Unknown values are
    // ignored here and never reach a fetch URL or the DOM.
    const match = SAMPLE_PAIRS.find((pair) => pair.id === initialSampleId);
    if (match === undefined || autoLoadedRef.current === match.id) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!mountedRef.current || disabled || autoLoadedRef.current === match.id) {
        return;
      }
      autoLoadedRef.current = match.id;
      void handleSelect(match);
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the whitelisted initialSampleId/disabled should trigger this one-shot auto-load; handleSelect reads the current render's props
  }, [initialSampleId, disabled]);

  async function handleSelect(sample: SamplePair): Promise<void> {
    if (disabled || busyId !== null) {
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setBusyId(sample.id);
    setError(null);

    try {
      const [personFile, garmentFile] = await Promise.all([
        fetchSampleFile(sample.personSrc, sample.personFileName),
        fetchSampleFile(sample.garmentSrc, sample.garmentFileName),
      ]);
      // Same browser pre-flight optimizer as manually uploaded photos, so the
      // real byte counts, EXIF-strip status and quality signals are reported.
      const [person, garment] = await Promise.all([
        optimizeImage(personFile),
        optimizeImage(garmentFile),
      ]);
      if (requestIdRef.current !== requestId) {
        return;
      }
      onSampleReady({
        person,
        garment,
        presetId: sample.presetId,
        sampleId: sample.id,
      });
    } catch (caught) {
      if (requestIdRef.current !== requestId) {
        return;
      }
      setError(
        `Could not load this sample pair. ${describePreflightError(caught)}`,
      );
    } finally {
      if (requestIdRef.current === requestId) {
        setBusyId(null);
      }
    }
  }

  const shareSample =
    activeSampleId === null
      ? null
      : (SAMPLE_PAIRS.find((pair) => pair.id === activeSampleId) ?? null);
  const sharePreset =
    activePresetId === null
      ? null
      : (TITLE_PRESETS.find((preset) => preset.id === activePresetId) ?? null);
  const canCopyLink = shareSample !== null || sharePreset !== null;

  async function handleCopyLink(): Promise<void> {
    let url: string;
    if (shareSample !== null) {
      url = `${window.location.origin}${window.location.pathname}?sample=${encodeURIComponent(shareSample.id)}`;
    } else if (sharePreset !== null) {
      url = `${window.location.origin}${window.location.pathname}?preset=${encodeURIComponent(sharePreset.id)}`;
    } else {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      if (!mountedRef.current) {
        return;
      }
      setCopyError(null);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        if (mountedRef.current) {
          setCopied(false);
        }
      }, 2000);
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setCopied(false);
      setCopyError("Clipboard unavailable — copy the address bar instead.");
    }
  }

  const busy = busyId !== null || disabled;

  return (
    <div
      className={classNames(
        "min-w-0 border-b border-paper/10 bg-paper/[0.015]",
        compact ? "px-4 py-1.5" : "px-5 py-4 sm:px-6",
      )}
    >
      {!compact ? (
        <>
          <div className="flex flex-nowrap items-center justify-between gap-2.5 whitespace-nowrap">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/55">
              Sample pairs (for quick testing)
            </h3>
            <div className="flex shrink-0 items-center gap-2.5">
              <span className="hidden font-mono text-[9px] uppercase tracking-[0.16em] text-paper/30 sm:inline">
                Local generated fixtures
              </span>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                disabled={!canCopyLink}
                aria-label="Copy share link"
                title={
                  canCopyLink
                    ? "Copy a whitelisted ?sample= or ?preset= deep link"
                    : "Load a sample pair or pick a title preset to copy a share link"
                }
                className="inline-flex h-7 items-center rounded-sm border border-paper/20 px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-35"
              >
                {copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
          </div>
          <p className="mt-1.5 max-w-prose text-xs leading-5 text-paper/45">
            Clean, locally stored mannequin + garment demo fixtures — not live user
            photos. Loading a card runs both images through the same browser
            pre-flight optimizer and fills its title preset.{" "}
            <span className="text-paper/65">
              Tick the 18+ consent box yourself before running.
            </span>
          </p>
          {copyError !== null ? (
            <p role="alert" className="mt-2 text-xs leading-5 text-coral">
              {copyError}
            </p>
          ) : null}
        </>
      ) : null}

      <div className={compact ? "flex min-w-0 flex-wrap items-center gap-2.5" : undefined}>
        <div
          role="group"
          aria-label="Sample pairs for quick testing"
          className={classNames(
            "gap-2.5",
            compact ? "flex min-w-0 flex-wrap sm:flex-nowrap" : "mt-3 grid sm:grid-cols-3",
          )}
        >
        {SAMPLE_PAIRS.map((sample) => {
          const loading = busyId === sample.id;
          return (
            <button
              key={sample.id}
              type="button"
              onClick={() => void handleSelect(sample)}
              disabled={busy}
              aria-busy={loading}
              aria-label={`Load sample pair: ${sample.label}`}
              className={classNames(
                "group flex min-w-0 flex-row items-center gap-2.5 rounded-md border border-paper/10 bg-ink/50 p-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-55",
                !compact && "sm:flex-col sm:items-stretch",
                loading
                  ? "border-acid/55 bg-acid/[0.04]"
                  : "hover:border-acid/50 hover:bg-paper/[0.04]",
              )}
            >
              <span
                aria-hidden="true"
                className={classNames(
                  "flex shrink-0 items-center overflow-hidden rounded-sm border border-paper/10 bg-ink-2",
                  !compact && "sm:w-full",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- local static sample thumbnails do not need next/image optimization */}
                <img
                  src={sample.personSrc}
                  alt=""
                  width={44}
                  height={55}
                  className={classNames(
                    "object-cover",
                    compact ? "h-8 w-6" : "h-[55px] w-11 sm:h-16 sm:w-1/2",
                  )}
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- local static sample thumbnails do not need next/image optimization */}
                <img
                  src={sample.garmentSrc}
                  alt=""
                  width={44}
                  height={55}
                  className={classNames(
                    "border-l border-paper/10 object-cover",
                    compact ? "h-8 w-6" : "h-[55px] w-11 sm:h-16 sm:w-1/2",
                  )}
                />
              </span>
              <span
                className={classNames(
                  "min-w-0 flex-1",
                  !compact && "sm:flex-none",
                )}
              >
                <span
                  className={classNames(
                    "block text-xs font-medium leading-4 text-paper",
                    compact ? "whitespace-nowrap" : "break-words",
                  )}
                >
                  {compact ? sample.shortLabel : sample.label}
                </span>
                {!compact ? (
                  <>
                    <span className="mt-1 block break-words font-mono text-[9px] leading-4 text-paper/40">
                      {loading ? "Loading through preflight…" : sample.detail}
                    </span>
                    <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.12em] text-acid/80">
                      {loading ? "Optimizing…" : "One-click pair →"}
                    </span>
                  </>
                ) : null}
              </span>
            </button>
          );
          })}
        </div>
        {compact && onReset ? (
          <button
            type="button"
            onClick={onReset}
            data-quick-start-action="reset"
            aria-label="Reset studio"
            title="Clear photos, title, consent and result"
            className="ml-auto inline-flex h-9 shrink-0 items-center rounded-full border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-paper/55 transition-colors hover:border-coral/50 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Reset
          </button>
        ) : null}
      </div>

      {error !== null ? (
        <p
          role="alert"
          className="mt-3 rounded-md border border-coral/35 bg-coral/[0.07] px-3 py-2 text-xs leading-5 text-coral"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
