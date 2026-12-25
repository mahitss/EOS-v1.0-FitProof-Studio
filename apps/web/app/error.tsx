"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * Route-level error fallback for errors that escape the in-page Studio Error
 * Boundaries (for example a failed client chunk load). Keeps the page usable
 * with an accessible inline alert instead of a blank screen.
 */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[fitproof-route-error]", error);
  }, [error]);

  const message =
    error.message.trim() || "An unexpected error interrupted this page.";

  return (
    <main
      role="alert"
      data-route-error-boundary="true"
      className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-16"
    >
      <div className="rounded-lg border border-coral/40 bg-ink-2 p-5 shadow-2xl shadow-black/50 sm:p-6">
        <p className="font-mono text-[10px] tracking-[0.2em] text-coral uppercase">
          FitProof Studio · Page error
        </p>
        <h1 className="mt-2 font-display text-3xl leading-tight text-paper">
          This page hit an unexpected error.
        </h1>
        <p className="mt-3 text-sm leading-6 text-paper/65">
          Your photos and run history stay in this browser. Try rendering the
          page again, reload it, or return to the studio.
        </p>
        <p
          data-error-message="true"
          className="mt-3 text-xs leading-5 break-words text-paper/50"
        >
          {message}
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={reset}
            data-retry-route="true"
            className="inline-flex h-9 items-center rounded-sm bg-acid px-4 font-mono text-[10px] font-semibold tracking-[0.16em] text-ink uppercase transition-colors hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            data-reload-route="true"
            className="inline-flex h-9 items-center rounded-sm border border-paper/25 px-4 font-mono text-[10px] tracking-[0.16em] text-paper/80 uppercase transition-colors hover:border-acid hover:text-acid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Reload page
          </button>
          <Link
            href="/"
            className="font-mono text-[10px] tracking-[0.16em] text-acid uppercase underline underline-offset-4 transition-colors hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
          >
            Back to studio
          </Link>
        </div>
      </div>
    </main>
  );
}
