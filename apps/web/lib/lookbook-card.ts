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
