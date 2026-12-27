"use client";

import { useEffect, useRef, useState } from "react";
import { API_BASE_URL, apiUrl, isHealthPayload } from "@/lib/api";
import type { ApiMode } from "@/lib/types";

type ConnectionState =
  | { kind: "checking" }
  | { kind: "waking"; elapsedSeconds: number }
  | { kind: "connected"; mode: ApiMode }
  | {
      kind: "unreachable";
      reason: string;
      /** Fetch threw TypeError: a client-side blocker/CORS/network refusal is possible. */
      clientBlocked: boolean;
    };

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
  statsLive = false,
}: {
  /** Reports the API mode from /healthz so demo-only tools stay gated. */
  onModeChange?: (mode: ApiMode) => void;
  /**
   * Reports real /healthz reachability: true only after a successful health
   * check, false when the check fails or is retried.
   */
  onReachableChange?: (reachable: boolean) => void;
  /**
   * True when /api/stats succeeded recently. Used to show a truthful muted
   * "blocked by client" state instead of contradicting a live stats strip when
   * a strict ad-blocker intercepts the cross-origin /healthz request.
   */
  statsLive?: boolean;
} = {}) {
  const [state, setState] = useState<ConnectionState>(() => {
    const reason = initialReason();
    return reason
      ? { kind: "unreachable", reason, clientBlocked: false }
      : { kind: "checking" };
  });
  const [retryToken, setRetryToken] = useState(0);
  const [online, setOnline] = useState(true);
  const [origin, setOrigin] = useState("");
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function updateOnline(): void {
      setOnline(navigator.onLine);
      setOrigin(window.location.origin);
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
          setPopoverOpen(false);
          onModeChange?.(payload.mode);
          onReachableChange?.(true);
        }
      } catch (error) {
        if (!active) {
          return;
        }
        onReachableChange?.(false);
        const aborted =
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError");
        // Browsers surface blocked cross-origin fetches (e.g. Brave Shields
        // ERR_BLOCKED_BY_CLIENT) as a plain TypeError with "Failed to fetch".
        const clientBlocked =
          !aborted &&
          (error instanceof TypeError ||
            (error instanceof Error && /failed to fetch/i.test(error.message)));
        const reason = aborted
          ? `No response from ${API_BASE_URL} within ${REQUEST_TIMEOUT_MS / 1000}s. The API may still be waking — try again.`
          : clientBlocked
            ? `The browser could not complete the cross-origin GET to ${API_BASE_URL}. A strict ad-blocker (such as Brave Shields) may be blocking it with ERR_BLOCKED_BY_CLIENT.`
            : error instanceof Error
              ? error.message
              : "The API could not be reached.";
        setState({ kind: "unreachable", reason, clientBlocked });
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

  useEffect(() => {
    if (!popoverOpen) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setPopoverOpen(false);
      }
    }
    function handlePointerDown(event: PointerEvent): void {
      if (
        containerRef.current !== null &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setPopoverOpen(false);
      }
    }
    function handleScroll(): void {
      setPopoverOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [popoverOpen]);

  function handleRetry(): void {
    if (!API_BASE_URL) {
      return;
    }
    onReachableChange?.(false);
    setPopoverOpen(false);
    setState({ kind: "checking" });
    setRetryToken((value) => value + 1);
  }

  // A client-blocked /healthz next to a live /api/stats is not an API outage.
  const blockedByClient =
    state.kind === "unreachable" && state.clientBlocked && statsLive;

  const badge =
    state.kind === "connected"
      ? {
          label: `Connected · ${state.mode}`,
          shortLabel: `Connected · ${state.mode}`,
          className:
            "border-emerald-400/35 bg-emerald-400/10 text-emerald-300",
          dotClassName: "bg-emerald-400",
        }
      : blockedByClient
        ? {
            label: "API · BLOCKED BY CLIENT",
            shortLabel: "BLOCKED",
            className: "border-amber-400/40 bg-amber-400/10 text-amber-200",
            dotClassName: "bg-amber-300",
          }
        : state.kind === "unreachable"
          ? {
              label: "API · UNREACHABLE",
              shortLabel: "UNREACHABLE",
              className: "border-coral/45 bg-coral/10 text-coral",
              dotClassName: "bg-coral",
            }
          : state.kind === "waking"
            ? {
                label: "Waking API…",
                shortLabel: "Waking…",
                className:
                  "border-amber-400/40 bg-amber-400/10 text-amber-300",
                dotClassName: "animate-pulse bg-amber-300",
              }
            : {
                label: "Checking…",
                shortLabel: "Checking…",
                className: "border-paper/20 bg-paper/[0.05] text-paper/65",
                dotClassName: "animate-pulse bg-paper/50",
              };

  const showDetails =
    state.kind === "unreachable" || state.kind === "waking";
  const showRetry = Boolean(API_BASE_URL) && showDetails;

  return (
    <div
      ref={containerRef}
      data-header-status="true"
      data-status-kind={blockedByClient ? "blocked-by-client" : state.kind}
      onMouseEnter={() => {
        if (showDetails) setPopoverOpen(true);
      }}
      onMouseLeave={() => setPopoverOpen(false)}
      className="relative flex h-8 shrink-0 items-center gap-2 whitespace-nowrap"
    >
      <span
        role="status"
        aria-live="polite"
        title={API_BASE_URL ? `GET ${apiUrl("/healthz")}` : undefined}
        className={`inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 font-mono text-[9px] uppercase tracking-[0.1em] sm:px-3 sm:text-[10px] sm:tracking-[0.14em] ${badge.className}`}
      >
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${badge.dotClassName}`}
        />
        <span className="sm:hidden">{badge.shortLabel}</span>
        <span className="hidden sm:inline">{badge.label}</span>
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

      {showRetry ? (
        <button
          type="button"
          onClick={handleRetry}
          aria-label="Retry API health check"
          title={`Retry GET ${apiUrl("/healthz")}`}
          data-retry-health-check="true"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-coral/45 bg-coral/10 font-mono text-sm text-coral transition-colors hover:bg-coral/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          <span aria-hidden="true">↻</span>
        </button>
      ) : null}

      {showDetails ? (
        <button
          type="button"
          onClick={() => setPopoverOpen((open) => !open)}
          aria-label="API status details"
          aria-haspopup="dialog"
          aria-expanded={popoverOpen}
          aria-controls="api-status-popover"
          data-status-details-toggle="true"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-paper/20 font-mono text-[10px] text-paper/60 transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
        >
          <span aria-hidden="true">i</span>
        </button>
      ) : null}

      {popoverOpen && showDetails ? (
        <div
          id="api-status-popover"
          data-status-popover="true"
          role="dialog"
          aria-label="API status details"
          className="fixed left-3 right-3 top-[105px] z-50 whitespace-normal rounded-lg border border-paper/15 bg-ink p-3 text-left shadow-2xl sm:left-auto sm:right-8 sm:top-[69px] sm:w-[22rem]"
        >
          {blockedByClient ? (
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-amber-200">
              API blocked by client · check Shields
            </p>
          ) : null}
          {!online ? (
            <p
              role="status"
              className="mt-2 rounded-sm border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-xs leading-5 text-amber-200"
            >
              You appear to be offline — check your network connection, then
              retry.
            </p>
          ) : null}
          <p className="mt-2 text-xs leading-5 text-paper/80">
            {state.kind === "waking" ? (
              <>
                Waiting for the first response from{" "}
                <code className="font-mono text-acid">{API_BASE_URL}</code>.
                Free hosting can sleep after inactivity; this tab keeps waiting.
              </>
            ) : (
              <>
                {state.reason} Configured API:{" "}
                <code className="font-mono text-paper">
                  {API_BASE_URL || "not set"}
                </code>
                . Strict ad-blockers (like Brave Shields) can block cross-origin
                health checks (
                <code className="font-mono text-paper">
                  ERR_BLOCKED_BY_CLIENT
                </code>
                ); check Shields for this site.{" "}
                {origin ? (
                  <>
                    Ensure{" "}
                    <code className="font-mono text-paper">ALLOWED_ORIGIN</code>{" "}
                    allows{" "}
                    <code className="font-mono text-paper">{origin}</code>.
                  </>
                ) : (
                  <>
                    Ensure{" "}
                    <code className="font-mono text-paper">ALLOWED_ORIGIN</code>{" "}
                    allows this site.
                  </>
                )}
              </>
            )}
          </p>
          {API_BASE_URL ? (
            <button
              type="button"
              onClick={handleRetry}
              className="mt-3 inline-flex h-7 items-center rounded-sm border border-coral/45 bg-coral/10 px-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-coral transition-colors hover:bg-coral/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Retry connection
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
