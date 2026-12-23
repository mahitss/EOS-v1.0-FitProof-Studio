import { formatBytes } from "./format";

export type ImageMime = "image/jpeg" | "image/png";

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
  /** True only when a PNG had to be converted to JPEG to fit the size budget. */
  transparencyFlattened: boolean;
  /** Time spent in the browser optimizing this image. */
  clientPreflightMs: number;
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

// Leave headroom under the API's 4 MB per-image limit for multipart framing.
const TARGET_OUTPUT_BYTES = 3_700_000;
// Guard the browser against decoding absurdly large inputs.
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const JPEG_QUALITIES = [0.9, 0.82, 0.72, 0.62, 0.52] as const;
const MAX_SHRINK_PASSES = 6;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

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

async function encodeToBudget(
  source: CanvasImageSource,
  sourceType: ImageMime,
  startWidth: number,
  startHeight: number,
): Promise<EncodedImage> {
  let width = startWidth;
  let height = startHeight;
  let tryPng = sourceType === "image/png";
  let fallback: EncodedImage | null = null;

  for (let pass = 0; pass < MAX_SHRINK_PASSES; pass++) {
    if (tryPng) {
      // Re-encoding PNG at the target dimensions keeps lossless quality when
      // the image fits comfortably under the upload limit.
      tryPng = false;
      const pngBlob = await renderImage(source, width, height, "image/png", undefined, false);
      const png: EncodedImage = {
        blob: pngBlob,
        width,
        height,
        outputType: "image/png",
      };
      if (pngBlob.size <= TARGET_OUTPUT_BYTES) {
        return png;
      }
      if (fallback === null || png.blob.size < fallback.blob.size) {
        fallback = png;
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
      if (jpegBlob.size <= TARGET_OUTPUT_BYTES) {
        return jpeg;
      }
      if (fallback === null || jpeg.blob.size < fallback.blob.size) {
        fallback = jpeg;
      }
    }

    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
  }

  if (fallback !== null && fallback.blob.size <= MAX_UPLOAD_BYTES) {
    return fallback;
  }
  throw new PreflightError(
    "ENCODE_FAILED",
    "This image could not be optimized below 4 MB. Try a smaller or simpler image.",
  );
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
 * Validates the file is really a JPEG or PNG (magic bytes, not the extension),
 * downsizes so the longest edge is at most 1536px, and re-encodes through a
 * canvas. Canvas encoding drops EXIF/GPS metadata and lets us step quality and
 * dimensions down until the blob is comfortably under the API's 4 MB limit.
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

    const encoded = await encodeToBudget(source, sourceType, targetWidth, targetHeight);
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
        sourceType === "image/png" && encoded.outputType === "image/jpeg",
      clientPreflightMs,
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
