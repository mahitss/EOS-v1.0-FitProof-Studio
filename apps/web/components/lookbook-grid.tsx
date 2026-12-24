"use client";

import { Badge } from "@/components/ui";
import { classNames } from "@/lib/format";
import { formatBytes, formatDuration } from "@/lib/format";
import { runSourceLabel, type RunHistoryEntry } from "@/lib/history";
import { scoreTitleQuality } from "@/lib/title";
import type { ApiMode } from "@/lib/types";

type LookbookGridProps = {
  /** Completed runs from session history. */
  runs: RunHistoryEntry[];
  backendMode: ApiMode | null;
  /** React-state mirror of the 18+ consent checkbox. */
  consent: boolean;
  /** Defense-in-depth DOM read of the 18+ consent checkbox. */
  consentCheckboxChecked: () => boolean;
  /** Runs every sample pair sequentially in demo mode. */
  onRunAllSamples: () => Promise<void>;
  /** Opens the Showcase Mode presentation for a historical run. */
  onOpenShowcase: (entry: RunHistoryEntry) => void;
};

function normalizeGarmentKey(title: string): string {
  return title.toLowerCase().replace(/\s+/g, " ").trim();
}

type GarmentGroup = {
  key: string;
  title: string;
  group: RunHistoryEntry[];
  latest: RunHistoryEntry;
  quality: ReturnType<typeof scoreTitleQuality>;
  bestLatency: number;
  cacheHitCount: number;
  savedBytes: number;
  source: ReturnType<typeof runSourceLabel>;
};

function groupByGarment(runs: RunHistoryEntry[]): GarmentGroup[] {
  const groups = new Map<string, RunHistoryEntry[]>();
  for (const run of runs) {
    const key = normalizeGarmentKey(run.garmentTitle);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)!.push(run);
  }
  return Array.from(groups.entries()).map(([key, group]) => {
    const sorted = [...group].sort((a, b) => b.timestamp - a.timestamp);
    const latest = sorted[0];
    const quality = scoreTitleQuality(latest.garmentTitle);
    const bestLatency = Math.min(...group.map((run) => run.timingsMs.total));
    const cacheHitCount = group.filter((run) => run.cacheHit).length;
    const savedBytes = group.reduce(
      (sum, run) => sum + run.preflightSavings.savedBytes,
      0,
    );
    const source = runSourceLabel(latest);
    return { key, title: latest.garmentTitle, group, latest, quality, bestLatency, cacheHitCount, savedBytes, source };
  });
}

const QUALITY_TONE: Record<string, "acid" | "amber" | "coral"> = {
  Strong: "acid",
  Good: "amber",
  "Vague — add detail": "coral",
};

const SOURCE_LABEL: Record<string, string> = {
  demo: "DEMO MODE",
  live: "LIVE",
  cache_hit: "CACHE HIT",
};

const SOURCE_TONE: Record<string, "acid" | "amber"> = {
  demo: "amber",
  live: "acid",
  cache_hit: "acid",
};

export function LookbookGrid({
  runs,
  backendMode,
  consent,
  consentCheckboxChecked,
  onRunAllSamples,
  onOpenShowcase,
}: LookbookGridProps) {
  const groups = groupByGarment(runs);
  const runAllDisabled =
    backendMode !== "demo" || !consent || !consentCheckboxChecked();

  if (groups.length === 0) {
    return (
      <div
        data-lookbook-grid="true"
        className="rounded-lg border border-dashed border-paper/15 bg-paper/[0.02] px-4 py-6 text-center text-sm leading-6 text-paper/50"
      >
        No completed runs yet. Finish a try-on to build your lookbook grid.
      </div>
    );
  }

  return (
    <div className="p-5 sm:p-6" data-lookbook-grid="true">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
          {groups.length} {groups.length === 1 ? "outfit" : "outfits"} in lookbook
        </p>
        <button
          type="button"
          onClick={() => void onRunAllSamples()}
          disabled={runAllDisabled}
          aria-label="Run all 3 samples"
          title={
            backendMode !== "demo"
              ? "Demo-only — the API is not in demo mode."
              : !consent || !consentCheckboxChecked()
                ? "Tick 18+ consent first."
                : "Run all 3 sample pairs sequentially in demo mode."
          }
          className={classNames(
            "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-40",
            runAllDisabled
              ? "border-paper/20 text-paper/75"
              : "border-acid/50 bg-acid/10 text-acid hover:bg-acid hover:text-ink",
          )}
        >
          Run all 3 samples
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map(({ title, quality, bestLatency, cacheHitCount, savedBytes, source, latest, group }) => {
          const sourceLabel = SOURCE_LABEL[source];
          const sourceTone = SOURCE_TONE[source];
          return (
            <div
              key={title}
              data-lookbook-outfit
              data-lookbook-title={title}
              className="rounded-lg border border-paper/12 bg-ink p-3 sm:p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <p
                    className="font-mono text-[9px] uppercase tracking-[0.18em] text-paper/40 truncate max-w-[220px]"
                    title={title}
                  >
                    {title}
                  </p>
                  <Badge tone={sourceTone}>{sourceLabel}</Badge>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenShowcase(latest)}
                  aria-label={`Open ${title} in showcase`}
                  className="inline-flex h-6 items-center rounded-sm border border-paper/20 px-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
                >
                  Open in Showcase
                </button>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40">
                  Quality
                </span>
                <div className="flex items-baseline gap-1">
                  <Badge tone={QUALITY_TONE[quality.label]}>
                    {quality.label}
                  </Badge>
                  <span className="font-mono text-[10px] text-paper/65">
                    {quality.score}/100
                  </span>
                </div>
              </div>
              <dl className="grid gap-px overflow-hidden rounded-md border border-paper/10 bg-paper/10 text-xs font-mono">
                <div className="flex justify-between px-2 py-1.5">
                  <dt className="text-paper/45">Best latency</dt>
                  <dd className="text-paper/75">{formatDuration(bestLatency)}</dd>
                </div>
                <div className="flex justify-between px-2 py-1.5">
                  <dt className="text-paper/45">Cache hits</dt>
                  <dd className="text-paper/75">{cacheHitCount}</dd>
                </div>
                <div className="flex justify-between px-2 py-1.5">
                  <dt className="text-paper/45">Pre-flight saved</dt>
                  <dd className="text-paper/75">{formatBytes(savedBytes)}</dd>
                </div>
                <div className="flex justify-between px-2 py-1.5">
                  <dt className="text-paper/45">Runs</dt>
                  <dd className="text-paper/75">{group.length}</dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
