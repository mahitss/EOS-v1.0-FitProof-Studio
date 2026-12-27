// Client-side editorial "lookbook card" PNG exporter. Draws a 1200×630 card
// with the native Canvas 2D API using system font stacks only, then hands the
// blob to triggerBlobDownload (which revokes its temporary Object URL
// immediately after the click). No dependencies, no HTML parsing anywhere.

import { triggerBlobDownload } from "./download";
import { safeHttpUrl } from "./format";
import type { PreflightSavings } from "./history";
import { scoreTitleQuality } from "./title";

export const LOOKBOOK_CARD_WIDTH = 1200;
export const LOOKBOOK_CARD_HEIGHT = 630;

const IMAGE_TIMEOUT_MS = 6000;

const SERIF_STACK =
  '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';
const SANS_STACK =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO_STACK =
  'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';

const COLORS = {
  ink: "#0c0c0b",
  ink2: "#131311",
  paper: "#f2eee3",
  acid: "#d7ff45",
  amber: "#f5c04a",
  paperMuted: "rgba(242, 238, 227, 0.62)",
  paperFaint: "rgba(242, 238, 227, 0.38)",
  border: "rgba(242, 238, 227, 0.16)",
} as const;

export type LookbookSource = "demo" | "live" | "cache_hit";

export type LookbookImageStatus = "included" | "no-url" | "cors-blocked";

export type LookbookCardInput = {
  garmentTitle: string;
  isDemo: boolean;
  cacheHit: boolean;
  totalLatencyMs: number;
  preflightSavings: PreflightSavings | null;
  /** Epoch milliseconds for the completed run; falls back to export time. */
  timestamp: number;
  /** Live result image URL; ignored in demo mode. */
  resultImageUrl: string | null;
};

export type LookbookCardOutcome = {
  blob: Blob;
  filename: string;
  imageStatus: LookbookImageStatus;
  imageIncluded: boolean;
  /** Honest explanation when no image is embedded, otherwise null. */
  note: string | null;
};

const DEMO_NOTE = "Demo mode — no live AI image was generated.";
const NO_URL_NOTE = "No result image was attached to this run.";
const CORS_NOTE =
  "Result image omitted — host blocked cross-origin canvas export or the image failed to load.";

export const LOOKBOOK_SOURCE_LABELS: Record<LookbookSource, string> = {
  demo: "DEMO MODE",
  live: "LIVE",
  cache_hit: "CACHE HIT",
};

export function resolveLookbookSource(input: {
  isDemo: boolean;
  cacheHit: boolean;
}): LookbookSource {
  // Demo mode wins over cache hit: a cached demo result is still not a live
  // AI generation, so the badge must never imply otherwise.
  if (input.isDemo) {
    return "demo";
  }
  return input.cacheHit ? "cache_hit" : "live";
}

/**
 * Strips control characters, collapses whitespace and truncates to maxLength
 * Unicode code points. Canvas fillText never interprets HTML, and truncation
 * keeps arbitrarily long titles from spilling outside the card. The ellipsis
 * is included within maxLength.
 */
export function sanitizeCanvasText(raw: string, maxLength: number): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (maxLength <= 0) {
    return "";
  }
  const chars = Array.from(cleaned);
  if (chars.length <= maxLength) {
    return cleaned;
  }
  if (maxLength === 1) {
    return "…";
  }
  return `${chars.slice(0, maxLength - 1).join("").trimEnd()}…`;
}

function trimFixed(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.includes(".") ? fixed.replace(/\.?0+$/, "") : fixed;
}

export function formatLookbookLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return "n/a";
  }
  return `${Math.round(ms)} ms`;
}

export function formatLookbookSavings(
  savings: PreflightSavings | null,
): string {
  if (savings === null || savings.originalBytes <= 0) {
    return "n/a";
  }
  const savedBytes = Math.max(0, savings.savedBytes);
  const kb = trimFixed(savedBytes / 1024, 1);
  const percent = Math.round((savedBytes / savings.originalBytes) * 100);
  return `${kb} KB (${percent}%)`;
}

type TimestampParts = { date: string; time: string };

function timestampParts(timestamp: number): TimestampParts {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return { date: "n/a", time: "" };
  }
  try {
    const iso = new Date(timestamp).toISOString();
    return { date: iso.slice(0, 10), time: `${iso.slice(11, 16)} UTC` };
  } catch {
    return { date: "n/a", time: "" };
  }
}

function buildLookbookFilename(title: string, timestamp: number): string {
  const slug =
    sanitizeCanvasText(title, 80)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "try-on";
  const date = timestampParts(timestamp).date.replace(/[^0-9-]/g, "") || "card";
  return `fitproof-lookbook-${slug}-${date}.png`;
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const chars = Array.from(text);
  let result = "";
  for (const ch of chars) {
    const candidate = `${result}${ch}…`;
    if (ctx.measureText(candidate).width > maxWidth) {
      break;
    }
    result += ch;
  }
  return `${result.trimEnd()}…`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  raw: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const text = raw.trim();
  if (text.length === 0 || maxLines <= 0) {
    return [];
  }
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  let index = 0;
  while (index < words.length) {
    const word = words[index];
    const candidate = current.length > 0 ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      index += 1;
      continue;
    }
    if (current.length > 0) {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) {
        break;
      }
      continue;
    }
    lines.push(truncateToWidth(ctx, word, maxWidth));
    index += 1;
    if (lines.length >= maxLines) {
      break;
    }
  }
  if (lines.length < maxLines && current.length > 0) {
    lines.push(current);
  }
  if (lines.length === 0) {
    return [];
  }
  if (index < words.length) {
    const lastIndex = lines.length - 1;
    const lastLine = lines[lastIndex].replace(/…$/, "");
    lines[lastIndex] = truncateToWidth(ctx, `${lastLine}…`, maxWidth);
  }
  return lines.slice(0, maxLines);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  stroke: string | null,
): void {
  roundedRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke !== null) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawFittedValue(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  maxWidth: number,
  preferredSize: number,
  minSize: number,
): void {
  let size = preferredSize;
  while (size > minSize) {
    ctx.font = `600 ${size}px ${SANS_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) {
      break;
    }
    size -= 1;
  }
  ctx.font = `600 ${size}px ${SANS_STACK}`;
  ctx.fillText(truncateToWidth(ctx, text, maxWidth), x, baseline);
}

type LoadedImage =
  | { image: HTMLImageElement; status: "included" }
  | { image: null; status: "no-url" | "cors-blocked" };

async function loadExportableImage(
  url: string | null,
  isDemo: boolean,
): Promise<LoadedImage> {
  if (isDemo) {
    return { image: null, status: "no-url" };
  }
  if (url === null) {
    return { image: null, status: "no-url" };
  }
  const safeUrl = safeHttpUrl(url);
  if (safeUrl === null || typeof Image === "undefined") {
    return { image: null, status: "no-url" };
  }

  const image = new Image();
  // Anonymous CORS request: if the host does not allow CORS the load fails,
  // and we fall back to a text-and-metrics card instead of tainting the canvas.
  image.crossOrigin = "anonymous";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";

  const result = await new Promise<"loaded" | "cors-blocked">((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => finish("cors-blocked"), IMAGE_TIMEOUT_MS);
    function finish(next: "loaded" | "cors-blocked"): void {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(next);
    }
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        finish("loaded");
      } else {
        finish("cors-blocked");
      }
    };
    image.onerror = () => finish("cors-blocked");
    try {
      image.src = safeUrl;
    } catch {
      finish("cors-blocked");
    }
  });

  if (result === "loaded") {
    return { image, status: "included" };
  }
  return { image: null, status: "cors-blocked" };
}

function noteFor(isDemo: boolean, status: LookbookImageStatus): string | null {
  if (status === "included") {
    return null;
  }
  if (isDemo) {
    return DEMO_NOTE;
  }
  return status === "no-url" ? NO_URL_NOTE : CORS_NOTE;
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  input: LookbookCardInput,
  source: LookbookSource,
  image: HTMLImageElement | null,
  note: string | null,
): void {
  const width = LOOKBOOK_CARD_WIDTH;
  const height = LOOKBOOK_CARD_HEIGHT;
  const displayTitle =
    sanitizeCanvasText(input.garmentTitle, 160) || "Untitled try-on";
  const quality = scoreTitleQuality(displayTitle);
  const latencyLabel = formatLookbookLatency(input.totalLatencyMs);
  const savingsLabel = formatLookbookSavings(input.preflightSavings);
  const parts = timestampParts(input.timestamp);

  // Background and top accent rule.
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = COLORS.acid;
  ctx.fillRect(0, 0, width, 6);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Masthead.
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 40px ${SERIF_STACK}`;
  ctx.fillText("FitProof", 56, 76);
  const mastheadWidth = ctx.measureText("FitProof").width;
  ctx.fillStyle = COLORS.acid;
  ctx.font = `italic 600 40px ${SERIF_STACK}`;
  ctx.fillText("Studio", 56 + mastheadWidth + 10, 76);

  // Honest source badge: LIVE / DEMO MODE / CACHE HIT.
  const badgeLabel = LOOKBOOK_SOURCE_LABELS[source];
  const badgeFill =
    source === "demo" ? COLORS.amber : source === "live" ? COLORS.acid : COLORS.paper;
  ctx.font = `700 14px ${MONO_STACK}`;
  const badgeTextWidth = ctx.measureText(badgeLabel).width;
  const badgeWidth = Math.ceil(badgeTextWidth) + 36;
  const badgeHeight = 36;
  const badgeX = width - 56 - badgeWidth;
  const badgeY = 42;
  fillRoundedRect(
    ctx,
    badgeX,
    badgeY,
    badgeWidth,
    badgeHeight,
    badgeHeight / 2,
    badgeFill,
    null,
  );
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(badgeLabel, badgeX + 18, badgeY + 23);

  // Eyebrow.
  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 13px ${MONO_STACK}`;
  ctx.fillText("LOOKBOOK CARD · TRY-ON COMMERCE", 56, 120);

  // Garment title (sanitized and wrapped, max 3 lines).
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 46px ${SERIF_STACK}`;
  const titleLines = wrapCanvasText(ctx, displayTitle, 640, 3);
  let titleBaseline = 178;
  for (const line of titleLines) {
    ctx.fillText(line, 56, titleBaseline);
    titleBaseline += 54;
  }

  // Title Quality Score.
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 12px ${MONO_STACK}`;
  ctx.fillText("TITLE QUALITY SCORE", 56, 344);
  const qualityLabel = sanitizeCanvasText(
    `${quality.score}/100 · ${quality.label}`,
    80,
  );
  ctx.fillStyle = COLORS.acid;
  ctx.font = `600 28px ${SANS_STACK}`;
  ctx.fillText(truncateToWidth(ctx, qualityLabel, 640), 56, 384);

  // Metrics panel.
  fillRoundedRect(ctx, 56, 416, 656, 146, 10, COLORS.ink2, COLORS.border);
  const metricColumns: Array<{
    x: number;
    width: number;
    label: string;
    value: string;
    sub: string | null;
  }> = [
    {
      x: 82,
      width: 175,
      label: "TOTAL LATENCY",
      value: latencyLabel,
      sub: null,
    },
    {
      x: 282,
      width: 195,
      label: "PRE-FLIGHT SAVINGS",
      value: savingsLabel,
      sub: null,
    },
    {
      x: 500,
      width: 188,
      label: "COMPLETED · UTC",
      value: parts.date,
      sub: parts.time.length > 0 ? parts.time : null,
    },
  ];
  for (const column of metricColumns) {
    ctx.fillStyle = COLORS.paperMuted;
    ctx.font = `500 12px ${MONO_STACK}`;
    ctx.fillText(column.label, column.x, 448);
    ctx.fillStyle = COLORS.paper;
    drawFittedValue(ctx, column.value, column.x, 498, column.width, 28, 15);
    if (column.sub !== null) {
      ctx.fillStyle = COLORS.paperMuted;
      ctx.font = `500 13px ${MONO_STACK}`;
      ctx.fillText(truncateToWidth(ctx, column.sub, column.width), column.x, 526);
    }
  }

  // Right-hand visual panel: result image when CORS-safe, otherwise an honest
  // text-and-metrics placeholder.
  const px = 752;
  const py = 112;
  const pw = 392;
  const ph = 450;
  fillRoundedRect(ctx, px, py, pw, ph, 16, COLORS.ink2, COLORS.border);
  if (image !== null) {
    ctx.save();
    roundedRectPath(ctx, px, py, pw, ph, 16);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const scale = Math.max(pw / image.naturalWidth, ph / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    ctx.drawImage(
      image,
      px + (pw - drawWidth) / 2,
      py + (ph - drawHeight) / 2,
      drawWidth,
      drawHeight,
    );
    ctx.fillStyle = "rgba(12, 12, 11, 0.82)";
    ctx.fillRect(px + 1, py + ph - 42, pw - 2, 41);
    ctx.fillStyle = COLORS.paper;
    ctx.font = `500 11px ${MONO_STACK}`;
    ctx.textAlign = "left";
    ctx.fillText("AI-GENERATED PREVIEW · ILLUSTRATIVE ONLY", px + 16, py + ph - 17);
    ctx.restore();
    roundedRectPath(ctx, px, py, pw, ph, 16);
    ctx.strokeStyle = COLORS.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  } else {
    ctx.textAlign = "center";
    ctx.fillStyle = COLORS.acid;
    ctx.font = `600 78px ${SERIF_STACK}`;
    ctx.fillText("◐", px + pw / 2, py + 150);
    ctx.fillStyle = COLORS.paperMuted;
    ctx.font = `500 13px ${MONO_STACK}`;
    ctx.fillText("TEXT + METRICS CARD", px + pw / 2, py + 205);

    ctx.fillStyle = COLORS.paper;
    ctx.font = `400 17px ${SANS_STACK}`;
    const noteText = sanitizeCanvasText(
      note ?? "No result image is included on this card.",
      180,
    );
    const noteLines = wrapCanvasText(ctx, noteText, pw - 64, 5);
    let noteBaseline = py + 250;
    for (const line of noteLines) {
      ctx.fillText(line, px + pw / 2, noteBaseline);
      noteBaseline += 25;
    }
    ctx.fillStyle = COLORS.paperFaint;
    ctx.font = `500 11px ${MONO_STACK}`;
    ctx.fillText("1200 × 630 PNG · EXPORTED IN BROWSER", px + pw / 2, py + ph - 28);
    ctx.textAlign = "left";
  }

  // Footer.
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(56, 582);
  ctx.lineTo(width - 56, 582);
  ctx.stroke();

  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 12px ${MONO_STACK}`;
  ctx.textAlign = "left";
  ctx.fillText(
    "FitProof Studio · AI-generated previews are illustrative only",
    56,
    606,
  );
  const footerRight = "HACKTHEFASHION '26 · TRY-ON COMMERCE";
  const footerRightWidth = ctx.measureText(footerRight).width;
  ctx.fillText(footerRight, width - 56 - footerRightWidth, 606);
}

function createCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = LOOKBOOK_CARD_WIDTH;
  canvas.height = LOOKBOOK_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return null;
  }
  return { canvas, ctx };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob === null) {
          reject(new Error("The browser could not encode the lookbook card PNG."));
          return;
        }
        resolve(blob);
      }, "image/png");
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Canvas export failed."));
    }
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "The lookbook card could not be rendered.";
}

type CanvasAttempt =
  | { ok: true; blob: Blob }
  | { ok: false; error: string };

async function renderAttempt(
  input: LookbookCardInput,
  source: LookbookSource,
  image: HTMLImageElement | null,
  note: string | null,
): Promise<CanvasAttempt> {
  const surface = createCanvas();
  if (surface === null) {
    return {
      ok: false,
      error: "Canvas 2D is unavailable in this browser.",
    };
  }
  try {
    drawCard(surface.ctx, input, source, image, note);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  try {
    const blob = await canvasToPngBlob(surface.canvas);
    return { ok: true, blob };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

/**
 * Renders the lookbook card to a PNG Blob. When a cross-origin result image
 * cannot be drawn/exported without tainting the canvas, it transparently
 * re-renders a clean text-and-metrics card (never throwing SecurityError to
 * the caller for a CORS-blocked image).
 */
export async function renderLookbookCardBlob(
  input: LookbookCardInput,
): Promise<LookbookCardOutcome> {
  const source = resolveLookbookSource(input);
  const loaded = await loadExportableImage(input.resultImageUrl, input.isDemo);
  const filename = buildLookbookFilename(input.garmentTitle, input.timestamp);
  const note = noteFor(input.isDemo, loaded.status);

  const attempt = await renderAttempt(input, source, loaded.image, note);
  if (attempt.ok) {
    return {
      blob: attempt.blob,
      filename,
      imageStatus: loaded.status,
      imageIncluded: loaded.image !== null,
      note: loaded.image !== null ? null : note,
    };
  }

  // A tainted canvas (SecurityError on toBlob) only happens when an image was
  // drawn. Retry on a fresh canvas without the image so it still exports.
  if (loaded.image !== null) {
    const fallbackNote = CORS_NOTE;
    const fallback = await renderAttempt(input, source, null, fallbackNote);
    if (fallback.ok) {
      return {
        blob: fallback.blob,
        filename,
        imageStatus: "cors-blocked",
        imageIncluded: false,
        note: fallbackNote,
      };
    }
    throw new Error(fallback.error);
  }

  throw new Error(attempt.error);
}

/**
 * Renders and downloads the lookbook card PNG. triggerBlobDownload creates a
 * temporary Object URL, clicks the download link, and revokes the URL in a
 * finally block immediately after the click is dispatched.
 */
export async function saveLookbookCardPng(
  input: LookbookCardInput,
): Promise<LookbookCardOutcome> {
  const outcome = await renderLookbookCardBlob(input);
  triggerBlobDownload(outcome.blob, outcome.filename);
  return outcome;
}

// ---------------------------------------------------------------------------
// Contact sheet (1600×900) export
// ---------------------------------------------------------------------------

export const CONTACT_SHEET_WIDTH = 1600;
export const CONTACT_SHEET_HEIGHT = 900;

export type ContactSheetOutfit = {
  garmentTitle: string;
  qualityScore: number;
  qualityLabel: string;
  bestLatencyLabel: string;
  cacheHitCount: number;
  preflightSavingsLabel: string;
  source: LookbookSource;
  /** Live result image URL; ignored in demo mode. */
  resultImageUrl: string | null;
  isDemo: boolean;
  /** M035.1: marks the winning look with a Top Pick badge on the sheet. */
  isTopPick?: boolean;
  /** M035.1: optional 1-line fit note shown on the exported card. */
  fitNote?: string;
};

export type ContactSheetInput = {
  outfits: ContactSheetOutfit[];
  p50TotalMs: number | null;
  p95TotalMs: number | null;
  creditsSaved: number;
  /** Epoch milliseconds for the sheet; falls back to export time. */
  timestamp: number;
};

export type ContactSheetOutcome = {
  blob: Blob;
  filename: string;
  imageStatuses: LookbookImageStatus[];
  /** Honest explanation when no images could be embedded, otherwise null. */
  note: string | null;
};

function contactSheetTimestampParts(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "n/a";
  }
  try {
    const iso = new Date(timestamp).toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  } catch {
    return "n/a";
  }
}

type LoadedContactImage =
  | { image: HTMLImageElement; status: "included" }
  | { image: null; status: "no-url" | "cors-blocked" };

async function loadContactImage(
  url: string | null,
  isDemo: boolean,
): Promise<LoadedContactImage> {
  if (isDemo || url === null) {
    return { image: null, status: "no-url" };
  }
  const safeUrl = safeHttpUrl(url);
  if (safeUrl === null || typeof Image === "undefined") {
    return { image: null, status: "no-url" };
  }

  const image = new Image();
  image.crossOrigin = "anonymous";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";

  const result = await new Promise<"loaded" | "cors-blocked">((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => finish("cors-blocked"), IMAGE_TIMEOUT_MS);
    function finish(next: "loaded" | "cors-blocked"): void {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      resolve(next);
    }
    image.onload = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        finish("loaded");
      } else {
        finish("cors-blocked");
      }
    };
    image.onerror = () => finish("cors-blocked");
    try {
      image.src = safeUrl;
    } catch {
      finish("cors-blocked");
    }
  });

  if (result === "loaded") {
    return { image, status: "included" };
  }
  return { image: null, status: "cors-blocked" };
}

function drawContactSheet(
  ctx: CanvasRenderingContext2D,
  input: ContactSheetInput,
  images: readonly LoadedContactImage[],
): void {
  const width = CONTACT_SHEET_WIDTH;
  const height = CONTACT_SHEET_HEIGHT;

  // Background and top accent rule.
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = COLORS.acid;
  ctx.fillRect(0, 0, width, 6);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";

  // Masthead.
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 40px ${SERIF_STACK}`;
  ctx.fillText("FitProof", 56, 76);
  const mastheadWidth = ctx.measureText("FitProof").width;
  ctx.fillStyle = COLORS.acid;
  ctx.font = `italic 600 40px ${SERIF_STACK}`;
  ctx.fillText("Studio", 56 + mastheadWidth + 10, 76);

  // Session summary (top right).
  const p50Label = formatLookbookLatency(input.p50TotalMs ?? 0);
  const p95Label = formatLookbookLatency(input.p95TotalMs ?? 0);
  const summaryLabel = sanitizeCanvasText(
    `P50 ${p50Label}  ·  P95 ${p95Label}  ·  Credits saved ${input.creditsSaved}  ·  ${contactSheetTimestampParts(input.timestamp)}`,
    150,
  );
  const summaryWidth = ctx.measureText(summaryLabel).width;
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 12px ${MONO_STACK}`;
  ctx.fillText(summaryLabel, width - 56 - summaryWidth, 76);

  // Eyebrow.
  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 13px ${MONO_STACK}`;
  ctx.fillText("LOOKBOOK CONTACT SHEET · TRY-ON COMMERCE", 56, 116);

  // Session summary line beneath eyebrow.
  const outfitsLabel = sanitizeCanvasText(
    `${input.outfits.length} outfit${input.outfits.length === 1 ? "" : "s"} in contact sheet`,
    80,
  );
  ctx.fillStyle = COLORS.paper;
  ctx.font = `500 13px ${MONO_STACK}`;
  ctx.fillText(outfitsLabel, 56, 148);

  // Outfit grid: up to 6 outfits, 3 columns × 2 rows.
  const cardWidth = 432;
  const cardHeight = 296;
  const gapX = 24;
  const gapY = 24;
  const startX = 56;
  const startY = 176;

  const visible = input.outfits.slice(0, 6);
  visible.forEach((outfit, index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const cardX = startX + col * (cardWidth + gapX);
    const cardY = startY + row * (cardHeight + gapY);
    drawContactOutfit(
      ctx,
      cardX,
      cardY,
      cardWidth,
      cardHeight,
      outfit,
      images[index],
    );
  });

  // Footer.
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(56, height - 56);
  ctx.lineTo(width - 56, height - 56);
  ctx.stroke();

  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 12px ${MONO_STACK}`;
  ctx.textAlign = "left";
  ctx.fillText(
    "FitProof Studio · AI-generated previews are illustrative only",
    56,
    height - 30,
  );
  const footerRight = "HACKTHEFASHION '26 · TRY-ON COMMERCE";
  const footerRightWidth = ctx.measureText(footerRight).width;
  ctx.fillText(footerRight, width - 56 - footerRightWidth, height - 30);
}

function drawContactOutfit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  outfit: ContactSheetOutfit,
  loaded: LoadedContactImage,
): void {
  // Card background (subtle acid outline for the Top Pick).
  fillRoundedRect(
    ctx,
    x,
    y,
    width,
    height,
    12,
    COLORS.ink2,
    outfit.isTopPick === true ? COLORS.acid : COLORS.border,
  );

  // Thumbnail area (left).
  const thumbSize = 112;
  const thumbX = x + 16;
  const thumbY = y + 16;
  fillRoundedRect(ctx, thumbX, thumbY, thumbSize, thumbSize, 8, COLORS.ink, null);
  if (loaded.image !== null) {
    ctx.save();
    roundedRectPath(ctx, thumbX, thumbY, thumbSize, thumbSize, 8);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.image, thumbX, thumbY, thumbSize, thumbSize);
    ctx.restore();
    ctx.fillStyle = COLORS.paperFaint;
    ctx.font = `500 11px ${MONO_STACK}`;
    ctx.textAlign = "left";
    ctx.fillText("PREVIEW", thumbX + 8, thumbY + thumbSize - 10);
  } else {
    // Honest placeholder when the image cannot be embedded.
    ctx.fillStyle = COLORS.acid;
    ctx.font = `600 64px ${SERIF_STACK}`;
    ctx.textAlign = "center";
    ctx.fillText("◐", thumbX + thumbSize / 2, thumbY + thumbSize / 2 + 22);
    ctx.fillStyle = COLORS.paperMuted;
    ctx.font = `500 11px ${MONO_STACK}`;
    const note =
      outfit.isDemo || loaded.status === "no-url"
        ? loaded.status === "no-url"
          ? "No image"
          : "Demo mode — no image"
        : "CORS blocked";
    ctx.fillText(
      sanitizeCanvasText(note, 26),
      thumbX + thumbSize / 2,
      thumbY + thumbSize / 2 + 60,
    );
    ctx.textAlign = "left";
  }

  // Metrics column (right of thumbnail).
  const mx = thumbX + thumbSize + 16;
  const mw = width - 16 - thumbSize - 16 - 16;

  // Garment title.
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 17px ${SERIF_STACK}`;
  ctx.fillText(
    sanitizeCanvasText(outfit.garmentTitle, 44),
    mx,
    y + 34,
  );

  // Honest source badge.
  const badgeLabel = LOOKBOOK_SOURCE_LABELS[outfit.source];
  const badgeFill =
    outfit.source === "demo"
      ? COLORS.amber
      : outfit.source === "live"
        ? COLORS.acid
        : COLORS.paper;
  ctx.font = `700 11px ${MONO_STACK}`;
  const badgeTextWidth = ctx.measureText(badgeLabel).width;
  const badgeWidth = Math.ceil(badgeTextWidth) + 22;
  const badgeHeight = 22;
  fillRoundedRect(
    ctx,
    mx,
    y + 50,
    badgeWidth,
    badgeHeight,
    badgeHeight / 2,
    badgeFill,
    null,
  );
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(badgeLabel, mx + 11, y + 50 + 15);

  // Top Pick badge beside the source badge.
  if (outfit.isTopPick === true) {
    const topPickText = "♛ TOP PICK";
    const topPickWidth = Math.ceil(ctx.measureText(topPickText).width) + 20;
    const topPickX = mx + badgeWidth + 8;
    if (topPickX + topPickWidth <= x + width - 16) {
      fillRoundedRect(
        ctx,
        topPickX,
        y + 50,
        topPickWidth,
        badgeHeight,
        badgeHeight / 2,
        COLORS.acid,
        null,
      );
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(topPickText, topPickX + 10, y + 50 + 15);
    }
  }

  // Optional fit note (right side of the metrics column, no overlap).
  if (outfit.fitNote !== undefined && outfit.fitNote.trim().length > 0) {
    ctx.fillStyle = COLORS.acid;
    ctx.font = `500 11px ${MONO_STACK}`;
    ctx.fillText(
      sanitizeCanvasText(`FIT: ${outfit.fitNote.trim()}`, 24),
      mx + mw / 2,
      y + 82,
    );
  }

  // Title Quality Score.
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 11px ${MONO_STACK}`;
  ctx.fillText("TITLE QUALITY", mx, y + 82);
  const qualityLabel = sanitizeCanvasText(`${outfit.qualityScore}/100`, 14);
  ctx.fillStyle = COLORS.acid;
  ctx.font = `600 15px ${SANS_STACK}`;
  ctx.fillText(qualityLabel, mx, y + 102);

  // Best latency.
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 11px ${MONO_STACK}`;
  ctx.fillText("BEST LATENCY", mx, y + 126);
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 14px ${MONO_STACK}`;
  ctx.fillText(outfit.bestLatencyLabel, mx, y + 146);

  // Pre-flight savings.
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 11px ${MONO_STACK}`;
  ctx.fillText("PRE-FLIGHT SAVED", mx + mw / 2, y + 126);
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 14px ${MONO_STACK}`;
  ctx.fillText(outfit.preflightSavingsLabel, mx + mw / 2, y + 146);

  // Cache hits.
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 11px ${MONO_STACK}`;
  ctx.fillText("CACHE HITS", mx + mw - 64, y + 126);
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 14px ${MONO_STACK}`;
  ctx.fillText(String(outfit.cacheHitCount), mx + mw - 64, y + 146);
}

function contactSheetFilename(timestamp: number): string {
  const date = contactSheetTimestampParts(timestamp)
    .replace(/[^0-9-]/g, "")
    .slice(0, 10) || "card";
  return `fitproof-contact-sheet-${date}.png`;
}

function contactSheetToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob === null) {
          reject(
            new Error(
              "The browser could not encode the lookbook contact sheet PNG.",
            ),
          );
          return;
        }
        resolve(blob);
      }, "image/png");
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Contact sheet export failed."));
    }
  });
}

async function renderContactSheetAttempt(
  input: ContactSheetInput,
  images: readonly LoadedContactImage[],
): Promise<{ ok: true; blob: Blob } | { ok: false; error: string }> {
  if (typeof document === "undefined") {
    return { ok: false, error: "Canvas 2D is unavailable in this browser." };
  }
  const canvas = document.createElement("canvas");
  canvas.width = CONTACT_SHEET_WIDTH;
  canvas.height = CONTACT_SHEET_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return { ok: false, error: "Canvas 2D is unavailable in this browser." };
  }
  try {
    drawContactSheet(ctx, input, images);
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
  try {
    const blob = await contactSheetToPngBlob(canvas);
    return { ok: true, blob };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

/**
 * Renders the contact sheet to a PNG Blob listing up to 6 grouped outfits.
 * Thumbnails are embedded only when CORS allows taint-free canvas export
 * (crossOrigin="anonymous"); otherwise each outfit renders clean typography +
 * metrics and the canvas is never tainted, so no SecurityError surfaces to the
 * caller.
 */
export async function renderContactSheetBlob(
  input: ContactSheetInput,
): Promise<ContactSheetOutcome> {
  const visible = input.outfits.slice(0, 6);
  const loaded = await Promise.all(
    visible.map((outfit) =>
      loadContactImage(outfit.resultImageUrl, outfit.isDemo),
    ),
  );
  const filename = contactSheetFilename(input.timestamp);

  const attempt = await renderContactSheetAttempt(input, loaded);
  if (attempt.ok) {
    const anyCorsBlocked = loaded.some((img) => img.status === "cors-blocked");
    const anyNoUrl = loaded.some((img) => img.status === "no-url");
    return {
      blob: attempt.blob,
      filename,
      imageStatuses: loaded.map((img) => img.status),
      note: anyCorsBlocked || anyNoUrl
        ? "Some result images could not be embedded (CORS blocked or missing) and are shown as typography only."
        : null,
    };
  }
  throw new Error(attempt.error);
}

/**
 * Renders and downloads the contact sheet PNG. triggerBlobDownload creates a
 * temporary Object URL, clicks the download link, and revokes the URL in a
 * finally block immediately after the click is dispatched.
 */
export async function saveContactSheetPng(
  input: ContactSheetInput,
): Promise<ContactSheetOutcome> {
  // Stamp the real export time here (a lib module, not a render phase) so the
  // filename reflects when the card was actually saved.
  const stampedInput: ContactSheetInput = {
    ...input,
    timestamp: input.timestamp || Date.now(),
  };
  const outcome = await renderContactSheetBlob(stampedInput);
  triggerBlobDownload(outcome.blob, outcome.filename);
  return outcome;
}

// ============================================================================
// Shareable 1:1 Decision Card PNG (M036.1)
// ============================================================================

export const DECISION_CARD_WIDTH = 1080;
export const DECISION_CARD_HEIGHT = 1080;

export type DecisionCardLook = {
  garmentTitle: string;
  totalLatencyMs: number;
  cacheHit: boolean;
  creditsUsed: number;
  fitNote?: string;
  isWinner: boolean;
};

export type DecisionCardInput = {
  /** 2–3 pinned looks, winner flagged via isWinner. */
  looks: DecisionCardLook[];
  /** True when any pinned run was demo mode; labels the card DEMO PREVIEW. */
  isDemo: boolean;
  /** Credits saved by cache hits (0 credits each). */
  creditsSaved: number;
  /** Epoch milliseconds for the card; falls back to export time. */
  timestamp: number;
};

export type DecisionCardOutcome = { blob: Blob; filename: string };

function decisionCardFilename(timestamp: number): string {
  return `fitproof-decision-${timestamp}.png`;
}

function drawDecisionCard(ctx: CanvasRenderingContext2D, input: DecisionCardInput): void {
  const W = DECISION_CARD_WIDTH;
  const H = DECISION_CARD_HEIGHT;
  const pad = 72;

  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, W, H);

  // Subtle frame.
  fillRoundedRect(ctx, 28, 28, W - 56, H - 56, 22, COLORS.ink2, COLORS.border);

  // Brand header.
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.paper;
  ctx.font = `600 44px ${SERIF_STACK}`;
  ctx.fillText("FitProof", pad, 116);
  ctx.fillStyle = COLORS.acid;
  ctx.font = `italic 600 44px ${SERIF_STACK}`;
  ctx.fillText("Studio", pad + 200, 116);

  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 15px ${MONO_STACK}`;
  ctx.fillText("TRY-ON DECISION  ·  HACKTHEFASHION '26", pad, 152);

  // Honest mode badge (top right).
  const modeLabel = input.isDemo ? "DEMO PREVIEW" : "LIVE PREVIEW";
  const modeFill = input.isDemo ? COLORS.amber : COLORS.acid;
  ctx.font = `700 15px ${MONO_STACK}`;
  const modeWidth = Math.ceil(ctx.measureText(modeLabel).width) + 34;
  fillRoundedRect(
    ctx,
    W - pad - modeWidth,
    92,
    modeWidth,
    36,
    18,
    modeFill,
    null,
  );
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(modeLabel, W - pad - modeWidth + 17, 116);

  // Divider.
  ctx.fillStyle = COLORS.border;
  ctx.fillRect(pad, 190, W - pad * 2, 1);

  const winner =
    input.looks.find((look) => look.isWinner) ?? input.looks[0];
  const runners = input.looks.filter((look) => look !== winner);

  if (winner !== undefined) {
    // Top pick badge.
    const badgeText = "♛ TOP PICK";
    ctx.font = `700 16px ${MONO_STACK}`;
    const badgeWidth = Math.ceil(ctx.measureText(badgeText).width) + 30;
    fillRoundedRect(ctx, pad, 232, badgeWidth, 38, 19, COLORS.acid, null);
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(badgeText, pad + 15, 258);

    // Winning garment name (wrapped to at most 2 lines).
    ctx.fillStyle = COLORS.paper;
    ctx.font = `600 54px ${SERIF_STACK}`;
    const winnerLines = wrapCanvasText(
      ctx,
      sanitizeCanvasText(winner.garmentTitle, 90),
      W - pad * 2,
      2,
    );
    winnerLines.forEach((line, index) => {
      ctx.fillText(line, pad, 348 + index * 62);
    });

    const statsY = 348 + winnerLines.length * 62 + 14;
    ctx.fillStyle = COLORS.paperMuted;
    ctx.font = `500 17px ${MONO_STACK}`;
    ctx.fillText(
      sanitizeCanvasText(
        `${Math.round(winner.totalLatencyMs)}ms  ·  ${winner.cacheHit ? "CACHE HIT (0 credits)" : `CACHE MISS (${winner.creditsUsed} credit)`}`,
        60,
      ),
      pad,
      statsY,
    );

    if (winner.fitNote !== undefined && winner.fitNote.trim().length > 0) {
      const noteY = statsY + 46;
      const noteText = `FIT: ${winner.fitNote.trim()}`;
      ctx.font = `500 17px ${MONO_STACK}`;
      const noteWidth = Math.ceil(ctx.measureText(noteText).width) + 28;
      fillRoundedRect(
        ctx,
        pad,
        noteY - 24,
        Math.min(noteWidth, W - pad * 2),
        36,
        8,
        "rgba(215, 255, 69, 0.12)",
        COLORS.acid,
      );
      ctx.fillStyle = COLORS.acid;
      ctx.fillText(
        sanitizeCanvasText(noteText, 44),
        pad + 14,
        noteY,
      );
    }
  }

  // Runner-up list.
  const listTop = 590;
  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 14px ${MONO_STACK}`;
  ctx.fillText("RUNNERS-UP", pad, listTop);
  ctx.fillStyle = COLORS.border;
  ctx.fillRect(pad, listTop + 18, W - pad * 2, 1);

  runners.slice(0, 2).forEach((look, index) => {
    const y = listTop + 68 + index * 82;
    ctx.fillStyle = COLORS.paper;
    ctx.font = `600 24px ${SERIF_STACK}`;
    ctx.fillText(
      sanitizeCanvasText(`${index + 1}. ${look.garmentTitle}`, 56),
      pad,
      y,
    );
    ctx.fillStyle = COLORS.paperMuted;
    ctx.font = `500 14px ${MONO_STACK}`;
    const detail =
      `${Math.round(look.totalLatencyMs)}ms · ${look.cacheHit ? "HIT (0 credits)" : `MISS (${look.creditsUsed} credit)`}` +
      (look.fitNote !== undefined && look.fitNote.trim().length > 0
        ? ` · ${look.fitNote.trim()}`
        : "");
    ctx.fillText(sanitizeCanvasText(detail, 74), pad, y + 30);
  });

  // Honest telemetry receipt footer.
  const footerY = H - 168;
  ctx.fillStyle = COLORS.border;
  ctx.fillRect(pad, footerY, W - pad * 2, 1);
  ctx.fillStyle = COLORS.paperMuted;
  ctx.font = `500 15px ${MONO_STACK}`;
  ctx.fillText("RECEIPT", pad, footerY + 38);
  ctx.fillStyle = COLORS.paper;
  const winnerCache = winner?.cacheHit ? "HIT" : "MISS";
  const winnerLatency = Math.round(winner?.totalLatencyMs ?? 0);
  ctx.fillText(
    `Cache: ${winnerCache} · Latency: ${winnerLatency}ms · Credits saved: ${input.creditsSaved} · ${input.isDemo ? "DEMO PREVIEW" : "LIVE"}`,
    pad,
    footerY + 76,
  );
  ctx.fillStyle = COLORS.paperFaint;
  ctx.font = `500 13px ${MONO_STACK}`;
  ctx.fillText(
    input.isDemo
      ? "Demo mode — no live AI image was generated or claimed."
      : "AI-generated preview — illustrative only.",
    pad,
    footerY + 110,
  );
}

function decisionCardToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob === null) {
          reject(new Error("The browser could not encode the decision card PNG."));
          return;
        }
        resolve(blob);
      }, "image/png");
    } catch (error) {
      reject(error instanceof Error ? error : new Error("Decision card export failed."));
    }
  });
}

/**
 * Renders the 1080×1080 editorial decision card PNG without downloading.
 * Canvas-only typography + metrics: no external images, zero taint risk.
 */
export async function renderDecisionCardBlob(
  input: DecisionCardInput,
): Promise<DecisionCardOutcome> {
  const stamped: DecisionCardInput = {
    ...input,
    timestamp: input.timestamp || Date.now(),
  };
  if (typeof document === "undefined") {
    throw new Error("Canvas 2D is unavailable in this browser.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = DECISION_CARD_WIDTH;
  canvas.height = DECISION_CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("Canvas 2D is unavailable in this browser.");
  }
  drawDecisionCard(ctx, stamped);
  const blob = await decisionCardToPngBlob(canvas);
  return { blob, filename: decisionCardFilename(stamped.timestamp) };
}

/**
 * Renders and downloads the 1080×1080 editorial decision card PNG.
 */
export async function saveDecisionCardPng(
  input: DecisionCardInput,
): Promise<DecisionCardOutcome> {
  const outcome = await renderDecisionCardBlob(input);
  triggerBlobDownload(outcome.blob, outcome.filename);
  return outcome;
}
