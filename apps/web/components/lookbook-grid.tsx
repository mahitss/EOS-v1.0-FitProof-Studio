"use client";

import { useState } from "react";
import { Badge } from "@/components/ui";
import { EditorialEmptyState } from "@/components/editorial-empty-state";
import { classNames } from "@/lib/format";
import { formatBytes, formatDuration } from "@/lib/format";
import {
  saveContactSheetPng,
  type ContactSheetOutfit,
} from "@/lib/lookbook-card";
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
  /** Loads sample pair 1 from an empty lookbook. */
  onLoadSample?: () => void;
};

type LookbookView = "grid" | "matrix";

type SortKey = "titleScore" | "bestLatency" | "cacheHits" | "savedBytes";
type SortDirection = "asc" | "desc";
type SortState = { key: SortKey; direction: SortDirection } | null;

/** Sensible first-click direction when a column becomes the active sort. */
const DEFAULT_SORT_DIRECTION: Record<SortKey, SortDirection> = {
  titleScore: "desc",
  bestLatency: "asc",
  cacheHits: "desc",
  savedBytes: "desc",
};

const SORTABLE_COLUMNS: readonly { key: SortKey; label: string }[] = [
  { key: "titleScore", label: "Title score" },
  { key: "bestLatency", label: "Best latency" },
  { key: "cacheHits", label: "Cache hits" },
  { key: "savedBytes", label: "Pre-flight saved" },
];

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

function sortValue(group: GarmentGroup, key: SortKey): number {
  switch (key) {
    case "titleScore":
      return group.quality.score;
    case "bestLatency":
      return group.bestLatency;
    case "cacheHits":
      return group.cacheHitCount;
    case "savedBytes":
      return group.savedBytes;
  }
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
  onLoadSample,
}: LookbookGridProps) {
  const groups = groupByGarment(runs);
  const runAllDisabled =
    backendMode !== "demo" || !consent || !consentCheckboxChecked();
  const [view, setView] = useState<LookbookView>("grid");
  const [sort, setSort] = useState<SortState>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  if (groups.length === 0) {
    return (
      <div data-lookbook-grid="true">
        <EditorialEmptyState
          variant="lookbook"
          testId="lookbook"
          sentence="Every completed try-on finds its place here."
          ctaLabel="Load Sample #1"
          onCta={() => onLoadSample?.()}
        />
      </div>
    );
  }

  function handleSort(key: SortKey): void {
    setSort((previous) => {
      if (previous !== null && previous.key === key) {
        return { key, direction: previous.direction === "asc" ? "desc" : "asc" };
      }
      return { key, direction: DEFAULT_SORT_DIRECTION[key] };
    });
  }

  function ariaSortFor(key: SortKey): "ascending" | "descending" | "none" {
    if (sort === null || sort.key !== key) {
      return "none";
    }
    return sort.direction === "asc" ? "ascending" : "descending";
  }

  // Sort a copy so the original grouping order (newest garment first) stays
  // intact for the grid view and for stable tie-breaking in the matrix.
  const sortedGroups =
    sort === null
      ? groups
      : groups
          .map((group, index) => ({ group, index }))
          .sort((a, b) => {
            const diff =
              sortValue(a.group, sort.key) - sortValue(b.group, sort.key);
            if (diff !== 0) {
              return sort.direction === "asc" ? diff : -diff;
            }
            return a.index - b.index;
          })
          .map((item) => item.group);

  const outfits: ContactSheetOutfit[] = groups.map((group) => {
    const quality = scoreTitleQuality(group.latest.garmentTitle);
    const source = runSourceLabel(group.latest);
    const latest = group.latest;
    return {
      garmentTitle: latest.garmentTitle,
      qualityScore: quality.score,
      qualityLabel: quality.label,
      bestLatencyLabel: formatDuration(group.bestLatency),
      cacheHitCount: group.cacheHitCount,
      preflightSavingsLabel: formatBytes(group.savedBytes),
      source,
      resultImageUrl: latest.resultUrl.length > 0 ? latest.resultUrl : null,
      isDemo: latest.mode === "demo",
    };
  });

  async function handleSaveContactSheet(): Promise<void> {
    if (saveBusy) {
      return;
    }
    setSaveBusy(true);
    setSaveStatus(null);
    try {
      const outcome = await saveContactSheetPng({
        outfits,
        p50TotalMs: null,
        p95TotalMs: null,
        creditsSaved: 0,
        // saveContactSheetPng stamps the real export time for the filename.
        timestamp: 0,
      });
      const detail = outcome.imageStatuses.some((s) => s === "included")
        ? "with result thumbnails"
        : "typography + metrics only";
      setSaveStatus(
        `Saved ${outcome.filename} (1600×900 PNG, ${detail}).`,
      );
    } catch (error) {
      setSaveStatus(
        error instanceof Error && error.message
          ? `Contact sheet export failed: ${error.message}`
          : "Contact sheet export failed.",
      );
    } finally {
      setSaveBusy(false);
    }
  }

  return (
    <div
      className="p-5 sm:p-6"
      data-lookbook-grid="true"
      data-lookbook-view={view}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
          {groups.length} {groups.length === 1 ? "outfit" : "outfits"} in lookbook
        </p>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div
            role="group"
            aria-label="Lookbook view"
            data-lookbook-view-switch="true"
            className="inline-flex items-center rounded-sm border border-paper/15 bg-ink p-0.5"
          >
            <button
              type="button"
              onClick={() => setView("grid")}
              aria-pressed={view === "grid"}
              data-lookbook-view-toggle="grid"
              className={classNames(
                "inline-flex h-7 items-center rounded-sm px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid sm:text-[10px]",
                view === "grid"
                  ? "bg-acid text-ink"
                  : "text-paper/55 hover:text-paper",
              )}
            >
              Grid
            </button>
            <button
              type="button"
              onClick={() => setView("matrix")}
              aria-pressed={view === "matrix"}
              data-lookbook-view-toggle="matrix"
              className={classNames(
                "inline-flex h-7 items-center rounded-sm px-2.5 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid sm:text-[10px]",
                view === "matrix"
                  ? "bg-acid text-ink"
                  : "text-paper/55 hover:text-paper",
              )}
            >
              Matrix
            </button>
          </div>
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
          <button
            type="button"
            onClick={() => void handleSaveContactSheet()}
            disabled={saveBusy}
            aria-busy={saveBusy}
            aria-label="Save contact sheet (PNG)"
            title="Download a 1600×900 editorial contact sheet as PNG"
            className={classNames(
              "inline-flex h-8 items-center gap-1.5 rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-wait disabled:opacity-60",
              saveBusy && "cursor-wait",
              !saveBusy
                ? "border-acid/50 bg-acid/10 text-acid hover:bg-acid hover:text-ink"
                : "border-paper/20 text-paper/75",
            )}
          >
            {saveBusy ? "Rendering…" : "Save contact sheet (PNG)"}
          </button>
        </div>
      </div>

      {view === "grid" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map(({ key, title, quality, bestLatency, cacheHitCount, savedBytes, source, latest, group }) => {
            const sourceLabel = SOURCE_LABEL[source];
            const sourceTone = SOURCE_TONE[source];
            return (
              <div
                key={key}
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
      ) : (
        <div
          role="region"
          aria-label="Scrollable lookbook comparison matrix"
          tabIndex={0}
          data-matrix-scroll="true"
          className="max-h-[70vh] overflow-auto overscroll-contain rounded-lg border border-paper/12 bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          <table
            data-lookbook-matrix="true"
            aria-label="Lookbook comparison matrix"
            className="w-full table-fixed border-collapse text-left align-top font-mono text-[9px] sm:text-[11px]"
          >
            <caption className="sr-only">
              Grouped garments compared by title score, best latency, cache
              hits and pre-flight savings. Sortable column headers toggle
              between ascending and descending order.
            </caption>
            <colgroup>
              <col className="w-[22%]" />
              <col className="w-[14%]" />
              <col className="w-[15%]" />
              <col className="w-[11%]" />
              <col className="w-[14%]" />
              <col className="w-[12%]" />
              <col className="w-[12%]" />
            </colgroup>
            <thead>
              <tr className="text-[8px] uppercase tracking-[0.02em] text-paper/45 sm:text-[9px] sm:tracking-[0.08em]">
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-ink px-1.5 py-2 font-medium shadow-[inset_0_-1px_0_0_rgba(242,238,227,0.14)] sm:px-2.5"
                >
                  Garment
                </th>
                {SORTABLE_COLUMNS.map((column) => {
                  const active = sort?.key === column.key;
                  const direction = sort?.direction;
                  return (
                    <th
                      key={column.key}
                      scope="col"
                      aria-sort={ariaSortFor(column.key)}
                      data-matrix-column={column.key}
                      className="sticky top-0 z-10 bg-ink px-1 py-1.5 font-medium shadow-[inset_0_-1px_0_0_rgba(242,238,227,0.14)] sm:px-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleSort(column.key)}
                        data-sort-key={column.key}
                        title={`Sort by ${column.label}`}
                        className={classNames(
                          "inline-flex w-full items-center gap-0.5 rounded-sm py-0.5 text-left uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid sm:gap-1",
                          active ? "text-acid" : "text-paper/50 hover:text-paper",
                        )}
                      >
                        <span className="min-w-0 break-words">{column.label}</span>
                        <span
                          aria-hidden="true"
                          className={classNames(
                            "shrink-0",
                            active ? "opacity-100" : "opacity-50",
                          )}
                        >
                          {active ? (direction === "asc" ? "↑" : "↓") : "↕"}
                        </span>
                      </button>
                    </th>
                  );
                })}
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-ink px-1 py-2 font-medium shadow-[inset_0_-1px_0_0_rgba(242,238,227,0.14)] sm:px-2.5"
                >
                  Mode
                </th>
                <th
                  scope="col"
                  className="sticky top-0 z-10 bg-ink px-1 py-2 font-medium shadow-[inset_0_-1px_0_0_rgba(242,238,227,0.14)] sm:px-2.5"
                >
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedGroups.map(({ key, title, quality, bestLatency, cacheHitCount, savedBytes, source, latest }) => {
                const sourceLabel = SOURCE_LABEL[source];
                const sourceTone = SOURCE_TONE[source];
                return (
                  <tr
                    key={key}
                    data-matrix-row="true"
                    data-matrix-title={title}
                    data-title-score={quality.score}
                    data-best-latency={bestLatency}
                    data-cache-hits={cacheHitCount}
                    data-saved-bytes={savedBytes}
                    className="border-t border-paper/10 align-top transition-colors hover:bg-paper/[0.04] has-[button:focus-visible]:bg-acid/[0.08] has-[button:focus-visible]:shadow-[inset_2px_0_0_0_var(--color-acid)]"
                  >
                    <td
                      data-matrix-cell="garment"
                      className="px-1.5 py-2 sm:px-2.5"
                    >
                      <span className="block break-words text-[10px] font-medium leading-4 text-paper sm:text-xs">
                        {title}
                      </span>
                    </td>
                    <td
                      data-matrix-cell="titleScore"
                      title={quality.label}
                      className="px-1 py-2 text-paper/75 sm:px-2.5"
                    >
                      <span className="font-semibold text-paper">
                        {quality.score}
                      </span>
                      <span className="text-paper/40">/100</span>
                    </td>
                    <td
                      data-matrix-cell="bestLatency"
                      className="px-1 py-2 text-paper/75 sm:px-2.5"
                    >
                      {formatDuration(bestLatency)}
                    </td>
                    <td
                      data-matrix-cell="cacheHits"
                      className="px-1 py-2 text-paper/75 sm:px-2.5"
                    >
                      {cacheHitCount}
                    </td>
                    <td
                      data-matrix-cell="savedBytes"
                      className="px-1 py-2 text-paper/75 sm:px-2.5"
                    >
                      {formatBytes(savedBytes)}
                    </td>
                    <td data-matrix-cell="mode" className="px-1 py-2 sm:px-2.5">
                      <span
                        className={classNames(
                          "inline-block max-w-full break-words rounded-sm border px-1 py-0.5 text-[8px] uppercase leading-3 tracking-[0.04em] sm:text-[9px]",
                          sourceTone === "acid"
                            ? "border-acid/45 bg-acid/10 text-acid"
                            : "border-amber-400/40 bg-amber-400/10 text-amber-300",
                        )}
                      >
                        {sourceLabel}
                      </span>
                    </td>
                    <td
                      data-matrix-cell="action"
                      className="px-1 py-2 sm:px-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenShowcase(latest)}
                        aria-label={`Open ${title} in showcase`}
                        className="inline-flex max-w-full items-center justify-center rounded-sm border border-paper/20 px-1.5 py-1 text-center text-[8px] uppercase leading-3 tracking-[0.06em] text-paper/70 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid sm:px-2 sm:text-[9px]"
                      >
                        <span className="hidden sm:inline">Open in Showcase</span>
                        <span className="sm:hidden">Open</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {saveStatus !== null ? (
        <p
          role="status"
          className="mt-3 break-words text-xs leading-5 text-paper/50"
        >
          {saveStatus}
        </p>
      ) : null}
    </div>
  );
}
