import { API_BASE_URL, API_CONFIGURED, apiUrl, readApiErrorPayload } from "./api";
import { isAbortError } from "./format";
import type { PreflightResult } from "./preflight";
import {
  parseTryOnEvent,
  type CompleteEvent,
  type PipelineErrorEvent,
  type TryOnEvent,
} from "./types";

export class TryOnClientError extends Error {
  readonly status: number | null;
  readonly code: string;

  constructor(
    message: string,
    options: { status?: number | null; code?: string } = {},
  ) {
    super(message);
    this.name = "TryOnClientError";
    this.status = options.status ?? null;
    this.code = options.code ?? "CLIENT_ERROR";
  }
}

export type TryOnRequestInput = {
  person: PreflightResult;
  garment: PreflightResult;
  title: string;
  consent: boolean;
  /** Combined browser pre-flight time (both images), forwarded as telemetry. */
  clientPreflightMs?: number;
  signal?: AbortSignal;
  onEvent?: (event: TryOnEvent) => void;
};

export type TryOnStreamOutcome =
  | { kind: "complete"; event: CompleteEvent }
  | { kind: "error"; event: PipelineErrorEvent };

export function buildTryOnFormData(input: TryOnRequestInput): FormData {
  const form = new FormData();
  form.append("person_image", input.person.blob, input.person.fileName);
  form.append("garment_image", input.garment.blob, input.garment.fileName);
  form.append("garment_title", input.title);
  form.append("consent", input.consent ? "true" : "false");
  const preflight = Math.max(
    0,
    Math.round(
      input.clientPreflightMs ??
        input.person.clientPreflightMs + input.garment.clientPreflightMs,
    ),
  );
  form.append("client_preflight_ms", String(preflight));
  return form;
}

function parseEventFrame(frame: string): TryOnEvent | null {
  const dataLines: string[] = [];
  for (const line of frame.split("\n")) {
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).replace(/^ /, ""));
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  const payload = dataLines.join("\n");
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new TryOnClientError(
      "The API stream sent an event that was not valid JSON.",
      { code: "INVALID_STREAM_EVENT" },
    );
  }
  const event = parseTryOnEvent(parsed);
  if (event === null) {
    throw new TryOnClientError(
      "The API stream sent an event with an unexpected shape.",
      { code: "INVALID_STREAM_EVENT" },
    );
  }
  return event;
}

/**
 * POSTs the multipart form to /api/tryons/stream and incrementally parses the
 * SSE response with ReadableStream + TextDecoder.
 *
 * - Pre-SSE JSON 4xx/5xx responses throw TryOnClientError with status/code.
 * - SSE progress events are forwarded to onEvent.
 * - A terminal `complete` or `error` event is forwarded to onEvent and returned
 *   as the outcome. A stream that ends without a terminal event throws.
 * - Aborting via AbortSignal rejects with the browser's AbortError.
 */
export async function streamTryOn(
  input: TryOnRequestInput,
): Promise<TryOnStreamOutcome> {
  if (!API_CONFIGURED) {
    throw new TryOnClientError(
      "NEXT_PUBLIC_API_URL is not set for this build, so the try-on API cannot be reached.",
      { code: "API_NOT_CONFIGURED" },
    );
  }

  const form = buildTryOnFormData(input);
  let response: Response;
  try {
    response = await fetch(apiUrl("/api/tryons/stream"), {
      method: "POST",
      headers: { Accept: "text/event-stream" },
      body: form,
      cache: "no-store",
      signal: input.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new TryOnClientError(
      `Could not reach the API at ${API_BASE_URL}. Check that it is running and that ALLOWED_ORIGIN permits this site.`,
      { code: "NETWORK_ERROR" },
    );
  }

  if (!response.ok) {
    const payload = await readApiErrorPayload(response);
    throw new TryOnClientError(
      payload?.message ?? `The API rejected the request (HTTP ${response.status}).`,
      {
        status: response.status,
        code: payload?.code ?? `HTTP_${response.status}`,
      },
    );
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.includes("text/event-stream")) {
    // A 200 that is not an event stream is still a protocol problem; surface a
    // typed error if the body happens to be one of the API's JSON error shapes.
    const payload = await readApiErrorPayload(response);
    throw new TryOnClientError(
      payload?.message ??
        "The API returned an unexpected response instead of an event stream.",
      {
        status: response.status,
        code: payload?.code ?? "UNEXPECTED_RESPONSE",
      },
    );
  }

  if (response.body === null) {
    throw new TryOnClientError("The API returned an empty response stream.", {
      code: "EMPTY_STREAM",
    });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let outcome: TryOnStreamOutcome | null = null;

  const handleFrame = (frame: string): TryOnEvent | null => {
    const event = parseEventFrame(frame);
    if (event === null) {
      return null;
    }
    input.onEvent?.(event);
    return event;
  };

  try {
    readLoop: while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        buffer = buffer.replace(/\r\n/g, "\n");
        for (const frame of buffer.split("\n\n")) {
          if (frame.trim().length === 0) {
            continue;
          }
          const event = handleFrame(frame);
          if (event?.stage === "complete") {
            outcome = { kind: "complete", event };
            break readLoop;
          }
          if (event?.stage === "error") {
            outcome = { kind: "error", event };
            break readLoop;
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let separator = buffer.indexOf("\n\n");
      while (separator !== -1) {
        const frame = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        const event = handleFrame(frame);
        if (event?.stage === "complete") {
          outcome = { kind: "complete", event };
          break readLoop;
        }
        if (event?.stage === "error") {
          outcome = { kind: "error", event };
          break readLoop;
        }
        separator = buffer.indexOf("\n\n");
      }
    }
  } finally {
    // On a terminal event the API closes the SSE stream right after writing
    // it, so let the server finish the response instead of cancelling the
    // reader (which surfaces as a spurious net::ERR_ABORTED). On parse/protocol
    // errors, cancel to release the connection immediately.
    if (outcome === null) {
      try {
        await reader.cancel();
      } catch {
        // The stream may already be closed; nothing to clean up.
      }
    }
    reader.releaseLock();
  }

  if (outcome === null) {
    throw new TryOnClientError(
      "The API stream ended before the try-on finished. Please retry.",
      { code: "STREAM_INTERRUPTED" },
    );
  }
  return outcome;
}
