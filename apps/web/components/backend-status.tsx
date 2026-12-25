"use client";

import { useEffect, useState } from "react";
import {
  API_BASE_URL,
  apiUrl,
  isHealthPayload,
  type HealthPayload,
} from "@/lib/api";
import type { ApiMode } from "@/lib/types";

type ConnectionState =
  | { kind: "checking" }
  | { kind: "waking"; elapsedSeconds: number }
  | { kind: "connected"; mode: HealthPayload["mode"] }
  | { kind: "unreachable"; reason: string };

// Free hosts such as Render sleep after inactivity and can take ~30–50 s to
// wake. Keep the request alive long enough to let a cold start finish.
const REQUEST_TIMEOUT_MS = 60_000;
// After this long without a /healthz response, switch the badge to the honest
// cold-start "Waking API" state instead of looking hung.
const WAKE_AFTER_MS = 2500;

function initialReason(): string | null {
  return API_BASE_URL
    ? null
    : "NEXT_PUBLIC_API_URL is not set for this build, so the API cannot be reached.";
}

export function BackendStatus({
  onModeChange,
  onReachableChange,
}: {
  /** Reports the API mode from /healthz so demo-only tools stay gated. */
  onModeChange?: (mode: ApiMode) => void;
  /**
   * Reports real /healthz reachability: true only after a successful health
   * check, false when the check fails or is retried.
   */
  onReachableChange?: (reachable: boolean) => void;
} = {}) {
  const [state, setState] = useState<ConnectionState>(() => {
    const reason = initialReason();
    return reason
      ? { kind: "unreachable", reason }
      : { kind: "checking" };
  });
  const [retryToken, setRetryToken] = useState(0);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    function updateOnline(): void {
      setOnline(navigator.onLine);
    }
    // Read the real navigator.onLine after mount and keep it in sync with
    // browser online/offline events so the offline hint stays truthful.
    const initial = window.setTimeout(updateOnline, 0);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    if (!API_BASE_URL) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    const startedAt = Date.now();
    let timeoutId: number | null = null;
    let wakeTimeoutId: number | null = null;
    let tickIntervalId: number | null = null;

    function clearTimers(): void {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (wakeTimeoutId !== null) {
        window.clearTimeout(wakeTimeoutId);
        wakeTimeoutId = null;
      }
      if (tickIntervalId !== null) {
        window.clearInterval(tickIntervalId);
        tickIntervalId = null;
      }
    }

    timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    wakeTimeoutId = window.setTimeout(() => {
      if (!active) {
        return;
      }
      const tick = (): void => {
        if (!active) {
          return;
        }
        const elapsedSeconds = Math.max(
          1,
          Math.floor((Date.now() - startedAt) / 1000),
        );
        setState((previous) =>
          previous.kind === "checking" || previous.kind === "waking"
            ? { kind: "waking", elapsedSeconds }
            : previous,
        );
      };
      tick();
      tickIntervalId = window.setInterval(tick, 1000);
    }, WAKE_AFTER_MS);

    async function ping(): Promise<void> {
      try {
        const response = await fetch(apiUrl("/healthz"), {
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
          onModeChange?.(payload.mode);
          onReachableChange?.(true);
        }
      } catch (error) {
        if (!active) {
          return;
        }
        onReachableChange?.(false);
        const reason =
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
            ? `No response from ${API_BASE_URL} within ${REQUEST_TIMEOUT_MS / 1000}s. The API may still be waking — try again.`
            : error instanceof Error
              ? error.message
              : "The API could not be reached.";
        setState({ kind: "unreachable", reason });
      } finally {
        clearTimers();
      }
    }

    void ping();

    return () => {
      active = false;
      clearTimers();
      controller.abort();
    };
  }, [onModeChange, onReachableChange, retryToken]);

  function handleRetry(): void {
    if (!API_BASE_URL) {
      return;
    }
    onReachableChange?.(false);
    setState({ kind: "checking" });
    setRetryToken((value) => value + 1);
  }

  const badge =
    state.kind === "connected"
      ? {
          label: `Connected · ${state.mode}`,
          className:
            "border-emerald-400/35 bg-emerald-400/10 text-emerald-300",
          dotClassName: "bg-emerald-400",
        }
      : state.kind === "unreachable"
        ? {
            label: "Unreachable",
            className: "border-coral/45 bg-coral/10 text-coral",
            dotClassName: "bg-coral",
          }
        : state.kind === "waking"
          ? {
              label: "Waking API…",
              className: "border-amber-400/40 bg-amber-400/10 text-amber-300",
              dotClassName: "animate-pulse bg-amber-300",
            }
          : {
              label: "Checking…",
              className: "border-paper/20 bg-paper/[0.05] text-paper/65",
              dotClassName: "animate-pulse bg-paper/50",
            };

  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5 sm:items-end">
      <div className="flex items-center gap-2.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-paper/40">
          API
        </span>
        <span
          role="status"
          aria-live="polite"
          title={API_BASE_URL ? `GET ${apiUrl("/healthz")}` : undefined}
          className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] ${badge.className}`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${badge.dotClassName}`}
          />
          {badge.label}
          {state.kind === "waking" ? (
            <>
              {" "}
              {/*
               * The elapsed counter updates every second; keep it outside the
               * polite announcement so screen readers hear "Waking API…" once
               * instead of a new announcement every tick.
               */}
              <span
                aria-live="off"
                className="inline-block min-w-[2.25rem] text-right tabular-nums"
              >
                {state.elapsedSeconds}s
              </span>
            </>
          ) : null}
        </span>
      </div>
      {state.kind === "unreachable" ? (
        <div className="flex max-w-xs flex-col items-start gap-2 sm:items-end">
          {!online ? (
            <p
              role="status"
              className="rounded-sm border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-xs leading-5 text-amber-200 sm:text-right"
            >
              You appear to be offline — check your network connection, then
              retry.
            </p>
          ) : null}
          <p className="text-xs leading-5 text-coral/90 sm:text-right">
            {state.reason} Start the API (default{" "}
            <code className="font-mono text-paper/70">
              http://localhost:8080
            </code>
            ) and make sure{" "}
            <code className="font-mono text-paper/70">ALLOWED_ORIGIN</code>{" "}
            allows this site.
          </p>
          {API_BASE_URL ? (
            <button
              type="button"
              onClick={handleRetry}
              title={`Retry GET ${apiUrl("/healthz")}`}
              className="inline-flex h-7 items-center rounded-sm border border-coral/45 bg-coral/10 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-coral transition-colors hover:bg-coral/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Retry connection
            </button>
          ) : null}
        </div>
      ) : state.kind === "waking" ? (
        <div className="flex max-w-xs flex-col items-start gap-2 sm:items-end">
          <p className="text-xs leading-5 text-amber-300/80 sm:text-right">
            Waiting for the first response from {API_BASE_URL}. Free hosting can
            sleep after inactivity; this tab keeps waiting.
          </p>
          {API_BASE_URL ? (
            <button
              type="button"
              onClick={handleRetry}
              aria-label="Retry API health check"
              title={`Retry GET ${apiUrl("/healthz")} now`}
              data-retry-health-check="true"
              className="inline-flex h-7 items-center rounded-sm border border-amber-400/40 bg-amber-400/10 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-amber-200 transition-colors hover:bg-amber-400/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Retry now
            </button>
          ) : null}
        </div>
      ) : (
        <p className="hidden font-mono text-[10px] tracking-[0.08em] text-paper/30 sm:block">
          GET /healthz
        </p>
      )}
    </div>
  );
}
