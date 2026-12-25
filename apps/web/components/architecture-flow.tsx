"use client";

import { useCallback, useState } from "react";
import { classNames } from "@/lib/format";

type FlowNode = {
  id: string;
  label: string;
  detail: string;
  source: string;
};

const FLOW_NODES: readonly FlowNode[] = [
  {
    id: "preflight",
    label: "Browser Pre-flight",
    detail:
      "Client-side optimizer in lib/preflight.ts: validates JPEG/PNG magic bytes, keeps already-small metadata-free originals byte-for-byte, and otherwise re-encodes through a canvas to strip EXIF/GPS metadata, caps the longest edge at 1536 px, and steps quality/dimensions down until each image is under 4 MB. Quality signals (sharp/blurry, well-lit/too-dark/blown-out, framing) are advisory only — they never block upload.",
    source: "lib/preflight.ts",
  },
  {
    id: "gateway",
    label: "Go API Gateway",
    detail:
      "Go HTTP service in apps/api: 18+ consent gate, SHA-256 cache lookup (0 credits on a hit), per-IP rate limits, and SSE streaming of pipeline stages. CLOTHSY_API_KEY is server-side only and is never sent to the browser.",
    source: "apps/api",
  },
  {
    id: "engine",
    label: "Try-On Engine",
    detail:
      "Generation engine: demo mode runs a simulated pipeline locally (no Clothsy call, no AI image); live mode calls the Clothsy upstream using the server-side API key. Identical requests are singleflight-coalesced so they share one credit reservation.",
    source: "apps/api",
  },
  {
    id: "audit",
    label: "Audit & Export",
    detail:
      "Post-run audit: lookbook-card.ts renders a 1200×630 editorial PNG in the browser via canvas (with CORS-safe fallback); telemetry-export.ts writes honest JSON, Markdown and HTML benchmark reports from session metadata only — no photos or image bytes are stored.",
    source: "lib/lookbook-card.ts · lib/telemetry-export.ts",
  },
];

export function ArchitectureFlow() {
  const [activeId, setActiveId] = useState<string | null>(null);

  const activeIndex =
    activeId === null ? -1 : FLOW_NODES.findIndex((node) => node.id === activeId);
  const active =
    activeIndex === -1 ? null : (FLOW_NODES[activeIndex] as FlowNode);

  const activate = useCallback((id: string): void => {
    setActiveId(id);
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent): void => {
      if (activeId === null) {
        return;
      }
      let next: string | null = null;
      if (event.key === "ArrowRight") {
        next = FLOW_NODES[(activeIndex + 1) % FLOW_NODES.length].id;
      } else if (event.key === "ArrowLeft") {
        next = FLOW_NODES[(activeIndex - 1 + FLOW_NODES.length) % FLOW_NODES.length].id;
      }
      if (next !== null) {
        event.preventDefault();
        activate(next);
      }
    },
    [activeId, activeIndex, activate],
  );

  return (
    <section
      data-architecture-flow="true"
      className="rounded-lg border border-paper/12 bg-ink p-4 sm:p-6"
    >
      <h2 className="font-mono text-[10px] uppercase tracking-[0.22em] text-paper/40 mb-3">
        Architecture flow &mdash; click a stage or use the arrow keys
      </h2>

      <div
        role="group"
        aria-label="Pipeline stages"
        className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 mb-6 sm:mb-8"
        onKeyDown={handleKeyDown}
      >
        {FLOW_NODES.map((stage) => {
          const pressed = activeId === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              role="button"
              aria-controls={`arch-detail-${stage.id}`}
              aria-pressed={pressed}
              data-arch-node={stage.id}
              onClick={() => activate(stage.id)}
              className={classNames(
                "inline-flex flex-col items-center gap-1.5 rounded-sm border px-3 py-2 sm:px-4 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid",
                pressed
                  ? "border-acid bg-acid text-ink"
                  : "border-paper/15 text-paper/60 hover:border-paper/40 hover:text-paper",
              )}
            >
              <span
                aria-hidden="true"
                className={classNames(
                  "inline-flex shrink-0 items-center justify-center rounded-full border px-2 font-mono text-[9px] leading-none",
                  pressed ? "border-acid bg-acid text-ink" : "border-paper/20 text-paper/40",
                )}
              >
                {stage.label.charAt(0).toUpperCase()}
              </span>
              <span className="leading-5">{stage.label}</span>
            </button>
          );
        })}
      </div>

      {activeId !== null && (
        <div
          className="relative -mx-4 my-4 sm:-mx-6 sm:my-6 hidden sm:block"
        >
          <div
            aria-hidden="true"
            className="absolute top-0 left-1/4 right-1/4 h-0.5 bg-paper/10"
          />
        </div>
      )}

      {active !== null ? (
        <div
          id={`arch-detail-${active.id}`}
          role="region"
          aria-label={`Architecture detail: ${active.label}`}
          data-arch-detail={active.id}
          className={classNames(
            "rounded-md border border-paper/10 bg-ink/40 p-3 sm:p-4",
            "arch-detail-enter",
          )}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 mb-1.5">
            <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-paper/45">
              {active.source}
            </span>
            <span className="font-mono text-[9px] text-paper/30">
              Stage {activeIndex + 1} of {FLOW_NODES.length}
            </span>
          </div>
          <h3 className="font-display text-sm leading-snug text-paper mb-2">
            {active.label}
          </h3>
          <p className="text-sm leading-6 text-paper/70">{active.detail}</p>
        </div>
      ) : (
        <p className="mt-4 text-sm leading-6 text-paper/50 text-center">
          Select a pipeline stage above to see what it does.
        </p>
      )}
    </section>
  );
}
