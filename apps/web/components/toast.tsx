"use client";

import { useEffect } from "react";

/**
 * Slim bottom-center confirmation toast. Auto-dismisses after 2.2 s and
 * announces politely via role="status" / aria-live="polite".
 */
export function Toast({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (message === null) {
      return;
    }
    const timer = window.setTimeout(onDismiss, 2200);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  if (message === null) {
    return null;
  }

  return (
    <div
      data-toast="true"
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-16 z-50 flex justify-center px-4 lg:bottom-6"
    >
      <div className="toast-enter pointer-events-auto inline-flex max-w-md items-center gap-2 rounded-full border border-acid/35 bg-ink-2/95 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-paper shadow-2xl backdrop-blur">
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-acid" />
        <span className="min-w-0">{message}</span>
      </div>
    </div>
  );
}
