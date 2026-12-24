"use client";

import { useEffect, useRef, useState } from "react";
import { BackendStatus } from "@/components/backend-status";
import { ResultPanel } from "@/components/result-panel";
import { RunHistory } from "@/components/run-history";
import {
  SAMPLE_PAIRS,
  SampleGallery,
  type SampleReadyPayload,
} from "@/components/sample-gallery";
import { StatsStrip } from "@/components/stats-strip";
import { TitleBuilder } from "@/components/title-builder";
import { UploadCard } from "@/components/upload-card";
import { Badge, Panel, PanelHeading, type BadgeTone } from "@/components/ui";
import { API_CONFIGURED } from "@/lib/api";
import { classNames, isAbortError, safeHttpUrl } from "@/lib/format";
import {
  appendRunHistory,
  clearRunHistory,
  loadRunHistory,
  saveRunHistory,
  type RunHistoryEntry,
} from "@/lib/history";
import type { PreflightResult } from "@/lib/preflight";
import type { RunFailure, RunState, RunStatus } from "@/lib/run";
import {
  assembleTitle,
  TITLE_PRESETS,
  validateGarmentTitle,
} from "@/lib/title";
import { streamTryOn, TryOnClientError } from "@/lib/tryon-client";
import { useObjectUrl } from "@/lib/use-object-url";

const RUN_STATUS: Record<
  Exclude<RunStatus, "idle">,
  { label: string; tone: BadgeTone }
> = {
  streaming: { label: "Streaming", tone: "acid" },
  complete: { label: "Complete", tone: "acid" },
  failed: { label: "Failed", tone: "coral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

function RunStatusPill({ status }: { status: RunStatus }) {
  if (status === "idle") {
    return null;
  }
  const item = RUN_STATUS[status];
  return <Badge tone={item.tone}>{item.label}</Badge>;
}

function failureFromError(error: unknown): RunFailure {
  if (error instanceof TryOnClientError) {
    const source: RunFailure["source"] =
      error.code === "NETWORK_ERROR" || error.code === "API_NOT_CONFIGURED"
        ? "network"
        : error.status !== null
          ? "api"
          : "protocol";
    return {
      source,
      code: error.code,
      message: error.message,
      status: error.status,
    };
  }
  return {
    source: "network",
    code: "CLIENT_ERROR",
    message:
      error instanceof Error && error.message
        ? error.message
        : "Something went wrong while starting the try-on. Please retry.",
  };
}

export default function Home() {
  const [person, setPerson] = useState<PreflightResult | null>(null);
  const [garment, setGarment] = useState<PreflightResult | null>(null);
  const [title, setTitle] = useState("");
  const [consent, setConsent] = useState(false);
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [statsRefreshToken, setStatsRefreshToken] = useState(0);
  const [history, setHistory] = useState<RunHistoryEntry[]>([]);
  const [resultCompletedAt, setResultCompletedAt] = useState<number | null>(
    null,
  );
  const [titlePresetSeed, setTitlePresetSeed] = useState<{
    id: string;
    token: number;
  } | null>(null);
  const [deepLinkSampleId, setDeepLinkSampleId] = useState<string | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const statsSettleTimerRef = useRef<number | null>(null);
  const historyRef = useRef<RunHistoryEntry[]>([]);
  const deepLinkResolvedRef = useRef(false);
  const canGenerateRef = useRef(false);
  const runTryOnRef = useRef<() => Promise<void>>(async () => {});
  const personPreviewUrl = useObjectUrl(person?.blob ?? null);

  useEffect(() => {
    // Run history lives in localStorage; load it after mount so SSR and the
    // first client render agree.
    const loaded = loadRunHistory();
    historyRef.current = loaded;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is an external store that can only be read on the client after mount
    setHistory(loaded);
  }, []);

  useEffect(() => {
    if (deepLinkResolvedRef.current) {
      return;
    }
    deepLinkResolvedRef.current = true;
    // Read query params only after mount so SSR and client markup agree. Each
    // value is strictly whitelisted against static IDs; unknown values are
    // silently ignored and never rendered, stored, or passed to fetch.
    const params = new URLSearchParams(window.location.search);
    const rawSample = params.get("sample");
    const matchedSample =
      rawSample === null
        ? undefined
        : SAMPLE_PAIRS.find((pair) => pair.id === rawSample);
    if (matchedSample !== undefined) {
      // A valid sample pair takes precedence and auto-loads through preflight.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- query string can only be read on the client after mount
      setDeepLinkSampleId(matchedSample.id);
      return;
    }
    const rawPreset = params.get("preset");
    const matchedPreset =
      rawPreset === null
        ? undefined
        : TITLE_PRESETS.find((preset) => preset.id === rawPreset);
    if (matchedPreset !== undefined) {
      setTitle(assembleTitle(matchedPreset.fields));
      setTitlePresetSeed({ id: matchedPreset.id, token: 1 });
      setActivePresetId(matchedPreset.id);
    }
  }, []);

  useEffect(
    () => () => {
      // Abort an in-flight stream if the page unmounts; the API refunds the credit.
      abortRef.current?.abort();
      if (statsSettleTimerRef.current !== null) {
        window.clearTimeout(statsSettleTimerRef.current);
      }
    },
    [],
  );

  function commitHistory(next: RunHistoryEntry[]): void {
    historyRef.current = next;
    setHistory(next);
    saveRunHistory(next);
  }

  function handleClearHistory(): void {
    clearRunHistory();
    historyRef.current = [];
    setHistory([]);
  }

  const titleCheck = validateGarmentTitle(title);
  const streaming = run.status === "streaming";
  const canGenerate =
    API_CONFIGURED &&
    person !== null &&
    garment !== null &&
    titleCheck.valid &&
    consent &&
    !streaming;

  const missing: string[] = [];
  if (!API_CONFIGURED) {
    missing.push("NEXT_PUBLIC_API_URL configured for this build");
  }
  if (person === null) {
    missing.push("person photo");
  }
  if (garment === null) {
    missing.push("garment photo");
  }
  if (!titleCheck.valid) {
    missing.push("a valid garment title");
  }
  if (!consent) {
    missing.push("18+ consent");
  }

  function handlePersonChange(next: PreflightResult | null): void {
    setPerson(next);
    // Any change to the person photo requires a fresh 18+ confirmation.
    setConsent(false);
    if (run.status !== "streaming") {
      setRun({ status: "idle" });
    }
  }

  function handleGarmentChange(next: PreflightResult | null): void {
    setGarment(next);
    if (run.status !== "streaming") {
      setRun({ status: "idle" });
    }
  }

  function handleSampleReady({
    person: nextPerson,
    garment: nextGarment,
    presetId,
    sampleId,
  }: SampleReadyPayload): void {
    const preset = TITLE_PRESETS.find((item) => item.id === presetId);
    if (!preset) {
      return;
    }
    // Reuse the normal handlers: replacing the person photo always clears the
    // 18+ consent checkbox, and sample loading never checks it automatically.
    handlePersonChange(nextPerson);
    handleGarmentChange(nextGarment);
    setTitle(assembleTitle(preset.fields));
    setTitlePresetSeed((previous) => ({
      id: preset.id,
      token: (previous?.token ?? 0) + 1,
    }));
    setActiveSampleId(sampleId);
    setActivePresetId(preset.id);
  }

  function handlePresetChange(nextPresetId: string | null): void {
    setActivePresetId(nextPresetId);
    if (nextPresetId !== null) {
      // Selecting a different preset after loading a sample switches the share
      // target from ?sample= to ?preset=; selecting the matching preset keeps
      // the richer sample link.
      setActiveSampleId((current) => {
        if (current === null) {
          return null;
        }
        const sample = SAMPLE_PAIRS.find((pair) => pair.id === current);
        return sample !== undefined && sample.presetId === nextPresetId
          ? current
          : null;
      });
    }
  }

  async function runTryOn(): Promise<void> {
    if (!canGenerate || person === null || garment === null) {
      return;
    }

    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = performance.now();
    const requestTitle = titleCheck.title;
    const preflightMs = Math.max(
      0,
      Math.round(person.clientPreflightMs + garment.clientPreflightMs),
    );

    setRun({ status: "streaming", runId, startedAt, events: [] });

    try {
      const outcome = await streamTryOn({
        person,
        garment,
        title: requestTitle,
        consent,
        clientPreflightMs: preflightMs,
        signal: controller.signal,
        onEvent: (event) => {
          setRun((previous) =>
            previous.status === "streaming" && previous.runId === runId
              ? { ...previous, events: [...previous.events, event] }
              : previous,
          );
        },
      });

      const finishedAt = performance.now();
      if (controller.signal.aborted) {
        setRun((previous) =>
          previous.status === "streaming" && previous.runId === runId
            ? {
                status: "cancelled",
                runId,
                startedAt,
                finishedAt,
                events: previous.events,
              }
            : previous,
        );
        return;
      }

      if (outcome.kind === "complete") {
        const result = outcome.event;
        const timestamp = Date.now();
        setResultCompletedAt(timestamp);
        const originalBytes = person.originalBytes + garment.originalBytes;
        const optimizedBytes = person.optimizedBytes + garment.optimizedBytes;
        const entry: RunHistoryEntry = {
          id: `run-${timestamp}-${runId}`,
          timestamp,
          garmentTitle: requestTitle,
          mode: result.is_demo ? "demo" : "live",
          cacheHit: result.cache_hit,
          creditsUsed: result.credits_used,
          resultUrl: result.is_demo ? "" : (safeHttpUrl(result.result_url) ?? ""),
          timingsMs: { ...result.timings_ms },
          preflightSavings: {
            originalBytes,
            optimizedBytes,
            savedBytes: Math.max(0, originalBytes - optimizedBytes),
          },
        };
        commitHistory(appendRunHistory(historyRef.current, entry));
        setRun((previous) =>
          previous.status === "streaming" && previous.runId === runId
            ? {
                status: "complete",
                runId,
                startedAt,
                finishedAt,
                events: previous.events,
                result,
              }
            : previous,
        );
      } else {
        const failure: RunFailure = {
          source: "sse",
          code: outcome.event.code,
          message: outcome.event.message,
          mode: outcome.event.mode,
          creditsRemaining: outcome.event.credits_remaining,
        };
        setRun((previous) =>
          previous.status === "streaming" && previous.runId === runId
            ? {
                status: "failed",
                runId,
                startedAt,
                finishedAt,
                events: previous.events,
                failure,
              }
            : previous,
        );
      }
    } catch (error) {
      const finishedAt = performance.now();
      if (controller.signal.aborted || isAbortError(error)) {
        setRun((previous) =>
          previous.status === "streaming" && previous.runId === runId
            ? {
                status: "cancelled",
                runId,
                startedAt,
                finishedAt,
                events: previous.events,
              }
            : previous,
        );
      } else {
        const failure = failureFromError(error);
        setRun((previous) =>
          previous.status === "streaming" && previous.runId === runId
            ? {
                status: "failed",
                runId,
                startedAt,
                finishedAt,
                events: previous.events,
                failure,
              }
            : previous,
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setStatsRefreshToken((value) => value + 1);
      // Stats record asynchronously relative to the client: on cancel the API
      // books the refund only after it observes the disconnect, and terminal
      // SSE events are recorded just after they are emitted. One short settle
      // re-fetch keeps the strip in sync without polling forever.
      if (statsSettleTimerRef.current !== null) {
        window.clearTimeout(statsSettleTimerRef.current);
      }
      statsSettleTimerRef.current = window.setTimeout(() => {
        statsSettleTimerRef.current = null;
        setStatsRefreshToken((value) => value + 1);
      }, 600);
    }
  }

  useEffect(() => {
    canGenerateRef.current = canGenerate;
    runTryOnRef.current = runTryOn;
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      if (
        event.key !== "Enter" ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.repeat
      ) {
        return;
      }
      // Refs mirror the latest render so the shortcut only fires when both
      // images are ready, the title is valid, 18+ consent is checked, and no
      // run is in flight (all encoded by canGenerate).
      if (!canGenerateRef.current) {
        return;
      }
      event.preventDefault();
      void runTryOnRef.current();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleCancel(): void {
    abortRef.current?.abort();
  }

  return (
    <div className="min-h-full bg-ink text-paper">
      <header className="border-b border-paper/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-start justify-between gap-4 px-5 py-4 sm:items-center sm:px-8">
          <a
            href="#top"
            className="inline-flex items-baseline gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-acid"
          >
            <span className="font-display text-2xl leading-none tracking-tight text-paper">
              FitProof
            </span>
            <span className="font-display text-2xl italic leading-none text-acid">
              Studio
            </span>
            <span className="ml-1 hidden font-mono text-[9px] uppercase tracking-[0.22em] text-paper/35 sm:inline">
              Try-on commerce
            </span>
          </a>
          <BackendStatus />
        </div>
      </header>

      <main id="top">
        <section className="mx-auto max-w-7xl px-5 pb-10 pt-10 sm:px-8 sm:pt-14">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:items-end">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-paper/45">
                HackTheFashion &apos;26{" "}
                <span className="text-paper/25">/</span> Track: Try-On Commerce
              </p>
              <h1 className="mt-5 max-w-3xl font-display text-5xl leading-[0.92] tracking-[-0.02em] text-paper sm:text-7xl">
                The fit check, <span className="italic text-acid">before</span>{" "}
                the checkout.
              </h1>
            </div>
            <div className="lg:pb-1">
              <p className="max-w-md text-sm leading-6 text-paper/60 sm:text-base sm:leading-7">
                FitProof optimizes both photos in your browser — EXIF stripped,
                resized, under 4 MB — then streams the try-on pipeline live with
                real credit, cache and latency telemetry.
              </p>
            </div>
          </div>

          <div className="mt-10">
            <StatsStrip refreshToken={statsRefreshToken} runs={history} />
          </div>
        </section>

        <div className="mx-auto grid max-w-7xl gap-6 px-5 pb-10 sm:px-8 lg:grid-cols-12 lg:items-start">
          <div className="flex flex-col gap-6 lg:col-span-5">
            <Panel>
              <PanelHeading
                index="01 / Inputs"
                title="Two photos, optimized first"
                description="Start with a local sample pair or add your own photos. Everything is processed locally before upload — files are re-encoded through a canvas, which strips EXIF/GPS metadata and enforces the API's limits."
              />
              <SampleGallery
                onSampleReady={handleSampleReady}
                disabled={streaming}
                initialSampleId={deepLinkSampleId}
                activeSampleId={activeSampleId}
                activePresetId={activePresetId}
              />
              <div className="grid gap-4 p-5 sm:p-6">
                <UploadCard
                  fieldId="person-image"
                  index="1A"
                  label="Person photo"
                  hint="A clear, front-facing photo of the adult who consented."
                  value={person}
                  onChange={handlePersonChange}
                  disabled={streaming}
                />
                <UploadCard
                  fieldId="garment-image"
                  index="1B"
                  label="Garment photo"
                  hint="A flat-lay, hanger or on-model shot of the piece to try on."
                  value={garment}
                  onChange={handleGarmentChange}
                  disabled={streaming}
                />
              </div>
            </Panel>

            <Panel>
              <PanelHeading
                index="02 / Title"
                title="Name the garment"
                description="Start from a preset or build with guided fields. The live quality score is advisory only; 3–120 plain-text characters still governs submission."
              />
              <TitleBuilder
                key={
                  titlePresetSeed === null
                    ? "title-builder"
                    : `${titlePresetSeed.id}-${titlePresetSeed.token}`
                }
                title={title}
                onChange={setTitle}
                disabled={streaming}
                initialPresetId={titlePresetSeed?.id ?? null}
                onPresetChange={handlePresetChange}
              />
            </Panel>

            <Panel>
              <PanelHeading index="03 / Consent & run" title="Confirm, then generate" />
              <div className="space-y-4 p-5 sm:p-6">
                <label
                  className={classNames(
                    "flex cursor-pointer items-start gap-3 rounded-md border p-4 transition-colors",
                    consent
                      ? "border-acid/45 bg-acid/[0.05]"
                      : "border-paper/12 bg-ink hover:border-paper/25",
                    streaming && "cursor-not-allowed opacity-60",
                  )}
                >
                  <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      disabled={streaming}
                      className="peer h-5 w-5 appearance-none rounded-sm border border-paper/30 bg-transparent transition-colors checked:border-acid checked:bg-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed"
                    />
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      className="pointer-events-none absolute h-3 w-3 text-ink opacity-0 peer-checked:opacity-100"
                    >
                      <path
                        d="M5 12.5l4.5 4.5L19 7.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span>
                    <span className="block text-sm font-medium leading-5 text-paper">
                      I confirm the person in this photo is 18 or older and has
                      consented to this AI try-on preview.
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-paper/45">
                      Required before generation. Consent is cleared if you
                      replace or remove the person photo.
                    </span>
                  </span>
                </label>

                {!API_CONFIGURED ? (
                  <p
                    role="alert"
                    className="rounded-md border border-coral/35 bg-coral/[0.06] px-3 py-2.5 text-xs leading-5 text-coral"
                  >
                    NEXT_PUBLIC_API_URL is not set for this build. Set it in{" "}
                    <code className="font-mono">apps/web/.env.local</code> and
                    rebuild or restart the dev server.
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void runTryOn()}
                    disabled={!canGenerate}
                    className={classNames(
                      "inline-flex h-12 items-center justify-center gap-2 rounded-sm px-6 font-mono text-xs font-semibold uppercase tracking-[0.2em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-acid disabled:cursor-not-allowed",
                      streaming
                        ? "cursor-wait bg-paper/10 text-paper/80"
                        : "bg-acid text-ink hover:bg-paper disabled:bg-paper/10 disabled:text-paper/30",
                    )}
                  >
                    {streaming ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-paper/25 border-t-acid"
                        />
                        Generating…
                      </>
                    ) : (
                      <>
                        Generate try-on <span aria-hidden="true">→</span>
                      </>
                    )}
                  </button>
                  {streaming ? (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex h-12 items-center rounded-sm border border-coral/45 px-5 font-mono text-xs uppercase tracking-[0.18em] text-coral transition-colors hover:bg-coral/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-coral"
                    >
                      Cancel run
                    </button>
                  ) : null}
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/35">
                    Shortcut: Ctrl+Enter / ⌘+Enter
                  </span>
                </div>

                {!streaming && missing.length > 0 ? (
                  <p className="text-xs leading-5 text-paper/45">
                    To generate: {missing.join(" · ")}.
                  </p>
                ) : null}
                {run.status === "complete" ? (
                  <p className="text-xs leading-5 text-paper/45">
                    Last run finished. Click Generate again on unchanged inputs
                    to exercise the SHA-256 cache (0 credits on a hit).
                  </p>
                ) : null}
              </div>
            </Panel>
          </div>

          <div className="lg:sticky lg:top-6 lg:col-span-7">
            <Panel>
              <PanelHeading
                index="04 / Live run"
                title="Pipeline telemetry & preview"
                description="Stage-by-stage SSE events, latency breakdown and the result or honest demo state."
                action={<RunStatusPill status={run.status} />}
              />
              <ResultPanel
                run={run}
                personPreviewUrl={person !== null ? personPreviewUrl : null}
                canRetry={canGenerate}
                onRetry={() => void runTryOn()}
                completedAt={resultCompletedAt}
              />
            </Panel>
          </div>
        </div>

        <section className="mx-auto max-w-7xl px-5 pb-20 sm:px-8">
          <Panel>
            <PanelHeading
              index="05 / History"
              title="Run history & A/B compare"
              description="Completed runs from this browser session, stored as metadata only (never photos or image bytes). Select any two runs to compare, or export an honest JSON, Markdown or printable HTML benchmark report."
            />
            <RunHistory runs={history} onClear={handleClearHistory} />
          </Panel>
        </section>
      </main>

      <footer className="border-t border-paper/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-6 text-xs leading-5 text-paper/40 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>
            FitProof Studio — try-on commerce preview. Live previews are
            AI-generated and illustrative only.
          </p>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em]">
            M010.1 · Judge DX polish
          </p>
        </div>
      </footer>
    </div>
  );
}
