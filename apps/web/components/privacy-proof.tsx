import { classNames, formatBytes } from "@/lib/format";
import type { PreflightResult } from "@/lib/preflight";

type PrivacyProofProps = {
  /** True once the person photo has passed optimizeImage in the browser. */
  personOptimized: boolean;
  /** True once the garment photo has passed optimizeImage in the browser. */
  garmentOptimized: boolean;
  /** Pre-flight metadata for the person photo, when available. */
  person?: PreflightResult | null;
  /** Pre-flight metadata for the garment photo, when available. */
  garment?: PreflightResult | null;
  className?: string;
};

type ProofRow = {
  key: "exif" | "retention" | "network-key";
  label: string;
  value: string;
  detail: string;
  tone: "ok" | "idle";
};

type PreflightSummary = {
  originalBytes: number;
  optimizedBytes: number;
  /** Signed bytes saved: positive means smaller, negative means re-encoded grew. */
  savedBytes: number;
  /** Signed percentage saved, rounded to the nearest whole percent. */
  savedPercent: number;
  sizeLabel: string;
  metaLabel: string;
  hasMetadata: boolean;
  /** True when the original bytes were kept because nothing needed stripping. */
  keptOriginal: boolean;
  /** MIME type that will actually be uploaded. */
  outputType: string;
};

type InspectorInput = {
  key: "person" | "garment";
  label: string;
  ready: boolean;
  summary: PreflightSummary | null;
};

function formatImageFormat(type: string): string {
  if (type === "image/png") {
    return "PNG";
  }
  if (type === "image/jpeg") {
    return "JPEG";
  }
  const stripped = type.replace(/^image\//, "").toUpperCase();
  return stripped.length > 0 ? stripped : "Unknown";
}

/**
 * Summarizes real optimizeImage output. Returns null when the pre-flight
 * result is absent or its byte metadata is unusable so the UI can fall back
 * to the plain "Stripped locally" status instead of inventing numbers.
 */
function summarizePreflight(
  result: PreflightResult | null,
): PreflightSummary | null {
  if (result === null) {
    return null;
  }
  const { originalBytes, optimizedBytes } = result;
  if (
    !Number.isFinite(originalBytes) ||
    !Number.isFinite(optimizedBytes) ||
    originalBytes <= 0 ||
    optimizedBytes <= 0
  ) {
    return null;
  }
  const savedBytes = originalBytes - optimizedBytes;
  const savedPercent = Math.round((savedBytes / originalBytes) * 100);
  const keptOriginal = result.keptOriginal === true;
  const sizeLabel =
    keptOriginal && savedBytes === 0
      ? `${formatBytes(originalBytes)} → ${formatBytes(optimizedBytes)} · 0% saved (original kept)`
      : savedBytes >= 0
        ? `${formatBytes(originalBytes)} → ${formatBytes(optimizedBytes)} · ${savedPercent}% saved`
        : `${formatBytes(originalBytes)} → ${formatBytes(optimizedBytes)} · ${savedPercent}% saved (re-encoded larger)`;

  const hasDimensions =
    Number.isFinite(result.width) &&
    result.width > 0 &&
    Number.isFinite(result.height) &&
    result.height > 0;
  const hasOriginalDimensions =
    Number.isFinite(result.originalWidth) &&
    result.originalWidth > 0 &&
    Number.isFinite(result.originalHeight) &&
    result.originalHeight > 0;
  let dimensionLabel: string | null = null;
  if (hasDimensions) {
    dimensionLabel =
      result.resized && hasOriginalDimensions
        ? `${result.originalWidth}×${result.originalHeight} → ${result.width}×${result.height} px`
        : `${result.width}×${result.height} px`;
  }

  const hasFormats =
    typeof result.sourceType === "string" &&
    result.sourceType.length > 0 &&
    typeof result.outputType === "string" &&
    result.outputType.length > 0;
  let formatLabel: string | null = null;
  if (hasFormats) {
    const source = formatImageFormat(result.sourceType);
    const output = formatImageFormat(result.outputType);
    formatLabel = source === output ? output : `${source} → ${output}`;
  }

  const metaParts = [dimensionLabel, formatLabel].filter(
    (part): part is string => part !== null,
  );
  const hasMetadata = metaParts.length > 0;
  return {
    originalBytes,
    optimizedBytes,
    savedBytes,
    savedPercent,
    sizeLabel,
    metaLabel: hasMetadata ? metaParts.join(" · ") : "Stripped locally",
    hasMetadata,
    keptOriginal,
    outputType: result.outputType,
  };
}

/**
 * Compact, zero-dependency client-side privacy proof strip rendered inside
 * the Inputs panel. Every row reports only what actually happened in this
 * browser for the current inputs — no claims about server internals beyond
 * the fact that the provider key is read server-side only.
 */
export function PrivacyProof({
  personOptimized,
  garmentOptimized,
  person = null,
  garment = null,
  className,
}: PrivacyProofProps) {
  const optimizedCount = (personOptimized ? 1 : 0) + (garmentOptimized ? 1 : 0);
  const bothOptimized = personOptimized && garmentOptimized;
  const inspectorInputs: InspectorInput[] = [
    {
      key: "person",
      label: "Person photo",
      ready: personOptimized || person !== null,
      summary: summarizePreflight(person),
    },
    {
      key: "garment",
      label: "Garment photo",
      ready: garmentOptimized || garment !== null,
      summary: summarizePreflight(garment),
    },
  ];
  const keptOriginalCount = inspectorInputs.filter(
    (input) => input.summary?.keptOriginal === true,
  ).length;
  let exifDetail: string;
  if (!bothOptimized) {
    exifDetail = `${optimizedCount} of 2 photos optimized in your browser — EXIF/GPS is stripped as each image passes pre-flight.`;
  } else if (keptOriginalCount === 2) {
    exifDetail =
      "Both photos are already small, within bounds and metadata-free — original bytes kept as-is before upload.";
  } else if (keptOriginalCount === 1) {
    exifDetail =
      "One photo was already metadata-free and kept as-is; the other was re-encoded through a browser canvas before any network request.";
  } else {
    exifDetail =
      "Both photos re-encoded through a browser canvas before any network request.";
  }
  const rows: ProofRow[] = [
    {
      key: "exif",
      label: "EXIF metadata",
      value: !bothOptimized
        ? "Pending upload"
        : keptOriginalCount === 2
          ? "Verified metadata-free"
          : "Stripped locally",
      detail: exifDetail,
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

      <div
        role="group"
        aria-label="Pre-flight dimension and savings inspector"
        data-preflight-inspector="true"
        className="mt-3 border-t border-paper/10 pt-3"
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45">
          Pre-flight dimension &amp; savings inspector
        </p>
        <ul className="mt-2 space-y-2">
          {inspectorInputs.map((input) => (
            <li
              key={input.key}
              data-preflight-input={input.key}
              data-preflight-state={
                input.summary !== null
                  ? "ready"
                  : input.ready
                    ? "stripped"
                    : "pending"
              }
              data-original-bytes={input.summary?.originalBytes}
              data-optimized-bytes={input.summary?.optimizedBytes}
              data-saved-bytes={input.summary?.savedBytes}
              data-saved-percent={input.summary?.savedPercent}
              data-has-metadata={input.summary?.hasMetadata}
              data-kept-original={input.summary?.keptOriginal}
              data-output-type={input.summary?.outputType}
              className="min-w-0 break-words text-xs leading-5 [overflow-wrap:anywhere]"
            >
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper/40">
                {input.label}:{" "}
              </span>
              {input.summary !== null ? (
                <>
                  <span className="font-medium text-paper/80">
                    {input.summary.sizeLabel}
                  </span>
                  <span className="block font-mono text-[10px] leading-4 text-paper/40">
                    {input.summary.metaLabel}
                  </span>
                </>
              ) : input.ready ? (
                <span className="font-medium text-paper/70">
                  Stripped locally
                </span>
              ) : (
                <span className="text-paper/45">Pending pre-flight</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
