"use client";

/** Calm, minimal editorial empty state with one icon, one sentence, one CTA. */
export function EditorialEmptyState({
  variant,
  sentence,
  ctaLabel,
  onCta,
  testId,
}: {
  variant: "lookbook" | "history";
  sentence: string;
  ctaLabel: string;
  onCta: () => void;
  testId?: string;
}) {
  return (
    <div
      data-editorial-empty={testId ?? variant}
      className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-paper/15 bg-paper/[0.02] px-6 py-10 text-center"
    >
      <span
        aria-hidden="true"
        className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-paper/15 bg-ink font-display text-lg text-paper/45"
      >
        {variant === "lookbook" ? "◫" : "◷"}
      </span>
      <p className="max-w-sm text-sm leading-6 text-paper/55">{sentence}</p>
      <button
        type="button"
        onClick={onCta}
        data-empty-state-cta={testId ?? variant}
        className="inline-flex h-8 items-center rounded-sm border border-acid/45 bg-acid/[0.06] px-3 font-mono text-[10px] uppercase tracking-[0.14em] text-acid transition-colors hover:bg-acid hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid"
      >
        {ctaLabel}
      </button>
    </div>
  );
}
