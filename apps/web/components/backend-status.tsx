"use client";

import { useEffect, useState } from "react";

type HealthPayload = {
  status: "ok";
  service: "fitproof-api";
  mode: "demo" | "live";
};

type ConnectionState =
  | { kind: "checking" }
  | { kind: "connected"; mode: HealthPayload["mode"] }
  | { kind: "unreachable"; reason: string };

const REQUEST_TIMEOUT_MS = 5000;

// NEXT_PUBLIC_* values are inlined at build time. Only the public API base URL
// belongs here — server-side secrets must never be referenced in apps/web.
const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "")
  .trim()
  .replace(/\/+$/, "");

function isHealthPayload(value: unknown): value is HealthPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.status === "ok" &&
    record.service === "fitproof-api" &&
    (record.mode === "demo" || record.mode === "live")
  );
}

function initialReason(): string | null {
  return API_BASE_URL
    ? null
    : "NEXT_PUBLIC_API_URL is not set for this build, so the API cannot be reached.";
}

export function BackendStatus() {
  const [state, setState] = useState<ConnectionState>(() => {
    const reason = initialReason();
    return reason
      ? { kind: "unreachable", reason }
      : { kind: "checking" };
  });

  useEffect(() => {
    if (!API_BASE_URL) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    async function ping(): Promise<void> {
      try {
        const response = await fetch(`${API_BASE_URL}/healthz`, {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Health check returned HTTP ${response.status}.`);
        }

        const payload: unknown = await response.json();
        if (!isHealthPayload(payload)) {
          throw new Error("Health check returned an unexpected response.");
        }

        if (active) {
          setState({ kind: "connected", mode: payload.mode });
        }
      } catch (error) {
        if (!active) {
          return;
        }
        const reason =
          error instanceof DOMException && error.name === "AbortError"
            ? `No response from ${API_BASE_URL} within ${REQUEST_TIMEOUT_MS / 1000}s.`
            : error instanceof Error
              ? error.message
              : "The API could not be reached.";
        setState({ kind: "unreachable", reason });
      } finally {
        clearTimeout(timeout);
      }
    }

    void ping();

    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const badge =
    state.kind === "connected"
      ? {
          label: `Connected (${state.mode})`,
          className:
            "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
          dotClassName: "bg-emerald-400",
        }
      : state.kind === "unreachable"
        ? {
            label: "Unreachable",
            className: "border-red-500/30 bg-red-500/10 text-red-300",
            dotClassName: "bg-red-400",
          }
        : {
            label: "Checking…",
            className: "border-zinc-700 bg-zinc-800/60 text-zinc-300",
            dotClassName: "animate-pulse bg-zinc-400",
          };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-zinc-200">
            Backend connectivity
          </h2>
          <p className="mt-1 break-all text-xs text-zinc-500">
            GET {API_BASE_URL ? `${API_BASE_URL}/healthz` : "/healthz"}
          </p>
        </div>

        <span
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${badge.className}`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${badge.dotClassName}`}
          />
          {badge.label}
        </span>
      </div>

      {state.kind === "unreachable" && (
        <p className="text-sm leading-6 text-zinc-400">
          {state.reason} Start the API (default{" "}
          <code className="font-mono text-zinc-300">http://localhost:8080</code>
          ) and make sure it allows this site&apos;s origin.
        </p>
      )}
    </div>
  );
}
