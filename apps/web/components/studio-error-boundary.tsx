"use client";

import { Component, Fragment, type ErrorInfo, type ReactNode } from "react";
import { classNames } from "@/lib/format";

type StudioErrorBoundaryProps = {
  /** Human-readable name of the wrapped studio section. */
  section: string;
  children: ReactNode;
  /**
   * Parent callback that clears studio inputs/result state. When provided the
   * fallback renders a Reset studio action; after it runs the boundary remounts
   * its children so the section gets a clean start.
   */
  onResetStudio?: () => void;
  /**
   * When any value changes (e.g. the parent's studio reset token), a failed
   * boundary clears its error and retries automatically.
   */
  resetKeys?: readonly unknown[];
  /** Extra classes for the fallback, e.g. floating placement for modals. */
  className?: string;
};

type StudioErrorBoundaryState = {
  error: Error | null;
  /** Bumped on every retry/reset so the wrapped subtree is remounted. */
  retryToken: number;
};

function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return new Error(value);
  }
  return new Error("Unexpected rendering error.");
}

function resetKeysChanged(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined,
): boolean {
  if (previous === next) {
    return false;
  }
  if (previous === undefined || next === undefined) {
    return true;
  }
  if (previous.length !== next.length) {
    return true;
  }
  return previous.some((value, index) => !Object.is(value, next[index]));
}

/**
 * Class-based error boundary for interactive Studio sections (Result Panel &
 * Canvas export, Lookbook Grid, Run History, etc.).
 *
 * An unexpected render error never blanks the page and never triggers a
 * blocking browser dialog: the boundary shows an accessible inline
 * `role="alert"` fallback with the error message, a Retry section button that
 * remounts the section, and an optional Reset studio action wired to the
 * parent. All recovery happens locally in the browser; nothing is transmitted.
 */
export class StudioErrorBoundary extends Component<
  StudioErrorBoundaryProps,
  StudioErrorBoundaryState
> {
  state: StudioErrorBoundaryState = { error: null, retryToken: 0 };

  static getDerivedStateFromError(error: unknown): Partial<StudioErrorBoundaryState> {
    return { error: toError(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // React reports the error to the console; add the section label and
    // component stack for local debugging. Nothing leaves the browser.
    console.error(
      `[studio-error-boundary] ${this.props.section} failed to render.`,
      error,
      info.componentStack,
    );
  }

  componentDidUpdate(previousProps: StudioErrorBoundaryProps): void {
    if (this.state.error === null) {
      return;
    }
    if (resetKeysChanged(previousProps.resetKeys, this.props.resetKeys)) {
      this.recover();
    }
  }

  private recover(): void {
    this.setState((previous) => ({
      error: null,
      retryToken: previous.retryToken + 1,
    }));
  }

  private handleRetry = (): void => {
    this.recover();
  };

  private handleResetStudio = (): void => {
    let nextError: Error | null = null;
    try {
      this.props.onResetStudio?.();
    } catch (resetError) {
      nextError = toError(resetError);
    }
    this.setState((previous) => ({
      error: nextError,
      retryToken: previous.retryToken + 1,
    }));
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return (
        <Fragment key={this.state.retryToken}>{this.props.children}</Fragment>
      );
    }

    const message = error.message.trim() || "Unexpected rendering error.";
    return (
      <div
        role="alert"
        data-studio-error-boundary="true"
        data-error-section={this.props.section}
        className={classNames(
          "rounded-lg border border-coral/40 bg-ink-2 p-4 text-left shadow-lg shadow-black/30 sm:p-5",
          this.props.className,
        )}
      >
        <p className="font-mono text-[10px] tracking-[0.2em] text-coral uppercase">
          Section error · {this.props.section}
        </p>
        <p className="mt-2 text-sm leading-6 font-medium text-paper">
          This section hit an unexpected rendering error. The rest of FitProof
          Studio stays usable.
        </p>
        <p
          data-error-message="true"
          className="mt-2 text-xs leading-5 break-words text-paper/60"
        >
          {message}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            data-retry-section="true"
            className="inline-flex h-8 items-center rounded-sm border border-acid/60 bg-acid/10 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Retry section
          </button>
          {this.props.onResetStudio ? (
            <button
              type="button"
              onClick={this.handleResetStudio}
              data-reset-studio-from-error="true"
              className="inline-flex h-8 items-center rounded-sm border border-paper/25 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/80 transition-colors hover:border-coral/60 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
            >
              Reset studio
            </button>
          ) : null}
          <span className="font-mono text-[9px] tracking-[0.12em] text-paper/35 uppercase">
            Renders in your browser · no data sent
          </span>
        </div>
      </div>
    );
  }
}
