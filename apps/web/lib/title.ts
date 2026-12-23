export type TitleFields = {
  color: string;
  fabric: string;
  cut: string;
  garment: string;
};

export const EMPTY_TITLE_FIELDS: TitleFields = {
  color: "",
  fabric: "",
  cut: "",
  garment: "",
};

export const SAMPLE_TITLE_FIELDS: TitleFields = {
  color: "Olive",
  fabric: "Linen",
  cut: "Relaxed midi",
  garment: "Dress",
};

function cleanPart(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

// assembleTitle joins the guided fields in a natural garment order:
// color -> fabric -> cut/fit -> garment type. Mirrors the examples in the UX.
export function assembleTitle(fields: TitleFields): string {
  return [
    cleanPart(fields.color),
    cleanPart(fields.fabric),
    cleanPart(fields.cut),
    cleanPart(fields.garment),
  ]
    .filter((part) => part.length > 0)
    .join(" ");
}

export type TitleValidation = {
  valid: boolean;
  title: string;
  length: number;
  message: string | null;
};

// validateGarmentTitle mirrors the server's rules (trim, 3-120 Unicode code
// points, no control characters) so the UI can explain problems before upload.
export function validateGarmentTitle(raw: string): TitleValidation {
  const title = raw.trim();
  const length = Array.from(title).length;
  if (/[\u0000-\u001F\u007F]/.test(title)) {
    return {
      valid: false,
      title,
      length,
      message: "Use plain text without line breaks or control characters.",
    };
  }
  if (length < 3) {
    return {
      valid: false,
      title,
      length,
      message:
        length === 0
          ? "Add a garment title (at least 3 characters)."
          : "Title must be at least 3 characters.",
    };
  }
  if (length > 120) {
    return {
      valid: false,
      title,
      length,
      message: "Title must be 120 characters or fewer.",
    };
  }
  return { valid: true, title, length, message: null };
}
