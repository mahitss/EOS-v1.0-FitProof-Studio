// Shared site identity used by metadata, robots.txt, sitemap.xml and the
// generated social preview images. Keep copy factual: no fabricated metrics.

export const SITE_NAME = "FitProof Studio";
export const SITE_TITLE =
  "FitProof Studio — AI try-on preview with browser pre-flight";
export const SITE_DESCRIPTION =
  "FitProof Studio pre-flights photos in your browser (EXIF/GPS stripped before upload, metadata-free originals kept as-is), streams try-on through a SHA-256 cached Go SSE gateway, and exports lookbook PNG cards plus JSON, Markdown and HTML audit reports.";

const LOCAL_SITE_URL = "http://localhost:3000";

/**
 * Canonical site origin for metadataBase, robots.txt and sitemap.xml.
 *
 * Order of precedence:
 * 1. NEXT_PUBLIC_SITE_URL (explicit production URL, no trailing slash needed)
 * 2. VERCEL_PROJECT_PRODUCTION_URL (system env on Vercel deployments)
 * 3. VERCEL_URL (preview deployments)
 * 4. http://localhost:3000 for local builds and tests
 *
 * No production domain is hard-coded or fabricated.
 */
export function siteUrl(): URL {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) {
    const parsed = parseUrl(explicit);
    if (parsed !== null) {
      return parsed;
    }
  }
  const productionHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "";
  if (productionHost) {
    const parsed = parseUrl(`https://${productionHost}`);
    if (parsed !== null) {
      return parsed;
    }
  }
  const deploymentHost = process.env.VERCEL_URL?.trim() || "";
  if (deploymentHost) {
    const parsed = parseUrl(`https://${deploymentHost}`);
    if (parsed !== null) {
      return parsed;
    }
  }
  return new URL(LOCAL_SITE_URL);
}

function parseUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}
