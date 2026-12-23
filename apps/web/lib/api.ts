import { isAbortError } from "./format";
import {
  isRecord,
  parseStatsResponse,
  type ApiMode,
  type StatsResponse,
} from "./types";

// NEXT_PUBLIC_* values are inlined at build time. Only the public API base URL
// belongs here — server-side secrets must never be referenced in apps/web.
const rawBaseUrl = (process.env.NEXT_PUBLIC_API_URL ?? "").trim();
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");
export const API_CONFIGURED = API_BASE_URL.length > 0;

export function apiUrl(path: string): string {
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${suffix}`;
}

export type HealthPayload = {
  status: "ok";
  service: "fitproof-api";
  mode: ApiMode;
};

export function isHealthPayload(value: unknown): value is HealthPayload {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.status === "ok" &&
    value.service === "fitproof-api" &&
    (value.mode === "demo" || value.mode === "live")
  );
}

export class ApiFetchError extends Error {
  readonly status: number | null;
  readonly code: string;

  constructor(
    message: string,
    options: { status?: number | null; code?: string } = {},
  ) {
    super(message);
    this.name = "ApiFetchError";
    this.status = options.status ?? null;
    this.code = options.code ?? "CLIENT_ERROR";
  }
}

// readApiErrorPayload extracts the API's typed {error, code} body if present.
// Callers render the message as plain text, never as HTML.
export async function readApiErrorPayload(
  response: Response,
): Promise<{ code: string; message: string } | null> {
  let text = "";
  try {
    text = await response.text();
  } catch {
    return null;
  }
  if (!text.trim()) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) {
      return null;
    }
    const message =
      typeof parsed.error === "string" && parsed.error.trim().length > 0
        ? parsed.error.trim()
        : null;
    const code =
      typeof parsed.code === "string" && parsed.code.trim().length > 0
        ? parsed.code.trim()
        : null;
    if (message === null && code === null) {
      return null;
    }
    return {
      message:
        message ?? `The API rejected the request (HTTP ${response.status}).`,
      code: code ?? `HTTP_${response.status}`,
    };
  } catch {
    // Non-JSON error body: never echo untrusted raw HTML/text back into the UI.
    return null;
  }
}

export async function fetchStats(
  signal?: AbortSignal,
): Promise<StatsResponse> {
  if (!API_CONFIGURED) {
    throw new ApiFetchError(
      "NEXT_PUBLIC_API_URL is not set for this build, so live stats cannot be loaded.",
      { code: "API_NOT_CONFIGURED" },
    );
  }

  let response: Response;
  try {
    response = await fetch(apiUrl("/api/stats"), {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new ApiFetchError("Could not reach the API to load stats.", {
      code: "NETWORK_ERROR",
    });
  }

  if (!response.ok) {
    const payload = await readApiErrorPayload(response);
    throw new ApiFetchError(
      payload?.message ?? `Stats request failed (HTTP ${response.status}).`,
      {
        status: response.status,
        code: payload?.code ?? `HTTP_${response.status}`,
      },
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiFetchError(
      "The stats endpoint returned a response that was not valid JSON.",
      { status: response.status, code: "INVALID_RESPONSE" },
    );
  }

  const stats = parseStatsResponse(payload);
  if (stats === null) {
    throw new ApiFetchError(
      "The stats endpoint returned an unexpected response shape.",
      { status: response.status, code: "INVALID_RESPONSE" },
    );
  }
  return stats;
}
