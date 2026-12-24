// Client-side download helpers. Blob URLs are always revoked immediately
// after the click is dispatched.

import { safeHttpUrl } from "./format";

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (typeof document === "undefined") {
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}

/**
 * Opens an already-validated http(s) URL in a new tab without exposing the
 * opener. Used only as the fallback when a CORS-blocked Blob download fails.
 */
export function openVerifiedUrlInNewTab(url: string): void {
  if (typeof document === "undefined") {
    return;
  }
  const verified = safeHttpUrl(url);
  if (verified === null) {
    return;
  }
  const link = document.createElement("a");
  link.href = verified;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
