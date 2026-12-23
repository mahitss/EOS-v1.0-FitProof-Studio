import type { ApiMode, CompleteEvent, TryOnEvent } from "./types";

export type RunStatus = "idle" | "streaming" | "complete" | "failed" | "cancelled";

export type RunFailureSource = "sse" | "api" | "network" | "protocol";

export type RunFailure = {
  source: RunFailureSource;
  code: string;
  message: string;
  mode?: ApiMode;
  status?: number | null;
  creditsRemaining?: number;
};

export type RunState =
  | { status: "idle" }
  | {
      status: "streaming";
      runId: number;
      startedAt: number;
      events: TryOnEvent[];
    }
  | {
      status: "complete";
      runId: number;
      startedAt: number;
      finishedAt: number;
      events: TryOnEvent[];
      result: CompleteEvent;
    }
  | {
      status: "failed";
      runId: number;
      startedAt: number;
      finishedAt: number;
      events: TryOnEvent[];
      failure: RunFailure;
    }
  | {
      status: "cancelled";
      runId: number;
      startedAt: number;
      finishedAt: number;
      events: TryOnEvent[];
    };
