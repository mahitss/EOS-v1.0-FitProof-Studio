import { formatBytes } from "./format";

export type ImageMime = "image/jpeg" | "image/png";

export type QualitySignalCode =
  | "sharp"
  | "well_lit"
  | "too_dark"
  | "blown_out"
  | "blurry"
  | "framing";

export type QualitySignal = {
  code: QualitySignalCode;
  level: "ok" | "warn";
  label: string;
  detail: string;
};

/**
 * Deterministic, advisory diagnostics computed from the already-decoded canvas
 * pixels. None of these values ever block an upload.
 */
export type QualityDiagnostics = {
  /** Mean Rec. 709 luminance over the analysis thumbnail, 0–255. */
  meanLuminance: number;
  /** Variance of the 4-neighbour Laplacian response on the grayscale thumbnail. */
  laplacianVariance: number;
  /** Original width / height after EXIF orientation is applied. */
  aspectRatio: number;
  analyzedWidth: number;
  analyzedHeight: number;
  signals: QualitySignal[];
};

export type PreflightResult = {
  /** Optimized bytes that will actually be uploaded. */
  blob: Blob;
  /** Filename sent in multipart; extension matches the encoded bytes. */
  fileName: string;
  originalBytes: number;
  optimizedBytes: number;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  sourceType: ImageMime;
  outputType: ImageMime;
  resized: boolean;
  /** True only when a transparent PNG had to be flattened to JPEG to fit the budget. */
  transparencyFlattened: boolean;
  /**
   * True when the original bytes were kept untouched because the file was
   * already small, within bounds and free of EXIF/GPS metadata to strip.
   */
  keptOriginal: boolean;
  /** Time spent in the browser optimizing this image. */
  clientPreflightMs: number;
  /** Advisory quality signals, or null if pixel analysis was unavailable. */
  quality: QualityDiagnostics | null;
};

export type PreflightErrorCode =
  | "EMPTY_FILE"
  | "SOURCE_TOO_LARGE"
  | "UNSUPPORTED_TYPE"
  | "DECODE_FAILED"
  | "ENCODE_FAILED"
  | "CANVAS_UNAVAILABLE";

export class PreflightError extends Error {
  readonly code: PreflightErrorCode;

  constructor(code: PreflightErrorCode, message: string) {
    super(message);
    this.name = "PreflightError";
    this.code = code;
  }
}

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 1536;

// Quality diagnostics thresholds (documented in README). Luminance is a 0–255
// Rec. 709 mean on a grayscale thumbnail whose longest edge is 256 px.
export const QUALITY_DARK_LUMINANCE_THRESHOLD = 45;
export const QUALITY_BRIGHT_LUMINANCE_THRESHOLD = 220;
/**
 * Blur threshold: variance of the Laplacian on the 256 px analysis thumbnail.
 * Lower means less edge detail. Calibrated so typical in-focus photos pass
 * while clearly defocused frames trigger the advisory warning.
 */
export const QUALITY_BLUR_VARIANCE_THRESHOLD = 12;
/** Aspect ratios outside this range are poor fits for upper/full-body try-on. */
export const QUALITY_MIN_ASPECT_RATIO = 0.4;
export const QUALITY_MAX_ASPECT_RATIO = 2;
const QUALITY_ANALYSIS_MAX_EDGE = 256;

// Leave headroom under the API's 4 MB per-image limit for multipart framing.
const TARGET_OUTPUT_BYTES = 3_700_000;
// Guard the browser against decoding absurdly large inputs.
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const JPEG_QUALITIES = [0.9, 0.82, 0.72, 0.62, 0.52] as const;
const MAX_SHRINK_PASSES = 6;
// Files at or below this size that already fit within MAX_IMAGE_DIMENSION and
// carry no metadata are kept byte-for-byte. Re-encoding tiny PNGs is what used
// to inflate 12 KB samples into 33 KB files.
const KEEP_ORIGINAL_MAX_BYTES = 256 * 1024;
// Never let an honest metadata-stripping re-encode shrink dimensions just to
// undercut a tiny source file: only aim for the original size above this floor.
const REENCODE_SIZE_FLOOR_BYTES = 256 * 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// PNG chunks that can carry EXIF/GPS, text or timestamps worth stripping.
const PNG_METADATA_CHUNKS: ReadonlySet<string> = new Set([
  "eXIf",
  "tEXt",
  "iTXt",
  "zTXt",
  "tIME",
]);

export async function sniffImageType(blob: Blob): Promise<ImageMime | null> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  } catch {
    return null;
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    head.length === PNG_SIGNATURE.length &&
    PNG_SIGNATURE.every((byte, index) => head[index] === byte)
  ) {
    return "image/png";
  }
  return null;
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      // imageOrientation: "from-image" applies EXIF orientation while drawing,
      // and the canvas re-encode below drops all EXIF metadata.
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to the <img> decoder for browsers without a working
      // createImageBitmap (or formats it cannot decode).
    }
  }

  if (typeof document === "undefined") {
    throw new PreflightError(
      "DECODE_FAILED",
      "This image could not be decoded in the browser.",
    );
  }

  const url = URL.createObjectURL(file);
  let decoded = false;
  try {
    const image = new Image();
    image.decoding = "async";
    if (typeof image.decode === "function") {
      image.src = url;
      await image.decode();
    } else {
      // Attach handlers before assigning src so a cached load cannot be missed.
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("decode failed"));
        image.src = url;
      });
    }
    if (image.naturalWidth < 1 || image.naturalHeight < 1) {
      throw new Error("empty image dimensions");
    }
    decoded = true;
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    throw new PreflightError(
      "DECODE_FAILED",
      "This image could not be decoded. It may be corrupted or use an unsupported encoding.",
    );
  } finally {
    if (!decoded) {
      URL.revokeObjectURL(url);
    }
  }
}

type CanvasSurface = OffscreenCanvas | HTMLCanvasElement;
type SurfaceContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createSurface(
  width: number,
  height: number,
): { surface: CanvasSurface; ctx: SurfaceContext } {
  if (typeof OffscreenCanvas !== "undefined") {
    try {
      const surface = new OffscreenCanvas(width, height);
      const ctx = surface.getContext("2d");
      if (ctx !== null) {
        return { surface, ctx };
      }
    } catch {
      // Fall back to a DOM canvas below.
    }
  }
  if (typeof document === "undefined") {
    throw new PreflightError(
      "CANVAS_UNAVAILABLE",
      "Image optimization requires a browser with canvas support.",
    );
  }
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext("2d");
  if (ctx === null) {
    throw new PreflightError(
      "CANVAS_UNAVAILABLE",
      "Canvas 2D is unavailable in this browser, so images cannot be optimized.",
    );
  }
  return { surface, ctx };
}

async function renderImage(
  source: CanvasImageSource,
  width: number,
  height: number,
  type: ImageMime,
  quality: number | undefined,
  matte: boolean,
): Promise<Blob> {
  const { surface, ctx } = createSurface(width, height);
  if (matte) {
    // PNG -> JPEG conversions flatten transparency onto white rather than black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);

  if (typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas) {
    return surface.convertToBlob({ type, quality });
  }

  return new Promise<Blob>((resolve, reject) => {
    (surface as HTMLCanvasElement).toBlob(
      (blob) => {
        if (blob === null) {
          reject(
            new PreflightError(
              "ENCODE_FAILED",
              "The browser could not encode the optimized image.",
            ),
          );
          return;
        }
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

type EncodedImage = {
  blob: Blob;
  width: number;
  height: number;
  outputType: ImageMime;
};

function pickSmaller(
  a: EncodedImage | null,
  b: EncodedImage | null,
): EncodedImage | null {
  if (a === null) {
    return b;
  }
  if (b === null) {
    return a;
  }
  return b.blob.size < a.blob.size ? b : a;
}

/**
 * Encodes an opaque image at fixed dimensions and reports both the smallest
 * candidate within `budget` and the smallest candidate overall.
 *
 * The Go API sniffs uploads with http.DetectContentType and accepts only JPEG
 * and PNG (apps/api/validate.go), so WebP/AVIF output would be rejected with
 * 415. Candidate selection therefore compares the smallest API-accepted
 * encodings: modern lossy JPEG at stepped qualities and, for PNG sources,
 * lossless PNG. Flat graphics keep PNG when it is smaller; photos take JPEG.
 */
async function encodeOpaqueAtSize(
  source: CanvasImageSource,
  sourceType: ImageMime,
  width: number,
  height: number,
  budget: number,
): Promise<{ fit: EncodedImage | null; smallest: EncodedImage | null }> {
  let fit: EncodedImage | null = null;
  let smallest: EncodedImage | null = null;

  if (sourceType === "image/png") {
    const pngBlob = await renderImage(source, width, height, "image/png", undefined, false);
    const png: EncodedImage = {
      blob: pngBlob,
      width,
      height,
      outputType: "image/png",
    };
    smallest = png;
    if (pngBlob.size <= budget) {
      fit = png;
    }
  }

  for (const quality of JPEG_QUALITIES) {
    const jpegBlob = await renderImage(source, width, height, "image/jpeg", quality, true);
    const jpeg: EncodedImage = {
      blob: jpegBlob,
      width,
      height,
      outputType: "image/jpeg",
    };
    smallest = pickSmaller(smallest, jpeg);
    if (jpegBlob.size <= budget) {
      fit = pickSmaller(fit, jpeg);
      break;
    }
  }

  return { fit, smallest };
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function pngHasMetadata(bytes: Uint8Array): boolean {
  let offset = PNG_SIGNATURE.length;
  while (offset + 8 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    if (PNG_METADATA_CHUNKS.has(type)) {
      return true;
    }
    if (type === "IEND" || length > bytes.length) {
      break;
    }
    offset += 12 + length;
  }
  return false;
}

function isJpegMetadataMarker(marker: number): boolean {
  if (marker === 0xfe) {
    return true; // COM comment
  }
  if (marker === 0xe1 || marker === 0xed) {
    return true; // APP1 EXIF/XMP, APP13 IPTC/Photoshop
  }
  // Other vendor APPn segments, excluding Adobe APP14 colour transform.
  return marker >= 0xe3 && marker <= 0xef && marker !== 0xee;
}

function jpegHasMetadata(bytes: Uint8Array): boolean {
  let offset = 2; // Past SOI, already validated by sniffImageType.
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let markerOffset = offset + 1;
    while (markerOffset < bytes.length && bytes[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= bytes.length) {
      break;
    }
    const marker = bytes[markerOffset];
    offset = markerOffset + 1;
    if (marker === 0xd9 || marker === 0xda) {
      break; // End of image or start of scan: header segments are done.
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue; // Standalone markers without a payload length.
    }
    if (offset + 2 > bytes.length) {
      break;
    }
    const length = (bytes[offset] << 8) | bytes[offset + 1];
    if (length < 2 || offset + length > bytes.length) {
      break;
    }
    if (isJpegMetadataMarker(marker)) {
      return true;
    }
    offset += length;
  }
  return false;
}

/**
 * Returns true when the source carries EXIF/GPS, text or timestamp metadata
 * that a canvas re-encode would strip. Uninspectable files conservatively
 * report true so they are always re-encoded.
 */
async function hasStrippableMetadata(
  blob: Blob,
  sourceType: ImageMime,
): Promise<boolean> {
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return sourceType === "image/jpeg"
      ? jpegHasMetadata(bytes)
      : pngHasMetadata(bytes);
  } catch {
    return true;
  }
}

/**
 * Scans a downsampled copy of a PNG for any non-opaque pixel. Transparent
 * sources stay in a lossless alpha-preserving format unless they cannot fit
 * under the hard upload limit.
 */
function hasTransparentPixels(
  source: CanvasImageSource,
  width: number,
  height: number,
): boolean {
  try {
    const scale = Math.min(1, 256 / Math.max(width, height));
    const sampleWidth = Math.max(1, Math.round(width * scale));
    const sampleHeight = Math.max(1, Math.round(height * scale));
    const { ctx } = createSurface(sampleWidth, sampleHeight);
    ctx.clearRect(0, 0, sampleWidth, sampleHeight);
    ctx.drawImage(source, 0, 0, sampleWidth, sampleHeight);
    const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
    for (let index = 3; index < data.length; index += 4) {
      if (data[index] < 255) {
        return true;
      }
    }
    return false;
  } catch {
    // Preserve alpha-capable output when transparency cannot be measured.
    return true;
  }
}

async function encodeToBudget(
  source: CanvasImageSource,
  sourceType: ImageMime,
  startWidth: number,
  startHeight: number,
  transparent: boolean,
  budget: number,
): Promise<EncodedImage> {
  let width = startWidth;
  let height = startHeight;
  let fallback: EncodedImage | null = null;

  for (let pass = 0; pass < MAX_SHRINK_PASSES; pass++) {
    if (transparent) {
      // Preserve alpha: stay on PNG while it fits; only flatten as a last
      // resort below if no PNG pass is small enough for the API.
      const pngBlob = await renderImage(source, width, height, "image/png", undefined, false);
      const png: EncodedImage = {
        blob: pngBlob,
        width,
        height,
        outputType: "image/png",
      };
      if (pngBlob.size <= budget) {
        return png;
      }
      fallback = pickSmaller(fallback, png);
    } else {
      const { fit, smallest } = await encodeOpaqueAtSize(
        source,
        sourceType,
        width,
        height,
        budget,
      );
      if (fit !== null) {
        return fit;
      }
      fallback = pickSmaller(fallback, smallest);
    }

    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
  }

  if (transparent && (fallback === null || fallback.blob.size > MAX_UPLOAD_BYTES)) {
    const { fit, smallest } = await encodeOpaqueAtSize(
      source,
      "image/jpeg",
      width,
      height,
      TARGET_OUTPUT_BYTES,
    );
    const jpeg = fit ?? smallest;
    if (jpeg !== null && jpeg.blob.size <= MAX_UPLOAD_BYTES) {
      return jpeg;
    }
  }

  if (fallback !== null && fallback.blob.size <= MAX_UPLOAD_BYTES) {
    return fallback;
  }
  throw new PreflightError(
    "ENCODE_FAILED",
    "This image could not be optimized below 4 MB. Try a smaller or simpler image.",
  );
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Analyzes brightness, edge detail (blur) and framing from canvas pixels.
 * Returns null instead of throwing so a diagnostics failure never blocks the
 * upload path.
 */
function analyzeImageQuality(
  source: CanvasImageSource,
  originalWidth: number,
  originalHeight: number,
): QualityDiagnostics | null {
  try {
    const scale = Math.min(
      1,
      QUALITY_ANALYSIS_MAX_EDGE / Math.max(originalWidth, originalHeight),
    );
    const width = Math.max(1, Math.round(originalWidth * scale));
    const height = Math.max(1, Math.round(originalHeight * scale));

    const { ctx } = createSurface(width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);

    const gray = new Float64Array(width * height);
    let luminanceSum = 0;
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      // Rec. 709 luma on the decoded sRGB values (alpha ignored on purpose;
      // transparent pixels are treated as black, matching the canvas matte).
      const luma = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
      gray[i] = luma;
      luminanceSum += luma;
    }
    const rawMeanLuminance = gray.length > 0 ? luminanceSum / gray.length : 0;

    // 4-neighbour Laplacian over interior pixels; variance measures edge
    // energy — a defocused or low-detail frame produces a small variance.
    let laplacianSum = 0;
    let laplacianSqSum = 0;
    let laplacianCount = 0;
    if (width >= 3 && height >= 3) {
      for (let y = 1; y < height - 1; y++) {
        const row = y * width;
        for (let x = 1; x < width - 1; x++) {
          const idx = row + x;
          const lap =
            4 * gray[idx] -
            gray[idx - width] -
            gray[idx + width] -
            gray[idx - 1] -
            gray[idx + 1];
          laplacianSum += lap;
          laplacianSqSum += lap * lap;
          laplacianCount += 1;
        }
      }
    }
    let rawLaplacianVariance = 0;
    if (laplacianCount > 0) {
      const mean = laplacianSum / laplacianCount;
      rawLaplacianVariance = Math.max(
        0,
        laplacianSqSum / laplacianCount - mean * mean,
      );
    }

    const rawAspectRatio = originalWidth / originalHeight;
    const meanLuminance = roundTo(rawMeanLuminance, 1);
    const laplacianVariance = roundTo(rawLaplacianVariance, 1);
    const brightLabel = Math.round(meanLuminance);
    const detailLabel = laplacianVariance.toFixed(1);
    const signals: QualitySignal[] = [];

    if (rawLaplacianVariance < QUALITY_BLUR_VARIANCE_THRESHOLD) {
      signals.push({
        code: "blurry",
        level: "warn",
        label: "Blurry",
        detail: `Low edge detail (variance ${detailLabel}). Hold steady, focus on the subject and retake.`,
      });
    } else {
      signals.push({
        code: "sharp",
        level: "ok",
        label: "Sharp",
        detail: "Enough edge detail for try-on.",
      });
    }

    if (rawMeanLuminance < QUALITY_DARK_LUMINANCE_THRESHOLD) {
      signals.push({
        code: "too_dark",
        level: "warn",
        label: "Too dark",
        detail: `Mean brightness ${brightLabel}/255 is under ${QUALITY_DARK_LUMINANCE_THRESHOLD}. Add front light and retake.`,
      });
    } else if (rawMeanLuminance > QUALITY_BRIGHT_LUMINANCE_THRESHOLD) {
      signals.push({
        code: "blown_out",
        level: "warn",
        label: "Blown out",
        detail: `Mean brightness ${brightLabel}/255 is over ${QUALITY_BRIGHT_LUMINANCE_THRESHOLD}. Reduce glare or backlight and retake.`,
      });
    } else {
      signals.push({
        code: "well_lit",
        level: "ok",
        label: "Well-lit",
        detail: `Mean brightness ${brightLabel}/255.`,
      });
    }

    if (
      rawAspectRatio < QUALITY_MIN_ASPECT_RATIO ||
      rawAspectRatio > QUALITY_MAX_ASPECT_RATIO
    ) {
      const shape = rawAspectRatio < QUALITY_MIN_ASPECT_RATIO ? "tall" : "wide";
      signals.push({
        code: "framing",
        level: "warn",
        label: "Check framing",
        detail: `Unusually ${shape} crop (${originalWidth}×${originalHeight}, ratio ${roundTo(rawAspectRatio, 2)}). Use a portrait photo showing the whole subject.`,
      });
    }

    return {
      meanLuminance,
      laplacianVariance,
      aspectRatio: roundTo(rawAspectRatio, 2),
      analyzedWidth: width,
      analyzedHeight: height,
      signals,
    };
  } catch {
    return null;
  }
}

function buildOutputName(originalName: string, outputType: ImageMime): string {
  const withoutExtension = originalName.replace(/\.[^./\\]+$/, "");
  const safeBase =
    withoutExtension
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "image";
  return `${safeBase}.${outputType === "image/png" ? "png" : "jpg"}`;
}

/**
 * Client-side pre-flight optimizer.
 *
 * Validates the file is really a JPEG or PNG (magic bytes, not the extension)
 * and downsizes so the longest edge is at most 1536px. Already-small files
 * within bounds that carry no EXIF/GPS, text or timestamp metadata are kept
 * byte-for-byte with honest zero savings. Everything else is re-encoded
 * through a canvas, which drops metadata: opaque images take the smaller of
 * PNG or stepped-quality JPEG within the budget, transparent PNGs keep alpha
 * in PNG unless they cannot fit under the API's 4 MB limit, and dimensions
 * step down only when quality alone cannot hit the budget.
 */
export async function optimizeImage(file: File): Promise<PreflightResult> {
  const startedAt = performance.now();

  if (file.size === 0) {
    throw new PreflightError(
      "EMPTY_FILE",
      "This file is empty. Choose a JPEG or PNG image.",
    );
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new PreflightError(
      "SOURCE_TOO_LARGE",
      `This file is ${formatBytes(file.size)}. Choose an image under ${formatBytes(MAX_SOURCE_BYTES)} so it can be optimized in your browser.`,
    );
  }

  const sourceType = await sniffImageType(file);
  if (sourceType === null) {
    throw new PreflightError(
      "UNSUPPORTED_TYPE",
      "Only JPEG and PNG images are supported. This file's contents are not a JPEG or PNG.",
    );
  }

  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);
    const { source, width: originalWidth, height: originalHeight } = decoded;

    const scale = Math.min(
      1,
      MAX_IMAGE_DIMENSION / Math.max(originalWidth, originalHeight),
    );
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const withinMaxDimension =
      originalWidth <= MAX_IMAGE_DIMENSION &&
      originalHeight <= MAX_IMAGE_DIMENSION;
    const canKeepOriginal = withinMaxDimension && file.size <= TARGET_OUTPUT_BYTES;
    // Inspect metadata only when keeping the original is otherwise possible.
    const hasMetadata = canKeepOriginal
      ? await hasStrippableMetadata(file, sourceType)
      : true;
    const originalSafeToKeep = canKeepOriginal && !hasMetadata;

    const buildKeptOriginalResult = (
      quality: QualityDiagnostics | null,
    ): PreflightResult => ({
      blob: file.type === sourceType ? file : file.slice(0, file.size, sourceType),
      fileName: buildOutputName(file.name, sourceType),
      originalBytes: file.size,
      optimizedBytes: file.size,
      originalWidth,
      originalHeight,
      width: originalWidth,
      height: originalHeight,
      sourceType,
      outputType: sourceType,
      resized: false,
      transparencyFlattened: false,
      keptOriginal: true,
      clientPreflightMs: Math.max(0, Math.round(performance.now() - startedAt)),
      quality,
    });

    if (originalSafeToKeep && file.size <= KEEP_ORIGINAL_MAX_BYTES) {
      // Already small, within bounds and metadata-free: keep the original
      // bytes instead of inflating tiny PNGs through a canvas re-encode.
      const quality = analyzeImageQuality(source, originalWidth, originalHeight);
      return buildKeptOriginalResult(quality);
    }

    const transparent =
      sourceType === "image/png" &&
      hasTransparentPixels(source, originalWidth, originalHeight);
    // Prefer beating the original size when it is already under the ceiling,
    // but never shrink dimensions just to undercut a tiny metadata-bearing
    // file: metadata stripping alone is the goal there.
    const budget = Math.min(
      TARGET_OUTPUT_BYTES,
      Math.max(file.size, REENCODE_SIZE_FLOOR_BYTES),
    );
    const encoded = await encodeToBudget(
      source,
      sourceType,
      targetWidth,
      targetHeight,
      transparent,
      budget,
    );
    // Advisory only: runs on the already-decoded source and never throws.
    const quality = analyzeImageQuality(source, originalWidth, originalHeight);

    if (originalSafeToKeep && encoded.blob.size >= file.size) {
      // Re-encoding would grow (or match) a clean file: keep the original.
      return buildKeptOriginalResult(quality);
    }

    const optimizedBytes = encoded.blob.size;
    const clientPreflightMs = Math.max(0, Math.round(performance.now() - startedAt));

    return {
      blob: encoded.blob,
      fileName: buildOutputName(file.name, encoded.outputType),
      originalBytes: file.size,
      optimizedBytes,
      originalWidth,
      originalHeight,
      width: encoded.width,
      height: encoded.height,
      sourceType,
      outputType: encoded.outputType,
      resized: encoded.width !== originalWidth || encoded.height !== originalHeight,
      transparencyFlattened:
        sourceType === "image/png" &&
        transparent &&
        encoded.outputType === "image/jpeg",
      keptOriginal: false,
      clientPreflightMs,
      quality,
    };
  } finally {
    decoded?.release();
  }
}

export function describePreflightError(error: unknown): string {
  if (error instanceof PreflightError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "This image could not be prepared. Try a different JPEG or PNG file.";
}
