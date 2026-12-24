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

export type TitlePreset = {
  id: string;
  label: string;
  fields: TitleFields;
};

// One-click presets populate all four structured fields with a complete,
// specific garment description. They are only shortcuts — every field stays
// editable afterwards.
export const TITLE_PRESETS: readonly TitlePreset[] = [
  {
    id: "oversized-coat",
    label: "Oversized Coat",
    fields: {
      color: "Camel",
      fabric: "Wool blend",
      cut: "Oversized",
      garment: "Coat",
    },
  },
  {
    id: "fitted-tee",
    label: "Fitted Tee",
    fields: {
      color: "White",
      fabric: "Cotton",
      cut: "Fitted",
      garment: "Tee",
    },
  },
  {
    id: "midi-dress",
    label: "Midi Dress",
    fields: {
      color: "Black",
      fabric: "Silk satin",
      cut: "Midi",
      garment: "Dress",
    },
  },
  {
    id: "heavyweight-hoodie",
    label: "Heavyweight Hoodie",
    fields: {
      color: "Heather grey",
      fabric: "Heavyweight cotton fleece",
      cut: "Boxy",
      garment: "Hoodie",
    },
  },
  {
    id: "denim-jacket",
    label: "Denim Jacket",
    fields: {
      color: "Mid blue",
      fabric: "Denim",
      cut: "Cropped",
      garment: "Jacket",
    },
  },
];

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

export type TitleQualityLabel = "Strong" | "Good" | "Vague — add detail";

export type TitleQualitySignals = {
  garment: boolean;
  color: boolean;
  fabric: boolean;
  cut: boolean;
};

export type TitleQuality = {
  /** Deterministic 0–100 score derived only from the title text. */
  score: number;
  label: TitleQualityLabel;
  signals: TitleQualitySignals;
  generic: boolean;
  /** Advisory hints only — quality never blocks submission. */
  warnings: string[];
};

const GENERIC_TITLE_WORDS = new Set([
  "shirt",
  "top",
  "photo",
  "test",
  "image",
  "pic",
  "picture",
  "garment",
  "item",
  "outfit",
  "clothes",
  "clothing",
  "apparel",
  "fashion",
  "product",
  "untitled",
  "thing",
  "stuff",
  "wear",
]);

const TITLE_STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "for",
  "my",
  "new",
  "and",
  "with",
]);

const GARMENT_TERMS = [
  "dress",
  "coat",
  "jacket",
  "tee",
  "t-shirt",
  "tshirt",
  "shirt",
  "blouse",
  "top",
  "corset",
  "tank",
  "camisole",
  "bodysuit",
  "jumpsuit",
  "romper",
  "playsuit",
  "trousers",
  "pants",
  "jeans",
  "shorts",
  "skirt",
  "blazer",
  "suit",
  "sweater",
  "cardigan",
  "hoodie",
  "sweatshirt",
  "pullover",
  "vest",
  "waistcoat",
  "gilet",
  "parka",
  "trench",
  "overcoat",
  "peacoat",
  "bomber",
  "leggings",
  "tights",
  "socks",
  "scarf",
  "hat",
  "cap",
  "beret",
  "shoes",
  "sneakers",
  "boots",
  "heels",
  "sandals",
  "loafers",
  "bag",
  "handbag",
  "tote",
  "belt",
  "gloves",
  "swimwear",
  "bikini",
  "swimsuit",
  "lingerie",
  "bra",
  "underwear",
  "activewear",
  "polo",
  "henley",
  "dungarees",
  "overalls",
  "apron",
  "robe",
  "kimono",
  "caftan",
  "kaftan",
  "gown",
  "frock",
  "sundress",
  "pinafore",
] as const;

const COLOR_TERMS = [
  "black",
  "white",
  "ivory",
  "cream",
  "beige",
  "tan",
  "camel",
  "brown",
  "chocolate",
  "espresso",
  "grey",
  "gray",
  "charcoal",
  "slate",
  "silver",
  "navy",
  "blue",
  "teal",
  "turquoise",
  "green",
  "olive",
  "sage",
  "mint",
  "emerald",
  "lime",
  "yellow",
  "mustard",
  "gold",
  "orange",
  "rust",
  "terracotta",
  "coral",
  "peach",
  "pink",
  "blush",
  "rose",
  "red",
  "burgundy",
  "wine",
  "oxblood",
  "maroon",
  "purple",
  "lavender",
  "lilac",
  "violet",
  "plum",
  "multi",
  "multicolor",
  "multicolour",
  "patterned",
  "striped",
  "floral",
  "checkered",
  "plaid",
  "gingham",
  "leopard",
  "zebra",
  "houndstooth",
] as const;

const FABRIC_TERMS = [
  "linen",
  "cotton",
  "poplin",
  "silk",
  "satin",
  "denim",
  "wool",
  "merino",
  "cashmere",
  "leather",
  "faux leather",
  "suede",
  "tweed",
  "velvet",
  "corduroy",
  "canvas",
  "fleece",
  "knit",
  "ribbed",
  "jersey",
  "tricot",
  "polyester",
  "nylon",
  "spandex",
  "elastane",
  "lycra",
  "viscose",
  "rayon",
  "modal",
  "lyocell",
  "tencel",
  "chiffon",
  "crepe",
  "georgette",
  "organza",
  "tulle",
  "lace",
  "mesh",
  "crochet",
  "boucle",
  "twill",
  "flannel",
  "oxford",
  "chambray",
  "hemp",
  "bamboo",
  "acrylic",
  "jacquard",
  "seersucker",
  "neoprene",
  "quilted",
  "puffer",
  "down",
  "fur",
  "sherpa",
  "terry",
  "velour",
] as const;

const CUT_TERMS = [
  "relaxed",
  "tailored",
  "cropped",
  "oversized",
  "midi",
  "maxi",
  "mini",
  "bodycon",
  "high-waisted",
  "high waisted",
  "boxy",
  "a-line",
  "aline",
  "fitted",
  "slim",
  "skinny",
  "straight",
  "wide-leg",
  "wide leg",
  "flared",
  "bootcut",
  "tapered",
  "loose",
  "regular",
  "classic",
  "flowy",
  "fluid",
  "draped",
  "wrap",
  "belted",
  "double-breasted",
  "single-breasted",
  "longline",
  "short",
  "long",
  "sleeveless",
  "long-sleeve",
  "short-sleeve",
  "puff-sleeve",
  "structured",
  "unstructured",
  "pleated",
  "ruched",
  "smocked",
  "empire",
  "shift",
  "slip",
  "column",
  "mermaid",
  "balloon",
  "cocoon",
  "cape",
  "drop-shoulder",
  "raglan",
  "off-shoulder",
  "one-shoulder",
  "halter",
  "crewneck",
  "v-neck",
  "collared",
  "button-down",
  "zip-up",
  "full-zip",
  "half-zip",
  "ankle",
  "floor-length",
  "knee-length",
] as const;

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function containsTerm(normalizedText: string, term: string): boolean {
  const normalizedTerm = normalizeText(term);
  if (!normalizedTerm) {
    return false;
  }
  if (normalizedTerm.includes(" ")) {
    return ` ${normalizedText} `.includes(` ${normalizedTerm} `);
  }
  const plural =
    normalizedTerm.endsWith("y")
      ? `${normalizedTerm.slice(0, -1)}ies`
      : normalizedTerm.endsWith("s") ||
          normalizedTerm.endsWith("x") ||
          normalizedTerm.endsWith("ch") ||
          normalizedTerm.endsWith("sh")
        ? `${normalizedTerm}es`
        : `${normalizedTerm}s`;
  return normalizedText
    .split(" ")
    .some(
      (word) =>
        word === normalizedTerm ||
        word === plural ||
        (normalizedTerm.length >= 4 && word.startsWith(normalizedTerm)),
    );
}

function containsAny(normalizedText: string, terms: readonly string[]): boolean {
  return terms.some((term) => containsTerm(normalizedText, term));
}

function fieldHasValue(
  fields: TitleFields | undefined,
  key: keyof TitleFields,
): boolean {
  if (!fields) {
    return false;
  }
  const normalized = normalizeText(fields[key]);
  if (normalized.length < 2) {
    return false;
  }
  return !GENERIC_TITLE_WORDS.has(normalized);
}

/**
 * Deterministic advisory title quality. It checks four signals — garment
 * category, color, material/fabric, and cut/fit — and scores them 0–100:
 * garment 30, color 20, fabric 25, cut/fit 25. Generic titles are capped at
 * 20 and produce an explicit warning. This never participates in submission
 * validation; the server's 3–120 character rule still governs.
 */
export function scoreTitleQuality(
  raw: string,
  fields?: TitleFields,
): TitleQuality {
  const normalized = normalizeText(raw);
  const words = normalized.length > 0 ? normalized.split(" ") : [];
  const generic =
    words.length > 0 &&
    words.every(
      (word) => GENERIC_TITLE_WORDS.has(word) || TITLE_STOP_WORDS.has(word),
    );

  const signals: TitleQualitySignals = {
    garment:
      containsAny(normalized, GARMENT_TERMS) ||
      fieldHasValue(fields, "garment"),
    color:
      containsAny(normalized, COLOR_TERMS) || fieldHasValue(fields, "color"),
    fabric:
      containsAny(normalized, FABRIC_TERMS) || fieldHasValue(fields, "fabric"),
    cut: containsAny(normalized, CUT_TERMS) || fieldHasValue(fields, "cut"),
  };

  let score =
    (signals.garment ? 30 : 0) +
    (signals.color ? 20 : 0) +
    (signals.fabric ? 25 : 0) +
    (signals.cut ? 25 : 0);
  if (generic) {
    score = Math.min(score, 20);
  }
  score = Math.max(0, Math.min(100, score));

  const warnings: string[] = [];
  if (generic) {
    warnings.push(
      "Generic title — add a specific garment, color, fabric and fit so the preview matches.",
    );
  }
  if (normalized.length > 0) {
    if (!signals.garment) {
      warnings.push("Add a garment category (dress, coat, jacket, tee…).");
    }
    if (!signals.color) {
      warnings.push("Add a color.");
    }
    if (!signals.fabric) {
      warnings.push("Add a fabric or material.");
    }
    if (!signals.cut) {
      warnings.push("Add a cut or fit (e.g. relaxed, fitted, midi).");
    }
  }

  const label: TitleQualityLabel =
    score >= 85 ? "Strong" : score >= 50 ? "Good" : "Vague — add detail";

  return { score, label, signals, generic, warnings };
}
