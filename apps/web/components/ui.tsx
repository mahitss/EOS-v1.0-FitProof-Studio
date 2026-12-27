import type { ReactNode } from "react";
import { classNames } from "@/lib/format";

export type BadgeTone = "neutral" | "acid" | "amber" | "coral" | "outline";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "border-paper/15 bg-paper/[0.06] text-paper/75",
  acid: "border-acid/45 bg-acid/10 text-acid",
  amber: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  coral: "border-coral/45 bg-coral/10 text-coral",
  outline: "border-paper/20 bg-transparent text-paper/65",
};

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={classNames(
        "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em]",
        BADGE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={classNames(
        "overflow-hidden rounded-lg border border-paper/[0.09] bg-ink-2",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PanelHeading({
  index,
  title,
  description,
  action,
  compact = false,
}: {
  index: string;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={classNames(
        "flex flex-wrap items-start justify-between gap-3 border-b border-paper/[0.07]",
        compact ? "px-4 py-2" : "px-5 py-4 sm:px-6",
      )}
    >
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-paper/40">
          {index}
        </p>
        <h2
          className={classNames(
            "font-display leading-tight text-paper",
            compact ? "mt-0.5 text-lg" : "mt-1 text-xl sm:text-2xl",
          )}
        >
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 max-w-prose text-sm leading-6 text-paper/55">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function StatCell({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="min-w-0 bg-ink-2 px-4 py-3">
      <dt className="break-words font-mono text-[10px] uppercase tracking-[0.18em] text-paper/40">
        {label}
      </dt>
      <dd className="mt-1 break-words font-display text-xl leading-tight text-paper [overflow-wrap:anywhere] sm:text-2xl">
        {value}
      </dd>
      {sub ? (
        <dd className="mt-1 break-words font-mono text-[10px] leading-4 text-paper/40">
          {sub}
        </dd>
      ) : null}
    </div>
  );
}
