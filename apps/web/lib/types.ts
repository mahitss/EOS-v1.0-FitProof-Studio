// Wire types and runtime parsers for the M002.1 API contract.
// Everything here is plain data; no React or browser-only imports.

export type ApiMode = "demo" | "live";

export type ProgressStage =
  | "validated"
  | "cache_check"
  | "uploading"
  | "queued"
  | "polling";

export type PipelineStage = ProgressStage | "complete" | "error";

export type ProgressEvent = {
  stage: ProgressStage;
  elapsed_ms: number;
  message: string;
};

export type TimingsMs = {
  total: number;
  upload: number;
  generation: number;
  client_preflight?: number;
};

export type CompleteEvent = {
  stage: "complete";
  elapsed_ms: number;
  message: string;
  result_url: string;
  is_demo: boolean;
  cache_hit: boolean;
  credits_used: number;
  credits_remaining: number;
  timings_ms: TimingsMs;
};

export type PipelineErrorEvent = {
  stage: "error";
  elapsed_ms: number;
  message: string;
  code: string;
  mode?: ApiMode;
  credits_used: number;
  credits_remaining: number;
};

export type TryOnEvent = ProgressEvent | CompleteEvent | PipelineErrorEvent;

export type StatsResponse = {
  total_requests: number;
  cache_hits: number;
  live_runs: number;
  demo_runs: number;
  credits_used: number;
  credits_remaining: number;
  avg_total_ms: number;
  avg_upload_ms: number;
  avg_generation_ms: number;
  avg_client_preflight_ms: number;
  mode: ApiMode;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function readFiniteNumber(
  record: Record<string, unknown>,
  key: string,
): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readBoolean(
  record: Record<string, unknown>,
  key: string,
): boolean | null {
  const value = record[key];
  return typeof value === "boolean" ? value : null;
}

function readMode(record: Record<string, unknown>): ApiMode | null {
  const value = record.mode;
  return value === "demo" || value === "live" ? value : null;
}

function isProgressStage(stage: string): stage is ProgressStage {
  return (
    stage === "validated" ||
    stage === "cache_check" ||
    stage === "uploading" ||
    stage === "queued" ||
    stage === "polling"
  );
}

function parseTimings(value: unknown): TimingsMs | null {
  if (!isRecord(value)) {
    return null;
  }
  const total = readFiniteNumber(value, "total");
  const upload = readFiniteNumber(value, "upload");
  const generation = readFiniteNumber(value, "generation");
  if (total === null || upload === null || generation === null) {
    return null;
  }
  const timings: TimingsMs = { total, upload, generation };
  if (value.client_preflight !== undefined) {
    const preflight = readFiniteNumber(value, "client_preflight");
    if (preflight === null) {
      return null;
    }
    timings.client_preflight = preflight;
  }
  return timings;
}

export function parseTryOnEvent(value: unknown): TryOnEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  const stage = readString(value, "stage");
  const elapsedMs = readFiniteNumber(value, "elapsed_ms");
  const message = readString(value, "message");
  if (stage === null || elapsedMs === null || message === null) {
    return null;
  }

  if (isProgressStage(stage)) {
    return { stage, elapsed_ms: elapsedMs, message };
  }

  if (stage === "complete") {
    const resultUrl = readString(value, "result_url");
    const isDemo = readBoolean(value, "is_demo");
    const cacheHit = readBoolean(value, "cache_hit");
    const creditsUsed = readFiniteNumber(value, "credits_used");
    const creditsRemaining = readFiniteNumber(value, "credits_remaining");
    const timings = parseTimings(value.timings_ms);
    if (
      resultUrl === null ||
      isDemo === null ||
      cacheHit === null ||
      creditsUsed === null ||
      creditsRemaining === null ||
      timings === null
    ) {
      return null;
    }
    return {
      stage,
      elapsed_ms: elapsedMs,
      message,
      result_url: resultUrl,
      is_demo: isDemo,
      cache_hit: cacheHit,
      credits_used: creditsUsed,
      credits_remaining: creditsRemaining,
      timings_ms: timings,
    };
  }

  if (stage === "error") {
    const code = readString(value, "code");
    const creditsUsed = readFiniteNumber(value, "credits_used");
    const creditsRemaining = readFiniteNumber(value, "credits_remaining");
    if (code === null || creditsUsed === null || creditsRemaining === null) {
      return null;
    }
    const event: PipelineErrorEvent = {
      stage,
      elapsed_ms: elapsedMs,
      message,
      code,
      credits_used: creditsUsed,
      credits_remaining: creditsRemaining,
    };
    if (value.mode !== undefined) {
      const mode = readMode(value);
      if (mode === null) {
        return null;
      }
      event.mode = mode;
    }
    return event;
  }

  return null;
}

export function parseStatsResponse(value: unknown): StatsResponse | null {
  if (!isRecord(value)) {
    return null;
  }
  const mode = readMode(value);
  const totalRequests = readFiniteNumber(value, "total_requests");
  const cacheHits = readFiniteNumber(value, "cache_hits");
  const liveRuns = readFiniteNumber(value, "live_runs");
  const demoRuns = readFiniteNumber(value, "demo_runs");
  const creditsUsed = readFiniteNumber(value, "credits_used");
  const creditsRemaining = readFiniteNumber(value, "credits_remaining");
  const avgTotalMs = readFiniteNumber(value, "avg_total_ms");
  const avgUploadMs = readFiniteNumber(value, "avg_upload_ms");
  const avgGenerationMs = readFiniteNumber(value, "avg_generation_ms");
  const avgClientPreflightMs = readFiniteNumber(
    value,
    "avg_client_preflight_ms",
  );
  if (
    mode === null ||
    totalRequests === null ||
    cacheHits === null ||
    liveRuns === null ||
    demoRuns === null ||
    creditsUsed === null ||
    creditsRemaining === null ||
    avgTotalMs === null ||
    avgUploadMs === null ||
    avgGenerationMs === null ||
    avgClientPreflightMs === null
  ) {
    return null;
  }
  return {
    total_requests: totalRequests,
    cache_hits: cacheHits,
    live_runs: liveRuns,
    demo_runs: demoRuns,
    credits_used: creditsUsed,
    credits_remaining: creditsRemaining,
    avg_total_ms: avgTotalMs,
    avg_upload_ms: avgUploadMs,
    avg_generation_ms: avgGenerationMs,
    avg_client_preflight_ms: avgClientPreflightMs,
    mode,
  };
}
