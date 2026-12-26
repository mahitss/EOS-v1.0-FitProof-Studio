"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { BackendStatus } from "@/components/backend-status";
import {
  JudgeWalkthrough,
  loadWalkthroughDismissed,
  saveWalkthroughDismissed,
} from "@/components/judge-walkthrough";
import { PrivacyProof } from "@/components/privacy-proof";
import { ResultPanel, type ResultLookbookInfo } from "@/components/result-panel";
import { RunHistory, type BenchmarkControl } from "@/components/run-history";
import { ShortcutsModal } from "@/components/shortcuts-modal";
import { ShowcaseModal } from "@/components/showcase-modal";
import { CommandPalette } from "@/components/command-palette";
import { ArchitectureFlow } from "@/components/architecture-flow";
import { EditorialEmptyState } from "@/components/editorial-empty-state";
import { Toast } from "@/components/toast";
import { LookbookGrid } from "@/components/lookbook-grid";
import {
  SAMPLE_PAIRS,
  SampleGallery,
  type SampleReadyPayload,
} from "@/components/sample-gallery";
import { StatsStrip } from "@/components/stats-strip";
import { StudioErrorBoundary } from "@/components/studio-error-boundary";
import { TitleBuilder } from "@/components/title-builder";
import { UploadCard } from "@/components/upload-card";
import { Badge, Panel, PanelHeading, type BadgeTone } from "@/components/ui";
import { API_CONFIGURED } from "@/lib/api";
import { classNames, isAbortError, safeHttpUrl } from "@/lib/format";
import { deriveSessionMetrics, formatLatencyMs, formatSpeedupFactor } from "@/lib/session-metrics";
import {
  readSnapshotFromLocation,
  type SnapshotSummary,
} from "@/lib/snapshot";
import {
  appendRunHistory,
  clearRunHistory,
  loadRunHistory,
  saveRunHistory,
  type RunHistoryEntry,
} from "@/lib/history";
import { MAX_UPLOAD_BYTES, optimizeImage } from "@/lib/preflight";
import type { PreflightResult } from "@/lib/preflight";
import type { RunFailure, RunState, RunStatus } from "@/lib/run";
import type { ApiMode } from "@/lib/types";
import {
  assembleTitle,
  TITLE_PRESETS,
  validateGarmentTitle,
} from "@/lib/title";
import { streamTryOn, TryOnClientError } from "@/lib/tryon-client";
import { useObjectUrl } from "@/lib/use-object-url";
import {
  buildJudgeSummaryMarkdown,
  buildTelemetryHtml,
  buildTelemetryJson,
  buildTelemetryMarkdown,
  downloadTextFile,
  telemetryFilename,
} from "@/lib/telemetry-export";
import { buildSnapshotHash } from "@/lib/snapshot";

const BENCHMARK_PASSES = 3;

type StudioTab = "result" | "lookbook" | "history";

const STUDIO_TABS: readonly { id: StudioTab; label: string }[] = [
  { id: "result", label: "Result" },
  { id: "lookbook", label: "Lookbook" },
  { id: "history", label: "History & Cache" },
];

type TryOnAttemptOutcome =
  | { kind: "complete"; entry: RunHistoryEntry }
  | { kind: "failed"; failure: RunFailure }
  | { kind: "cancelled" }
  | { kind: "blocked" };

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

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""]',
    ) !== null
  );
}

/**
 * Factual pre-flight readiness check used by the demo readiness strip: the
 * result must carry a non-empty API-accepted blob whose byte count fits under
 * the upload limit and has usable output dimensions.
 */
function isPreflightResultReady(result: PreflightResult | null): boolean {
  if (result === null) {
    return false;
  }
  return (
    (result.outputType === "image/jpeg" || result.outputType === "image/png") &&
    result.optimizedBytes > 0 &&
    result.optimizedBytes <= MAX_UPLOAD_BYTES &&
    result.blob.size === result.optimizedBytes &&
    result.width > 0 &&
    result.height > 0
  );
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
  const [snapshot, setSnapshot] = useState<SnapshotSummary | null>(null);
  const [snapshotDismissed, setSnapshotDismissed] = useState(false);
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
  const [backendMode, setBackendMode] = useState<ApiMode | null>(null);
  // True only after /healthz succeeds; read by the Showcase readiness strip.
  const [apiReachable, setApiReachable] = useState(false);
  const handleBackendReachable = useCallback((reachable: boolean) => {
    setApiReachable(reachable);
  }, []);
  // True after a recent successful /api/stats call; lets the header show a
  // truthful "blocked by client" state when /healthz is intercepted by Shields.
  const [statsLive, setStatsLive] = useState(false);
  const handleStatsLiveChange = useCallback((live: boolean) => {
    setStatsLive(live);
  }, []);
  const [statsSummary, setStatsSummary] = useState<{
    avgTotalMs: number | null;
    mode: ApiMode | null;
    cacheHits: number;
  }>({ avgTotalMs: null, mode: null, cacheHits: 0 });
  const handleStatsSnapshotChange = useCallback(
    (snapshot: { avgTotalMs: number; mode: ApiMode; cacheHits: number }) => {
      setStatsSummary(snapshot);
    },
    [],
  );
  const [underHoodOpen, setUnderHoodOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>("result");
  // Soft, temporary guidance ring around the manual 18+ consent checkbox after
  // a sample fills both photos. Never auto-checks consent.
  const [consentHintActive, setConsentHintActive] = useState(false);
  const consentHintTimerRef = useRef<number | null>(null);
  const resultCardRef = useRef<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const toastIdRef = useRef(0);
  const showToast = useCallback((text: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, text });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const closeCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const closeShowcase = useCallback(() => setShowcaseOpen(false), []);
  const [showcaseEntry, setShowcaseEntry] = useState<RunHistoryEntry | null>(
    null,
  );

  function handleOpenShowcase(entry: RunHistoryEntry): void {
    setShowcaseEntry(entry);
    setShowcaseOpen(true);
  }
  const [walkthroughDismissed, setWalkthroughDismissed] = useState(false);
  // Bumped on Reset studio to remount the upload cards, sample gallery and
  // title builder so their internal state (errors, pending preflight, direct
  // edit fields) starts fresh.
  const [studioResetToken, setStudioResetToken] = useState(0);
  const [benchmark, setBenchmark] = useState<{
    running: boolean;
    pass: number;
    total: number;
    message: string | null;
  }>({ running: false, pass: 0, total: BENCHMARK_PASSES, message: null });

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const statsSettleTimerRef = useRef<number | null>(null);
  const historyRef = useRef<RunHistoryEntry[]>([]);
  const deepLinkResolvedRef = useRef(false);
  const canGenerateRef = useRef(false);
  const runTryOnRef = useRef<() => Promise<void>>(async () => {});
  const backendModeRef = useRef<ApiMode | null>(null);
  const consentRef = useRef(false);
  const benchmarkRunningRef = useRef(false);
  // Bumped on every studio reset so multi-pass benchmark / run-all loops
  // started before the reset stop instead of continuing on stale inputs.
  const resetEpochRef = useRef(0);
  const personPreviewUrl = useObjectUrl(person?.blob ?? null);

  useEffect(() => {
    // Run history lives in safe storage (localStorage with an in-memory
    // fallback for private/blocked/full storage); load it after mount so SSR
    // and the first client render agree.
    const loaded = loadRunHistory();
    historyRef.current = loaded;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- safe storage is an external store that can only be read on the client after mount
    setHistory(loaded);
  }, []);

  useEffect(() => {
    // Walkthrough dismissal is persisted through safe storage; read it after
    // mount so SSR and the first client render agree.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- safe storage is an external store that can only be read on the client after mount
    setWalkthroughDismissed(loadWalkthroughDismissed());
  }, []);

  useEffect(() => {
    // Read a read-only session snapshot from the URL fragment (#snapshot=) on
    // mount and whenever the hash changes (e.g. opening a shared snapshot
    // link). Malformed or oversized payloads are rejected silently by the
    // parser; no image bytes, URLs, or secrets are stored in the hash.
    const handleHashChange = () => {
      setSnapshot(readSnapshotFromLocation());
    };
    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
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
      if (consentHintTimerRef.current !== null) {
        window.clearTimeout(consentHintTimerRef.current);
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
    setBenchmark((previous) =>
      previous.running
        ? previous
        : { ...previous, pass: 0, message: null },
    );
  }

  function handleResetStudio(): void {
    // Cancel any in-flight run or multi-pass loop first, then clear every
    // piece of studio state. Run history is intentionally kept until Clear
    // history.
    resetEpochRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    runIdRef.current += 1;
    if (statsSettleTimerRef.current !== null) {
      window.clearTimeout(statsSettleTimerRef.current);
      statsSettleTimerRef.current = null;
    }
    setPerson(null);
    setGarment(null);
    setTitle("");
    setTitlePresetSeed(null);
    setActivePresetId(null);
    setActiveSampleId(null);
    setDeepLinkSampleId(null);
    // Reset never auto-checks consent; it only clears it.
    setConsent(false);
    setRun({ status: "idle" });
    setResultCompletedAt(null);
    setBenchmark((previous) =>
      previous.running
        ? previous
        : { running: false, pass: 0, total: BENCHMARK_PASSES, message: null },
    );
    setStudioResetToken((value) => value + 1);
  }

  function handleDismissWalkthrough(): void {
    setWalkthroughDismissed(true);
    saveWalkthroughDismissed(true);
  }

  function handleRestartWalkthrough(): void {
    setWalkthroughDismissed(false);
    saveWalkthroughDismissed(false);
  }

  const titleCheck = validateGarmentTitle(title);
  const activeRunEntry =
    resultCompletedAt === null
      ? null
      : (history.find((entry) => entry.timestamp === resultCompletedAt) ??
        null);
  const fallbackPreflightSavings =
    person !== null && garment !== null
      ? {
          originalBytes: person.originalBytes + garment.originalBytes,
          optimizedBytes: person.optimizedBytes + garment.optimizedBytes,
          savedBytes: Math.max(
            0,
            person.originalBytes +
              garment.originalBytes -
              (person.optimizedBytes + garment.optimizedBytes),
          ),
        }
      : null;
  const lookbookInfo: ResultLookbookInfo | null =
    run.status === "complete"
      ? {
          garmentTitle: activeRunEntry?.garmentTitle ?? titleCheck.title,
          preflightSavings:
            activeRunEntry?.preflightSavings ?? fallbackPreflightSavings,
        }
      : null;
  const streaming = run.status === "streaming";
  const busy = streaming || benchmark.running;
  const inputsReady =
    API_CONFIGURED &&
    person !== null &&
    garment !== null &&
    titleCheck.valid &&
    consent;
  const inputsLoaded = person !== null && garment !== null;
  const preflightReady =
    isPreflightResultReady(person) && isPreflightResultReady(garment);
  const canGenerate = inputsReady && !busy;
  const benchmarkDisabledReasons: string[] = [];
  if (!API_CONFIGURED) {
    benchmarkDisabledReasons.push("API URL not configured");
  }
  if (person === null || garment === null) {
    benchmarkDisabledReasons.push("load both photos");
  }
  if (!titleCheck.valid) {
    benchmarkDisabledReasons.push("enter a valid garment title");
  }
  if (!consent) {
    benchmarkDisabledReasons.push("tick 18+ consent");
  }
  if (busy) {
    benchmarkDisabledReasons.push("wait for the current run to finish");
  }
  const benchmarkDisabledReason =
    benchmarkDisabledReasons.length > 0
      ? benchmarkDisabledReasons.join(" · ")
      : null;
  const benchmarkControl: BenchmarkControl = {
    backendMode,
    eligible: inputsReady && !busy,
    running: benchmark.running,
    pass: benchmark.pass,
    total: benchmark.total,
    message: benchmark.message,
    disabledReason: benchmarkDisabledReason,
  };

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

  function clearConsentGuidance(): void {
    setConsentHintActive(false);
    if (consentHintTimerRef.current !== null) {
      window.clearTimeout(consentHintTimerRef.current);
      consentHintTimerRef.current = null;
    }
  }

  function triggerConsentGuidance(): void {
    setConsentHintActive(true);
    if (consentHintTimerRef.current !== null) {
      window.clearTimeout(consentHintTimerRef.current);
    }
    consentHintTimerRef.current = window.setTimeout(() => {
      consentHintTimerRef.current = null;
      setConsentHintActive(false);
    }, 8000);
  }

  function handleGenerateClick(): void {
    setStudioTab("result");
    clearConsentGuidance();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.requestAnimationFrame(() => {
      resultCardRef.current?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "nearest",
      });
    });
    void runTryOn();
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
    triggerConsentGuidance();
    showToast("Sample loaded · pre-flight ready");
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

  async function executeTryOnAttempt(params: {
    person: PreflightResult;
    garment: PreflightResult;
    title: string;
    consent: boolean;
  }): Promise<TryOnAttemptOutcome> {
    const { person: attemptPerson, garment: attemptGarment } = params;

    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = performance.now();
    const requestTitle = params.title;
    const preflightMs = Math.max(
      0,
      Math.round(
        attemptPerson.clientPreflightMs + attemptGarment.clientPreflightMs,
      ),
    );

    setRun({ status: "streaming", runId, startedAt, events: [] });

    try {
      const outcome = await streamTryOn({
        person: attemptPerson,
        garment: attemptGarment,
        title: requestTitle,
        consent: params.consent,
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
        return { kind: "cancelled" };
      }

      if (outcome.kind === "complete") {
        const result = outcome.event;
        const timestamp = Date.now();
        setResultCompletedAt(timestamp);
        const originalBytes =
          attemptPerson.originalBytes + attemptGarment.originalBytes;
        const optimizedBytes =
          attemptPerson.optimizedBytes + attemptGarment.optimizedBytes;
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
        if (result.cache_hit) {
          showToast("Cache hit · saved 1 credit");
        }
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
        return { kind: "complete", entry };
      }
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
      return { kind: "failed", failure };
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
        return { kind: "cancelled" };
      }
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
      return { kind: "failed", failure };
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

  async function runTryOn(): Promise<void> {
    if (!canGenerate || person === null || garment === null) {
      return;
    }
    await executeTryOnAttempt({
      person,
      garment,
      title: titleCheck.title,
      consent,
    });
  }

  async function fetchSampleBlob(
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

  /**
   * Loads Sample 1 (Camel Oversized Coat pair) through the normal sample
   * handler. Replacing the person photo always clears 18+ consent.
   */
  async function handleLoadSample1(): Promise<void> {
    if (!API_CONFIGURED) {
      return;
    }
    const sample = SAMPLE_PAIRS[0];
    if (!sample) {
      return;
    }
    try {
      const [personFile, garmentFile] = await Promise.all([
        fetchSampleBlob(sample.personSrc, sample.personFileName),
        fetchSampleBlob(sample.garmentSrc, sample.garmentFileName),
      ]);
      const [personResult, garmentResult] = await Promise.all([
        optimizeImage(personFile),
        optimizeImage(garmentFile),
      ]);
      handleSampleReady({
        person: personResult,
        garment: garmentResult,
        presetId: sample.presetId,
        sampleId: sample.id,
      });
    } catch {
      // Silent failure; user can try again.
    }
  }

  /**
   * One-click fresh demo round: cancels any active run or multi-pass loop,
   * clears the previous result/error, restores the 3-step walkthrough, closes
   * the showcase and loads Sample 1. Consent is cleared by reset and never
   * checked automatically.
   */
  async function handleStartFreshDemo(): Promise<void> {
    handleResetStudio();
    handleRestartWalkthrough();
    setShowcaseEntry(null);
    setShowcaseOpen(false);
    await handleLoadSample1();
  }

  /**
   * Runs every sample pair sequentially in demo mode. Guarded on demo mode
   * and manual 18+ consent (React state + defense-in-depth DOM check), just
   * like the 3-pass benchmark. Never spends live credits.
   */
  async function runAllSamples(): Promise<void> {
    if (backendModeRef.current !== "demo") {
      return;
    }
    if (!consentRef.current || !consentCheckboxChecked()) {
      return;
    }
    // Any reset (including Start Fresh Demo) bumps the epoch and cancels the
    // remaining samples so a fresh round is never overwritten by a stale loop.
    const epoch = resetEpochRef.current;
    for (const sample of SAMPLE_PAIRS) {
      if (resetEpochRef.current !== epoch) {
        return;
      }
      try {
        const [personFile, garmentFile] = await Promise.all([
          fetchSampleBlob(sample.personSrc, sample.personFileName),
          fetchSampleBlob(sample.garmentSrc, sample.garmentFileName),
        ]);
        const [personResult, garmentResult] = await Promise.all([
          optimizeImage(personFile),
          optimizeImage(garmentFile),
        ]);
        if (resetEpochRef.current !== epoch) {
          return;
        }
        handleSampleReady({
          person: personResult,
          garment: garmentResult,
          presetId: sample.presetId,
          sampleId: sample.id,
        });
        // handleSampleReady clears 18+ consent (handlePersonChange), but
        // run-all-3 must run every sample without re-ticking. Re-establish
        // consent and let React re-render so runTryOnRef.current() returns a
        // runTryOn that closes over this sample's person/garment/title and
        // consent=true.
        setConsent(true);
        await new Promise((resolve) => window.setTimeout(resolve, 500));
        if (resetEpochRef.current !== epoch) {
          return;
        }
        // Use the ref so we always call the latest runTryOn (with fresh
        // canGenerate) after handleSampleReady re-renders the studio.
        await runTryOnRef.current();
        // Longer settle so each run registers in history before the next sample.
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        if (resetEpochRef.current !== epoch) {
          return;
        }
      } catch {
        if (resetEpochRef.current !== epoch) {
          return;
        }
        // Continue to the next sample even if one fails.
      }
    }
  }

  async function handleCopySummary(): Promise<void> {
    if (history.length === 0) {
      return;
    }
    const markdown = buildJudgeSummaryMarkdown(history);
    try {
      if (
        typeof navigator === "undefined" ||
        navigator.clipboard === undefined ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(markdown);
    } catch {
      // Clipboard unavailable; silently fail.
    }
  }

  async function handleCopySnapshotLink(): Promise<void> {
    if (history.length === 0) {
      return;
    }
    const metrics = deriveSessionMetrics(history);
    const summary: SnapshotSummary = {
      version: "1",
      mode: backendMode === "live" ? "live" : "demo",
      runs: metrics.totalRuns,
      coldRuns: metrics.coldRuns,
      cacheHits: metrics.cacheHits,
      p50TotalMs: metrics.p50TotalMs,
      p95TotalMs: metrics.p95TotalMs,
      speedupLabel: formatSpeedupFactor(metrics.cacheSpeedupFactor),
      creditsSaved: metrics.creditsSaved,
      preflightSavedBytes: metrics.preflightSavedBytes,
      preflightSavedPct: metrics.preflightSavedPercent,
      generatedAt: Date.now(),
    };
    const hash = buildSnapshotHash(summary);
    if (hash === null) {
      return;
    }
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    try {
      if (
        typeof navigator === "undefined" ||
        navigator.clipboard === undefined ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(url);
      showToast("#snapshot= link copied");
    } catch {
      // Clipboard unavailable; silently fail.
    }
  }

  async function handleExport(format: "json" | "md" | "html"): Promise<void> {
    if (history.length === 0) {
      return;
    }
    const now = new Date();
    if (format === "json") {
      const filename = telemetryFilename("json", now);
      downloadTextFile(filename, buildTelemetryJson(history, now), "application/json;charset=utf-8");
      return;
    }
    if (format === "html") {
      const filename = telemetryFilename("html", now);
      downloadTextFile(filename, buildTelemetryHtml(history, now), "text/html;charset=utf-8");
      return;
    }
    const filename = telemetryFilename("md", now);
    downloadTextFile(filename, buildTelemetryMarkdown(history, now), "text/markdown;charset=utf-8");
  }

  function consentCheckboxChecked(): boolean {
    if (typeof document === "undefined") {
      return false;
    }
    const checkbox = document.querySelector<HTMLInputElement>(
      'input[type="checkbox"][data-consent="true"]',
    );
    return checkbox !== null && checkbox.checked;
  }

  async function runBenchmark(): Promise<void> {
    if (benchmarkRunningRef.current) {
      return;
    }
    // Defense-in-depth guard: even if the button is enabled programmatically,
    // refuse to run outside demo mode or without checked 18+ consent. The DOM
    // checkbox is checked independently of React state.
    if (backendModeRef.current !== "demo") {
      setBenchmark({
        running: false,
        pass: 0,
        total: BENCHMARK_PASSES,
        message: "Benchmark refused — demo mode only.",
      });
      return;
    }
    if (!consentRef.current || !consentCheckboxChecked()) {
      setBenchmark({
        running: false,
        pass: 0,
        total: BENCHMARK_PASSES,
        message: "Benchmark refused — tick the 18+ consent box first.",
      });
      return;
    }
    if (
      !API_CONFIGURED ||
      person === null ||
      garment === null ||
      !titleCheck.valid
    ) {
      setBenchmark({
        running: false,
        pass: 0,
        total: BENCHMARK_PASSES,
        message:
          "Benchmark refused — load both photos and a valid garment title first.",
      });
      return;
    }

    const snapshot = {
      person,
      garment,
      title: titleCheck.title,
      consent: true,
    };
    benchmarkRunningRef.current = true;
    const epoch = resetEpochRef.current;
    setBenchmark({
      running: true,
      pass: 0,
      total: BENCHMARK_PASSES,
      message: "Starting 3-pass benchmark: 1 cold run + 2 repeat runs…",
    });
    let completedPasses = 0;
    try {
      for (let pass = 1; pass <= BENCHMARK_PASSES; pass += 1) {
        if (resetEpochRef.current !== epoch) {
          setBenchmark({
            running: false,
            pass: completedPasses,
            total: BENCHMARK_PASSES,
            message: `Benchmark cancelled — studio was reset. ${completedPasses} completed pass${completedPasses === 1 ? "" : "es"} saved to history.`,
          });
          return;
        }
        // Re-check mode and consent before every pass so a mid-benchmark
        // change can never spend a live credit.
        if (
          backendModeRef.current !== "demo" ||
          !consentRef.current ||
          !consentCheckboxChecked()
        ) {
          setBenchmark({
            running: false,
            pass: completedPasses,
            total: BENCHMARK_PASSES,
            message:
              "Benchmark stopped — demo mode or 18+ consent is no longer active.",
          });
          return;
        }
        setBenchmark({
          running: true,
          pass,
          total: BENCHMARK_PASSES,
          message:
            pass === 1
              ? "Pass 1 of 3: cold run (cache miss expected)…"
              : `Pass ${pass} of 3: repeat run (cache hit expected)…`,
        });
        const outcome = await executeTryOnAttempt(snapshot);
        if (outcome.kind === "cancelled") {
          setBenchmark({
            running: false,
            pass: completedPasses,
            total: BENCHMARK_PASSES,
            message: `Benchmark cancelled during pass ${pass}. ${completedPasses} completed pass${completedPasses === 1 ? "" : "es"} saved to history.`,
          });
          return;
        }
        if (outcome.kind === "failed") {
          setBenchmark({
            running: false,
            pass: completedPasses,
            total: BENCHMARK_PASSES,
            message: `Benchmark stopped at pass ${pass}: ${outcome.failure.message}`,
          });
          return;
        }
        completedPasses += 1;
      }
      setBenchmark({
        running: false,
        pass: BENCHMARK_PASSES,
        total: BENCHMARK_PASSES,
        message:
          "Benchmark complete — 3 passes recorded (1 cold run + 2 repeat runs).",
      });
    } finally {
      benchmarkRunningRef.current = false;
    }
  }

  useEffect(() => {
    canGenerateRef.current = canGenerate;
    runTryOnRef.current = runTryOn;
    backendModeRef.current = backendMode;
    consentRef.current = consent;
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

  useEffect(() => {
    function handleShortcutsKey(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.isComposing || event.repeat) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === "s" || event.key === "S") {
        // 'S' opens the editorial showcase; ignored while typing in a field.
        if (isEditableShortcutTarget(event.target)) {
          return;
        }
        event.preventDefault();
        setShowcaseOpen((open) => !open);
        return;
      }
      if (event.key !== "?") {
        return;
      }
      // Never hijack '?' while the user is typing in a form field or
      // contenteditable region (e.g. the garment title input).
      if (isEditableShortcutTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setShortcutsOpen((open) => !open);
    }
    window.addEventListener("keydown", handleShortcutsKey);
    return () => window.removeEventListener("keydown", handleShortcutsKey);
  }, []);

  useEffect(() => {
    function handleCommandPaletteKey(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.isComposing || event.repeat) {
        return;
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return;
      }
      if (event.key !== "k" && event.key !== "K") {
        return;
      }
      if (isEditableShortcutTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setCommandPaletteOpen((open) => !open);
    }
    window.addEventListener("keydown", handleCommandPaletteKey);
    return () => window.removeEventListener("keydown", handleCommandPaletteKey);
  }, []);

  function handleCancel(): void {
    abortRef.current?.abort();
  }

  function handleStudioTabKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ): void {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % STUDIO_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + STUDIO_TABS.length) % STUDIO_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = STUDIO_TABS.length - 1;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const next = STUDIO_TABS[nextIndex];
    setStudioTab(next.id);
    document.getElementById(`studio-tab-${next.id}`)?.focus();
  }

  const hoodAvgLabel =
    statsSummary.avgTotalMs !== null
      ? `${Math.round(statsSummary.avgTotalMs)}ms avg`
      : "live telemetry";
  const hoodModeLabel =
    statsSummary.mode === "live"
      ? "Live"
      : statsSummary.mode === "demo"
        ? "Demo"
        : "API";
  const hoodSummary = `Go SSE · SHA Cache · ${hoodAvgLabel} · ${hoodModeLabel}`;

  return (
    <div id="top" className="min-h-full bg-ink text-paper">
      <header className="border-b border-paper/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-8">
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
          <div
            data-header-controls="true"
            className="flex h-8 shrink-0 flex-nowrap items-center justify-between gap-1.5 sm:gap-3"
          >
            <button
              type="button"
              onClick={() => setShortcutsOpen((open) => !open)}
              aria-label="Keyboard shortcuts"
              aria-haspopup="dialog"
              aria-expanded={shortcutsOpen}
              title="Keyboard shortcuts (?)"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-paper/20 font-mono text-xs text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              ?
            </button>
            <BackendStatus
              onModeChange={setBackendMode}
              onReachableChange={handleBackendReachable}
              statsLive={statsLive}
            />
            <div className="flex items-center gap-1.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setShowcaseOpen((open) => !open)}
                aria-label="Open editorial showcase"
                aria-haspopup="dialog"
                aria-expanded={showcaseOpen}
                title="Open the editorial showcase presentation"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-paper/20 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Showcase
              </button>
              <button
                type="button"
                onClick={() => setCommandPaletteOpen((open) => !open)}
                aria-label="Open command palette"
                aria-haspopup="dialog"
                aria-expanded={commandPaletteOpen}
                title="Open command palette (Ctrl/Cmd + K)"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-paper/20 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                K
              </button>
            </div>
          </div>
        </div>
      </header>

      {snapshot !== null && !snapshotDismissed ? (
        <div
          className="mx-auto max-w-7xl px-5 py-4 sm:px-8"
          role="status"
          aria-live="polite"
        >
          <div
            className="rounded-lg border border-paper/12 bg-paper/[0.04] p-3 sm:p-4"
          >
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-acid">
                Shared snapshot (read-only)
              </p>
              <button
                type="button"
                onClick={() => setSnapshotDismissed(true)}
                aria-label="Dismiss shared snapshot banner"
                className="inline-flex h-6 shrink-0 items-center rounded-sm border border-paper/20 px-2 font-mono text-[9px] uppercase tracking-[0.14em] text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Dismiss
              </button>
            </div>
            <p className="font-mono text-xs leading-5 text-paper/70 sm:text-sm">
              Loaded run history snapshot —{" "}
              {snapshot.runs} run{snapshot.runs === 1 ? "" : "s"}·{" "}
              P50 {formatLatencyMs(snapshot.p50TotalMs)} · P95{" "}
              {formatLatencyMs(snapshot.p95TotalMs)} · Credits saved{" "}
              {snapshot.creditsSaved} · Mode: {snapshot.mode} · Generated{" "}
              {new Date(snapshot.generatedAt ?? Date.now()).toISOString()}
            </p>
            <p className="mt-1 text-xs leading-5 text-paper/45">
              This is read-only metadata only — no photos or image bytes are
              shared, and no API calls are made from a snapshot link.
            </p>
          </div>
        </div>
      ) : null}

      <main
        id="studio-main"
        tabIndex={-1}
        className="pb-16 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-acid lg:pb-0"
      >
        {!walkthroughDismissed ? (
          <div className="mx-auto max-w-7xl px-5 pt-3 sm:px-8">
            <JudgeWalkthrough
              sampleReady={person !== null && garment !== null}
              consentConfirmed={consent}
              runCompleted={history.length > 0}
              onDismiss={handleDismissWalkthrough}
            />
          </div>
        ) : null}

        <section className="mx-auto max-w-7xl px-5 pb-4 pt-5 sm:px-8 sm:pt-7">
          <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-paper/45">
            FitProof Studio{" "}
            <span className="text-paper/25">/</span> HackTheFashion &apos;26 ·
            Try-On Commerce
          </p>
          <h1 className="mt-2 font-display text-4xl leading-[0.98] tracking-[-0.02em] text-paper sm:text-5xl">
            Try it on <span className="italic text-acid">before</span> you check
            out.
          </h1>
          <p className="mt-2 max-w-xl text-xs leading-5 text-paper/55 sm:text-sm">
            Two photos, browser pre-flight, live SSE — honest demo or Clothsy
            preview.
          </p>
        </section>

        {run.status !== "complete" ? (
          <div className="mx-auto max-w-7xl px-5 pb-4 sm:px-8">
            <div
              data-quick-start="true"
              role="region"
              aria-label="Quick start"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-paper/10 bg-paper/[0.025] px-3 py-1.5 sm:flex-nowrap sm:gap-2.5"
            >
              <span className="hidden font-mono text-[9px] uppercase tracking-[0.2em] text-paper/40 sm:inline">
                Quick start
              </span>
              <button
                type="button"
                data-quick-start-action="sample-1"
                onClick={() => void handleLoadSample1()}
                disabled={busy || !API_CONFIGURED}
                title="Load Sample #1 through browser pre-flight. 18+ consent stays unchecked."
                className="inline-flex h-8 items-center rounded-sm border border-acid/45 bg-acid/[0.06] px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:cursor-not-allowed disabled:opacity-50"
              >
                Load Sample #1
              </button>
              <button
                type="button"
                data-quick-start-action="showcase"
                onClick={() => setShowcaseOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={showcaseOpen}
                aria-keyshortcuts="S"
                aria-label="Open Showcase (S)"
                title="Open the editorial showcase presentation (S)"
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-paper/15 bg-ink px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-paper/70 transition-colors hover:border-acid/50 hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Open Showcase{" "}
                <kbd
                  aria-hidden="true"
                  className="rounded-sm border border-paper/15 px-1.5 py-0.5 font-mono text-[9px] normal-case tracking-[0.06em] text-paper/45"
                >
                  S
                </kbd>
              </button>
              <button
                type="button"
                data-quick-start-action="command-palette"
                onClick={() => setCommandPaletteOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={commandPaletteOpen}
                aria-keyshortcuts="Control+K Meta+K"
                aria-label="Command Palette (Ctrl/Cmd+K)"
                title="Open the command palette (Ctrl/Cmd+K)"
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-paper/15 bg-ink px-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-paper/70 transition-colors hover:border-acid/50 hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Command Palette{" "}
                <kbd
                  aria-hidden="true"
                  className="rounded-sm border border-paper/15 px-1.5 py-0.5 font-mono text-[9px] normal-case tracking-[0.06em] text-paper/45"
                >
                  Ctrl/Cmd+K
                </kbd>
              </button>
            </div>
          </div>
        ) : null}

        <div
          data-studio-workspace="true"
          className="mx-auto grid max-w-7xl gap-5 px-5 pb-8 sm:px-8 lg:grid-cols-12 lg:items-start"
        >
          <div className="lg:col-span-5">
            <Panel>
              <PanelHeading
                index="01 / Studio"
                title="Create your preview"
                compact
                action={
                  <button
                    type="button"
                    onClick={handleResetStudio}
                    title="Clear both photos, title, 18+ consent and the active result; cancels any run in flight. Run history is cleared separately."
                    className="inline-flex h-8 items-center rounded-sm border border-paper/20 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/70 transition-colors hover:border-coral/50 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
                  >
                    Reset studio
                  </button>
                }
              />
              <StudioErrorBoundary
                section="Inputs & browser pre-flight"
                onResetStudio={handleResetStudio}
                resetKeys={[studioResetToken]}
              >
                <SampleGallery
                  key={`sample-gallery-${studioResetToken}`}
                  onSampleReady={handleSampleReady}
                  disabled={busy}
                  initialSampleId={deepLinkSampleId}
                  activeSampleId={activeSampleId}
                  activePresetId={activePresetId}
                  compact
                />
                <div className="grid gap-3 px-4 pb-3 sm:grid-cols-2">
                  <UploadCard
                    key={`person-upload-${studioResetToken}`}
                    fieldId="person-image"
                    index="1A"
                    label="Person photo"
                    hint="Front-facing, good light"
                    value={person}
                    onChange={handlePersonChange}
                    disabled={busy}
                  />
                  <UploadCard
                    key={`garment-upload-${studioResetToken}`}
                    fieldId="garment-image"
                    index="1B"
                    label="Garment photo"
                    hint="Flat-lay or on-model"
                    value={garment}
                    onChange={handleGarmentChange}
                    disabled={busy}
                  />
                </div>
              </StudioErrorBoundary>
              <StudioErrorBoundary
                section="Consent & run controls"
                onResetStudio={handleResetStudio}
                resetKeys={[studioResetToken]}
              >
                <div className="space-y-3 p-4">
                  <label
                    data-consent-guidance={consentHintActive ? "true" : "false"}
                    className={classNames(
                      "flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 transition-colors",
                      consent
                        ? "border-acid/45 bg-acid/[0.05]"
                        : "border-paper/12 bg-ink hover:border-paper/25",
                      consentHintActive && !consent && "consent-guidance",
                      busy && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                      <input
                        type="checkbox"
                        data-consent="true"
                        checked={consent}
                        onChange={(event) => {
                          setConsent(event.target.checked);
                          if (event.target.checked) {
                            clearConsentGuidance();
                          }
                        }}
                        disabled={busy}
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
                    <span className="min-w-0 text-xs leading-5 text-paper/80">
                      I confirm the person is 18+ and consents to this AI try-on
                      preview.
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
                      onClick={handleGenerateClick}
                      disabled={!canGenerate}
                      className={classNames(
                        "inline-flex h-11 items-center justify-center gap-2 rounded-sm px-5 font-mono text-xs font-semibold uppercase tracking-[0.18em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-acid disabled:cursor-not-allowed",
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
                        className="inline-flex h-11 items-center rounded-sm border border-coral/45 px-4 font-mono text-xs uppercase tracking-[0.18em] text-coral transition-colors hover:bg-coral/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-coral"
                      >
                        Cancel run
                      </button>
                    ) : null}
                  </div>

                  {!busy && missing.length > 0 ? (
                    <p className="text-xs leading-5 text-paper/45">
                      To generate: {missing.join(" · ")}.
                    </p>
                  ) : null}
                  {run.status === "complete" && !benchmark.running ? (
                    <p className="text-xs leading-5 text-paper/45">
                      Click Generate again on unchanged inputs to exercise the
                      SHA-256 cache (0 credits on a hit).
                    </p>
                  ) : null}
                </div>
              </StudioErrorBoundary>

              <div className="border-t border-paper/10">
                <StudioErrorBoundary
                  section="Garment title builder"
                  onResetStudio={handleResetStudio}
                  resetKeys={[studioResetToken]}
                >
                  <TitleBuilder
                    key={
                      titlePresetSeed === null
                        ? `title-builder-${studioResetToken}`
                        : `${titlePresetSeed.id}-${titlePresetSeed.token}-${studioResetToken}`
                    }
                    title={title}
                    onChange={setTitle}
                    disabled={busy}
                    initialPresetId={titlePresetSeed?.id ?? null}
                    onPresetChange={handlePresetChange}
                  />
                </StudioErrorBoundary>
              </div>
              <div className="border-t border-paper/10 px-4 py-3">
                <PrivacyProof
                  personOptimized={person !== null}
                  garmentOptimized={garment !== null}
                  person={person}
                  garment={garment}
                />
              </div>
            </Panel>
          </div>

          <div
            ref={resultCardRef}
            data-result-card="true"
            className="scroll-mt-6 lg:sticky lg:top-6 lg:col-span-7"
          >
            <Panel>
              <PanelHeading
                index="02 / Live run"
                title="Pipeline & preview"
                compact
                action={<RunStatusPill status={run.status} />}
              />
              <StudioErrorBoundary
                section="Result panel & Canvas export"
                onResetStudio={handleResetStudio}
                resetKeys={[studioResetToken]}
              >
                <ResultPanel
                  run={run}
                  personPreviewUrl={person !== null ? personPreviewUrl : null}
                  canRetry={canGenerate}
                  onRetry={() => void runTryOn()}
                  completedAt={resultCompletedAt}
                  lookbook={lookbookInfo}
                  onLoadSample={handleLoadSample1}
                  onToast={showToast}
                />
              </StudioErrorBoundary>
            </Panel>
          </div>
        </div>

        <section
          data-under-the-hood="true"
          className="mx-auto max-w-7xl px-5 pb-6 sm:px-8"
        >
          <div className="overflow-hidden rounded-lg border border-paper/12 bg-ink-2">
            <button
              type="button"
              data-under-the-hood-toggle="true"
              aria-expanded={underHoodOpen}
              aria-controls="under-the-hood-panel"
              onClick={() => setUnderHoodOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-paper/[0.03] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-acid"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-paper/70">
                  Under the Hood
                </span>
                <span
                  data-hood-summary="true"
                  className="truncate font-mono text-[10px] tracking-[0.06em] text-paper/40"
                >
                  {hoodSummary}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={classNames(
                  "shrink-0 font-mono text-xs text-paper/45 transition-transform duration-300",
                  underHoodOpen && "rotate-180",
                )}
              >
                ▾
              </span>
            </button>
            <div
              id="under-the-hood-panel"
              data-under-the-hood-panel="true"
              inert={!underHoodOpen}
              className={classNames(
                "studio-collapse",
                underHoodOpen
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0",
              )}
            >
              <div className="studio-collapse-inner">
                <div className="border-t border-paper/10 px-4 py-4">
                  <StatsStrip
                    refreshToken={statsRefreshToken}
                    runs={history}
                    onModeChange={setBackendMode}
                    onStatsLiveChange={handleStatsLiveChange}
                    onStatsSnapshotChange={handleStatsSnapshotChange}
                  />
                  <div className="mt-4">
                    <ArchitectureFlow />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          data-studio-tabs="true"
          className="mx-auto max-w-7xl px-5 pb-20 sm:px-8"
        >
          <div
            role="tablist"
            aria-label="Studio views"
            className="flex items-center gap-1 border-b border-paper/10"
          >
            {STUDIO_TABS.map((tab, index) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`studio-tab-${tab.id}`}
                data-studio-tab={tab.id}
                aria-selected={studioTab === tab.id}
                aria-controls={`studio-panel-${tab.id}`}
                tabIndex={studioTab === tab.id ? 0 : -1}
                onClick={() => setStudioTab(tab.id)}
                onKeyDown={(event) =>
                  handleStudioTabKeyDown(event, index)
                }
                className={classNames(
                  "studio-tab-button relative inline-flex h-10 items-center rounded-t-sm px-3.5 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-acid after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:origin-left after:bg-acid",
                  studioTab === tab.id
                    ? "text-acid after:scale-x-100"
                    : "text-paper/45 hover:text-paper/80 after:scale-x-0",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`studio-panel-${studioTab}`}
            aria-labelledby={`studio-tab-${studioTab}`}
            data-studio-tab-panel={studioTab}
            className="studio-tab-panel pt-5"
          >
            {studioTab === "result" ? (
              <Panel>
                <PanelHeading
                  index="03 / Results"
                  title="Run history & A/B compare"
                  description="Completed runs from this browser session (metadata only), with comparison, benchmark and honest JSON/Markdown/HTML exports."
                />
                <StudioErrorBoundary
                  section="Run history & audit exports"
                  onResetStudio={handleResetStudio}
                  resetKeys={[studioResetToken]}
                >
                  <RunHistory
                    runs={history}
                    onClear={handleClearHistory}
                    benchmark={benchmarkControl}
                    onRunBenchmark={() => void runBenchmark()}
                    onLoadSample={handleLoadSample1}
                    onToast={showToast}
                  />
                </StudioErrorBoundary>
              </Panel>
            ) : null}

            {studioTab === "lookbook" ? (
              <Panel>
                <PanelHeading
                  index="04 / Lookbook"
                  title="Multi-outfit lookbook"
                  description="Completed runs grouped by garment, with grid/matrix views, contact sheet PNG and Showcase Mode."
                />
                <StudioErrorBoundary
                  section="Lookbook grid & comparison matrix"
                  onResetStudio={handleResetStudio}
                  resetKeys={[studioResetToken]}
                >
                  <LookbookGrid
                    runs={history}
                    backendMode={backendMode}
                    consent={consent}
                    consentCheckboxChecked={consentCheckboxChecked}
                    onRunAllSamples={runAllSamples}
                    onOpenShowcase={handleOpenShowcase}
                    onLoadSample={handleLoadSample1}
                  />
                </StudioErrorBoundary>
              </Panel>
            ) : null}

            {studioTab === "history" ? (
              <Panel>
                <PanelHeading
                  index="05 / History & Cache"
                  title="Session cache ledger"
                  description="Cache hits and estimated savings by garment, derived strictly from recorded session history."
                />
                <StudioErrorBoundary
                  section="Session cache ledger"
                  onResetStudio={handleResetStudio}
                  resetKeys={[studioResetToken]}
                >
                  <RunHistory
                    runs={history}
                    onClear={handleClearHistory}
                    benchmark={benchmarkControl}
                    onRunBenchmark={() => void runBenchmark()}
                    onLoadSample={handleLoadSample1}
                    onToast={showToast}
                  />
                </StudioErrorBoundary>
              </Panel>
            ) : null}
          </div>
        </section>

        <div
          data-sticky-run-bar="true"
          className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-paper/15 bg-ink/95 px-4 py-2.5 backdrop-blur lg:hidden"
        >
          <span className="min-w-0 truncate font-mono text-[9px] uppercase tracking-[0.14em] text-paper/45">
            {streaming
              ? "Streaming live…"
              : consent
                ? "Consent confirmed"
                : "18+ consent required"}
          </span>
          {streaming ? (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex h-9 shrink-0 items-center rounded-sm border border-coral/45 px-3.5 font-mono text-[10px] uppercase tracking-[0.14em] text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Cancel run
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGenerateClick}
              disabled={!canGenerate}
              className="inline-flex h-9 shrink-0 items-center rounded-sm bg-acid px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-ink transition-colors disabled:cursor-not-allowed disabled:bg-paper/10 disabled:text-paper/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Generate try-on →
            </button>
          )}
        </div>
      </main>

      <footer className="border-t border-paper/10">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-6 text-xs leading-5 text-paper/40 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>
            FitProof Studio — try-on commerce preview. Live previews are
            AI-generated and illustrative only.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {walkthroughDismissed ? (
              <button
                type="button"
                onClick={handleRestartWalkthrough}
                data-restart-walkthrough="true"
                title="Bring back the 3-step guided judge walkthrough"
                className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper/45 underline decoration-paper/20 underline-offset-4 transition-colors hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
              >
                Restart tour
              </button>
            ) : null}
            <p className="font-mono text-[10px] uppercase tracking-[0.18em]">
              M030.1 · Craft &amp; tactile micro-polish pass
            </p>
          </div>
        </div>
      </footer>
      <StudioErrorBoundary
        section="Showcase mode"
        onResetStudio={handleResetStudio}
        resetKeys={[studioResetToken, showcaseOpen]}
        className="fixed inset-x-4 bottom-4 z-[70] mx-auto max-w-2xl"
      >
        <ShowcaseModal
          open={showcaseOpen}
          onClose={closeShowcase}
          result={run.status === "complete" ? run.result : null}
          personPreviewUrl={person !== null ? personPreviewUrl : null}
          garmentTitle={title}
          completedAt={resultCompletedAt}
          lookbook={lookbookInfo}
          history={history}
          historicalEntry={showcaseEntry}
          onStartFreshDemo={() => {
            void handleStartFreshDemo();
          }}
          apiReachable={apiReachable}
          apiMode={backendMode}
          inputsLoaded={inputsLoaded}
          preflightReady={preflightReady}
          consentConfirmed={consent}
        />
      </StudioErrorBoundary>
      <StudioErrorBoundary
        section="Keyboard shortcuts"
        onResetStudio={handleResetStudio}
        resetKeys={[studioResetToken, shortcutsOpen]}
        className="fixed inset-x-4 bottom-4 z-[70] mx-auto max-w-2xl"
      >
        <ShortcutsModal open={shortcutsOpen} onClose={closeShortcuts} />
      </StudioErrorBoundary>
      <StudioErrorBoundary
        section="Command palette"
        onResetStudio={handleResetStudio}
        resetKeys={[studioResetToken, commandPaletteOpen]}
        className="fixed inset-x-4 bottom-4 z-[70] mx-auto max-w-2xl"
      >
        <CommandPalette
          open={commandPaletteOpen}
          onClose={closeCommandPalette}
          backendMode={backendMode}
          consent={consent}
          consentCheckboxChecked={consentCheckboxChecked}
          runs={history}
          onRunSample={async (sampleId: string) => {
            const sample = SAMPLE_PAIRS.find((pair) => pair.id === sampleId);
            if (!sample) {
              return;
            }
            try {
              const [personFile, garmentFile] = await Promise.all([
                fetchSampleBlob(sample.personSrc, sample.personFileName),
                fetchSampleBlob(sample.garmentSrc, sample.garmentFileName),
              ]);
              const [personResult, garmentResult] = await Promise.all([
                optimizeImage(personFile),
                optimizeImage(garmentFile),
              ]);
              handleSampleReady({
                person: personResult,
                garment: garmentResult,
                presetId: sample.presetId,
                sampleId: sample.id,
              });
            } catch {
              // Silent failure; user can try again.
            }
          }}
          onRunAllSamples={runAllSamples}
          onStartFreshDemo={() => {
            void handleStartFreshDemo();
          }}
          onRunBenchmark={runBenchmark}
          onCopySummary={handleCopySummary}
          onCopySnapshotLink={handleCopySnapshotLink}
          onExportHtml={() => handleExport("html")}
          onExportJson={() => handleExport("json")}
          onExportMarkdown={() => handleExport("md")}
          onOpenShowcase={() => setShowcaseOpen(true)}
          onResetStudio={handleResetStudio}
        />
      </StudioErrorBoundary>
      <Toast key={toast?.id ?? 0} message={toast?.text ?? null} onDismiss={dismissToast} />
    </div>
  );
}
