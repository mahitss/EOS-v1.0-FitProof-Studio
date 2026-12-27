"use client";

import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { classNames } from "@/lib/format";
import { FadeImage } from "@/components/fade-image";

type BeforeAfterSliderProps = {
  beforeSrc: string | null;
  /** Empty string / null renders an honest demo placeholder (never a fake AI image). */
  afterSrc: string | null;
  beforeAlt: string;
  afterAlt: string;
  beforeLabel?: string;
  afterLabel?: string;
};

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

export function BeforeAfterSlider({
  beforeSrc,
  afterSrc,
  beforeAlt,
  afterAlt,
  beforeLabel = "Before",
  afterLabel = "After",
}: BeforeAfterSliderProps) {
  const [position, setPosition] = useState(50);
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failedAfterSrc, setFailedAfterSrc] = useState<string | null>(null);
  const hasAfterImage = afterSrc !== null && afterSrc.length > 0;
  const afterFailed = hasAfterImage && failedAfterSrc === afterSrc;

  function updateFromClientX(clientX: number): void {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      return;
    }
    setPosition(clampPercent(((clientX - rect.left) / rect.width) * 100));
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    draggingRef.current = true;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) {
      return;
    }
    updateFromClientX(event.clientX);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) {
      return;
    }
    draggingRef.current = false;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? 10 : 4;
    let delta: number | null = null;
    let absolute: number | null = null;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        delta = -step;
        break;
      case "ArrowRight":
      case "ArrowUp":
        delta = step;
        break;
      case "Home":
        absolute = 0;
        break;
      case "End":
        absolute = 100;
        break;
      default:
        return;
    }
    event.preventDefault();
    // Functional updates keep rapid key repeats accurate even if React batches
    // several keydown events before the next render.
    setPosition((current) =>
      clampPercent(absolute !== null ? absolute : Math.round(current) + (delta ?? 0)),
    );
  }

  const percent = Math.round(position);
  const afterVisible = 100 - percent;

  return (
    <div
      ref={containerRef}
      data-before-after-slider="true"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      className={classNames(
        "relative aspect-[4/5] w-full touch-none select-none",
        eventCursorClass(dragging),
      )}
    >
      <div className="absolute inset-0 overflow-hidden rounded-md border border-paper/15 bg-ink-3">
        {beforeSrc !== null ? (
          <FadeImage
            src={beforeSrc}
            alt={beforeAlt}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center font-mono text-[10px] uppercase tracking-[0.18em] text-paper/50">
            Original photo preview unavailable
          </div>
        )}

        {!afterFailed ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ clipPath: `inset(0 0 0 ${position}%)` }}
          >
            {hasAfterImage ? (
              <FadeImage
                src={afterSrc}
                alt={afterAlt}
                draggable={false}
                onError={() => setFailedAfterSrc(afterSrc)}
                className="absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <div className="absolute inset-0 bg-ink-3">
                <div className="absolute inset-y-0 right-0 flex w-1/2 flex-col items-center justify-center gap-2 p-4 text-center">
                  <span
                    aria-hidden="true"
                    className="font-display text-2xl text-paper/25"
                  >
                    ◫
                  </span>
                  <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/45">
                    Demo · no AI image
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-ink/90 p-6 text-center">
            <p className="text-sm text-paper/75">
              The result image could not be loaded in this browser.
            </p>
            <a
              href={afterSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[11px] uppercase tracking-[0.16em] text-acid underline underline-offset-4"
            >
              Open result directly ↗
            </a>
          </div>
        )}

        <span className="pointer-events-none absolute left-3 top-3 max-w-[46%] break-words rounded-sm bg-ink/75 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/85 backdrop-blur-sm">
          {beforeLabel}
        </span>
        <span className="pointer-events-none absolute right-3 top-3 max-w-[46%] break-words rounded-sm bg-ink/75 px-2 py-1 text-right font-mono text-[10px] uppercase tracking-[0.16em] text-acid backdrop-blur-sm">
          ✦ {afterLabel}
        </span>
      </div>

      {/* Divider and handle live outside the overflow-hidden image frame so the
          handle and its focus ring are never clipped at 0% or 100%. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-paper/90 shadow-[0_0_0_1px_rgba(12,12,11,0.45)]"
        style={{ left: `${position}%` }}
      />

      <div
        role="slider"
        tabIndex={afterFailed ? -1 : 0}
        aria-label="Before and after comparison divider"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% revealed before photo, ${afterVisible}% ${hasAfterImage ? "AI preview" : "demo placeholder"}`}
        onKeyDown={handleKeyDown}
        style={{ left: `${position}%` }}
        className={classNames(
          "absolute top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border-2 border-ink bg-acid text-ink shadow-[0_2px_18px_rgba(0,0,0,0.45)] transition-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paper",
          dragging && "scale-110",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-4 w-4"
        >
          <path d="M9 7l-5 5 5 5M15 7l4 5-4 5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

function eventCursorClass(dragging: boolean): string {
  return dragging ? "cursor-ew-resize" : "cursor-col-resize";
}
