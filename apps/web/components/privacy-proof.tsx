import { classNames } from "@/lib/format";

type PrivacyProofProps = {
  /** True once the person photo has passed optimizeImage in the browser. */
  personOptimized: boolean;
  /** True once the garment photo has passed optimizeImage in the browser. */
  garmentOptimized: boolean;
  className?: string;
};

type ProofRow = {
  key: "exif" | "retention" | "network-key";
  label: string;
  value: string;
  detail: string;
  tone: "ok" | "idle";
};

/**
 * Compact, zero-dependency client-side privacy proof strip rendered inside
 * the Inputs panel. Every row reports only what actually happened in this
 * browser for the current inputs — no claims about server internals beyond
 * the fact that the provider key is read server-side only.
 */
export function PrivacyProof({
  personOptimized,
  garmentOptimized,
  className,
}: PrivacyProofProps) {
  const optimizedCount = (personOptimized ? 1 : 0) + (garmentOptimized ? 1 : 0);
  const bothOptimized = personOptimized && garmentOptimized;
  const rows: ProofRow[] = [
    {
      key: "exif",
      label: "EXIF metadata",
      value: bothOptimized ? "Stripped locally" : "Pending upload",
      detail: bothOptimized
        ? "Both photos re-encoded through a browser canvas before any network request."
        : `${optimizedCount} of 2 photos optimized in your browser — EXIF/GPS is stripped as each image passes pre-flight.`,
      tone: bothOptimized ? "ok" : "idle",
    },
    {
      key: "retention",
      label: "Browser retention",
      value: "In-memory only (never written to localStorage)",
      detail:
        "Photo blobs and object URLs live in memory for this tab only; run history stores numeric metadata, never image bytes.",
      tone: "ok",
    },
    {
      key: "network-key",
      label: "Network key",
      value: "API key stays on server (never bundled in apps/web)",
      detail:
        "The browser calls the FitProof API only; the upstream provider key is read server-side and never shipped to the client.",
      tone: "ok",
    },
  ];

  return (
    <section
      aria-label="Client-side privacy proof"
      data-privacy-proof="true"
      className={classNames(
        "rounded-md border border-paper/10 bg-ink/60 px-3 py-3",
        className,
      )}
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
        Client-side privacy proof
      </p>
      <ul className="mt-2 space-y-2">
        {rows.map((row) => (
          <li
            key={row.key}
            data-privacy-item={row.key}
            data-privacy-state={row.tone}
            className="flex items-start gap-2"
          >
            <span
              aria-hidden="true"
              className={classNames(
                "mt-[6px] inline-block h-1.5 w-1.5 shrink-0 rounded-full",
                row.tone === "ok" ? "bg-acid" : "bg-paper/30",
              )}
            />
            <span className="min-w-0 break-words text-xs leading-5">
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper/40">
                {row.label}:{" "}
              </span>
              <span
                className={classNames(
                  "font-medium",
                  row.tone === "ok" ? "text-paper/80" : "text-paper/60",
                )}
              >
                {row.value}
              </span>
              <span className="block text-[11px] leading-4 text-paper/40">
                {row.detail}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
