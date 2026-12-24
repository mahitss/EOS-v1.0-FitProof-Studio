"use client";

import { useEffect, useRef, useState } from "react";
import { classNames } from "@/lib/format";
import {
  describePreflightError,
  optimizeImage,
  type PreflightResult,
} from "@/lib/preflight";

export type SamplePair = {
  id: string;
  label: string;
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
};

type SampleGalleryProps = {
  onSampleReady: (payload: SampleReadyPayload) => void;
  disabled?: boolean;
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
}: SampleGalleryProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  useEffect(
    () => () => {
      // Invalidate an in-flight sample load if the gallery unmounts.
      requestIdRef.current += 1;
    },
    [],
  );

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
      onSampleReady({ person, garment, presetId: sample.presetId });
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

  const busy = busyId !== null || disabled;

  return (
    <div className="border-b border-paper/10 bg-paper/[0.015] px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/55">
          Sample pairs (for quick testing)
        </h3>
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper/30">
          Local generated fixtures
        </span>
      </div>
      <p className="mt-1.5 max-w-prose text-xs leading-5 text-paper/45">
        Clean, locally stored mannequin + garment demo fixtures — not live user
        photos. Loading a card runs both images through the same browser
        pre-flight optimizer and fills its title preset.{" "}
        <span className="text-paper/65">
          Tick the 18+ consent box yourself before running.
        </span>
      </p>

      <div
        role="group"
        aria-label="Sample pairs for quick testing"
        className="mt-3 grid gap-2 sm:grid-cols-3"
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
                "group flex min-w-0 flex-row items-center gap-2.5 rounded-md border border-paper/12 bg-ink p-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-55 sm:flex-col sm:items-stretch",
                loading
                  ? "border-acid/55 bg-acid/[0.04]"
                  : "hover:border-acid/50 hover:bg-paper/[0.04]",
              )}
            >
              <span
                aria-hidden="true"
                className="flex shrink-0 items-center overflow-hidden rounded-sm border border-paper/10 bg-ink-2 sm:w-full"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- local static sample thumbnails do not need next/image optimization */}
                <img
                  src={sample.personSrc}
                  alt=""
                  width={44}
                  height={55}
                  className="h-[55px] w-11 object-cover sm:h-16 sm:w-1/2"
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- local static sample thumbnails do not need next/image optimization */}
                <img
                  src={sample.garmentSrc}
                  alt=""
                  width={44}
                  height={55}
                  className="h-[55px] w-11 border-l border-paper/10 object-cover sm:h-16 sm:w-1/2"
                />
              </span>
              <span className="min-w-0 flex-1 sm:flex-none">
                <span className="block break-words text-xs font-medium leading-4 text-paper">
                  {sample.label}
                </span>
                <span className="mt-1 block break-words font-mono text-[9px] leading-4 text-paper/40">
                  {loading ? "Loading through preflight…" : sample.detail}
                </span>
                <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.12em] text-acid/80">
                  {loading ? "Optimizing…" : "One-click pair →"}
                </span>
              </span>
            </button>
          );
        })}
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
