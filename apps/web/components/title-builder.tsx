"use client";

import { useId, useState } from "react";
import { classNames } from "@/lib/format";
import {
  assembleTitle,
  EMPTY_TITLE_FIELDS,
  SAMPLE_TITLE_FIELDS,
  scoreTitleQuality,
  TITLE_PRESETS,
  validateGarmentTitle,
  type TitleFields,
  type TitleQualityLabel,
  type TitlePreset,
} from "@/lib/title";
import { Badge, type BadgeTone } from "@/components/ui";

type TitleBuilderProps = {
  title: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** Optional preset to seed guided fields when the builder mounts. */
  initialPresetId?: string | null;
  /** Notifies the page when the active preset changes due to a user action. */
  onPresetChange?: (presetId: string | null) => void;
};

type FieldKey = keyof TitleFields;

const FIELD_DEFS: Array<{
  key: FieldKey;
  label: string;
  placeholder: string;
  suggestions: string[];
}> = [
  {
    key: "color",
    label: "Color",
    placeholder: "e.g. Olive",
    suggestions: [
      "Ivory",
      "Sage",
      "Olive",
      "Terracotta",
      "Midnight navy",
      "Oxblood",
      "Butter yellow",
      "Slate grey",
      "Chocolate brown",
      "Cherry red",
    ],
  },
  {
    key: "fabric",
    label: "Fabric / material",
    placeholder: "e.g. Linen",
    suggestions: [
      "Linen",
      "Cotton poplin",
      "Silk satin",
      "Denim",
      "Merino wool",
      "Ribbed knit",
      "Leather",
      "Tweed",
      "Velvet",
      "Recycled polyester",
    ],
  },
  {
    key: "cut",
    label: "Cut / fit",
    placeholder: "e.g. Relaxed midi",
    suggestions: [
      "Relaxed",
      "Tailored",
      "Cropped",
      "Oversized",
      "Midi",
      "Maxi",
      "Bodycon",
      "High-waisted",
      "Boxy",
      "A-line",
    ],
  },
  {
    key: "garment",
    label: "Garment type",
    placeholder: "e.g. Dress",
    suggestions: [
      "Dress",
      "Shirt",
      "Blazer",
      "Trousers",
      "Skirt",
      "Knit sweater",
      "Jacket",
      "Coat",
      "Jumpsuit",
      "Corset top",
    ],
  },
];

const INPUT_CLASSES =
  "h-10 w-full rounded-sm border border-paper/15 bg-ink px-3 text-sm text-paper placeholder:text-paper/25 transition-colors focus:border-acid focus:outline-none focus-visible:ring-2 focus-visible:ring-acid/35 disabled:cursor-not-allowed";

const QUALITY_TONES: Record<TitleQualityLabel, BadgeTone> = {
  Strong: "acid",
  Good: "amber",
  "Vague — add detail": "coral",
};

const QUALITY_CHECKS: Array<{ key: keyof TitleFields; label: string }> = [
  { key: "color", label: "Color" },
  { key: "fabric", label: "Fabric" },
  { key: "cut", label: "Cut" },
  { key: "garment", label: "Garment" },
];

export function TitleBuilder({
  title,
  onChange,
  disabled = false,
  initialPresetId = null,
  onPresetChange,
}: TitleBuilderProps) {
  const idPrefix = useId();
  const initialPreset =
    initialPresetId === null
      ? null
      : (TITLE_PRESETS.find((preset) => preset.id === initialPresetId) ?? null);
  const [fields, setFields] = useState<TitleFields>(
    initialPreset !== null ? initialPreset.fields : EMPTY_TITLE_FIELDS,
  );
  const [directEdit, setDirectEdit] = useState(false);
  const [directValue, setDirectValue] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(
    initialPreset !== null ? initialPreset.id : null,
  );
  const validation = validateGarmentTitle(title);
  const quality = scoreTitleQuality(
    validation.title,
    directEdit ? undefined : fields,
  );

  function updateField(key: FieldKey, value: string): void {
    const next: TitleFields = { ...fields, [key]: value };
    setFields(next);
    setSelectedPresetId(null);
    onPresetChange?.(null);
    if (!directEdit) {
      onChange(assembleTitle(next));
    }
  }

  function toggleDirectEdit(): void {
    if (disabled) {
      return;
    }
    if (!directEdit) {
      const seeded = title.trim().length > 0 ? title : assembleTitle(fields);
      setDirectValue(seeded);
      setDirectEdit(true);
      setSelectedPresetId(null);
      onPresetChange?.(null);
      onChange(seeded);
    } else {
      setDirectEdit(false);
      onPresetChange?.(null);
      onChange(assembleTitle(fields));
    }
  }

  function handleDirectChange(value: string): void {
    setDirectValue(value);
    setSelectedPresetId(null);
    onPresetChange?.(null);
    onChange(value);
  }

  function applySample(): void {
    if (disabled) {
      return;
    }
    setFields(SAMPLE_TITLE_FIELDS);
    setSelectedPresetId(null);
    setDirectEdit(false);
    setDirectValue("");
    onPresetChange?.(null);
    onChange(assembleTitle(SAMPLE_TITLE_FIELDS));
  }

  function applyPreset(preset: TitlePreset): void {
    if (disabled) {
      return;
    }
    setFields(preset.fields);
    setSelectedPresetId(preset.id);
    setDirectEdit(false);
    setDirectValue("");
    onPresetChange?.(preset.id);
    onChange(assembleTitle(preset.fields));
  }

  const counterTone =
    validation.length > 120
      ? "text-coral"
      : validation.length >= 3
        ? "text-acid"
        : "text-paper/35";

  return (
    <div className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm leading-6 text-paper/60">
          Start from a one-click preset, assemble a precise garment title from
          four guided parts, or switch to direct editing.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={applySample}
            disabled={disabled}
            className="inline-flex h-8 items-center rounded-sm border border-paper/15 px-3 font-mono text-[10px] uppercase tracking-[0.16em] text-paper/60 transition-colors hover:border-paper/40 hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:pointer-events-none disabled:opacity-40"
          >
            Use example
          </button>
          <button
            type="button"
            onClick={toggleDirectEdit}
            disabled={disabled}
            aria-pressed={directEdit}
            className={classNames(
              "inline-flex h-8 items-center rounded-sm border px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:pointer-events-none disabled:opacity-40",
              directEdit
                ? "border-acid bg-acid text-ink"
                : "border-paper/15 text-paper/60 hover:border-paper/40 hover:text-paper",
            )}
          >
            {directEdit ? "Direct edit: on" : "Edit directly"}
          </button>
        </div>
      </div>

      <div className="mt-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40">
          Quick presets
        </p>
        <div
          role="group"
          aria-label="Garment title presets"
          className="mt-2 flex flex-wrap gap-2"
        >
          {TITLE_PRESETS.map((preset) => {
            const active = !directEdit && selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                disabled={disabled}
                aria-pressed={active}
                className={classNames(
                  "inline-flex h-7 items-center rounded-sm border px-2.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acid disabled:pointer-events-none disabled:opacity-40",
                  active
                    ? "border-acid bg-acid text-ink"
                    : "border-paper/15 text-paper/65 hover:border-acid/60 hover:text-acid",
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {directEdit ? (
        <div className="mt-5">
          <label
            htmlFor={`${idPrefix}-direct`}
            className="block font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45"
          >
            garment_title
          </label>
          <input
            id={`${idPrefix}-direct`}
            type="text"
            value={directValue}
            onChange={(event) => handleDirectChange(event.target.value)}
            disabled={disabled}
            placeholder="e.g. Olive linen relaxed midi dress"
            autoComplete="off"
            className={`${INPUT_CLASSES} mt-2`}
          />
          <p className="mt-2 text-xs leading-5 text-paper/40">
            The exact text below is what gets sent as{" "}
            <code className="font-mono text-paper/60">garment_title</code>.
          </p>
        </div>
      ) : (
        <fieldset
          disabled={disabled}
          className={classNames(
            "mt-5 grid gap-4 sm:grid-cols-2",
            disabled && "opacity-60",
          )}
        >
          <legend className="sr-only">Guided garment title builder</legend>
          {FIELD_DEFS.map((field) => {
            const listId = `${idPrefix}-${field.key}-list`;
            const inputId = `${idPrefix}-${field.key}`;
            return (
              <div key={field.key}>
                <label
                  htmlFor={inputId}
                  className="block font-mono text-[10px] uppercase tracking-[0.2em] text-paper/45"
                >
                  {field.label}
                </label>
                <input
                  id={inputId}
                  type="text"
                  list={listId}
                  value={fields[field.key]}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  className={`${INPUT_CLASSES} mt-2`}
                />
                <datalist id={listId}>
                  {field.suggestions.map((suggestion) => (
                    <option key={suggestion} value={suggestion} />
                  ))}
                </datalist>
              </div>
            );
          })}
        </fieldset>
      )}

      <div className="mt-5 rounded-md border border-paper/10 bg-ink px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40">
            garment_title
          </span>
          <div className="flex items-center gap-2">
            {validation.valid ? <Badge tone="acid">Valid</Badge> : null}
            <span className={classNames("font-mono text-[11px]", counterTone)}>
              {validation.length}/120
            </span>
          </div>
        </div>
        <p className="mt-2 break-words font-display text-lg leading-snug text-paper sm:text-xl">
          {validation.title.length > 0 ? (
            validation.title
          ) : (
            <span className="text-paper/30">
              Your assembled title will appear here.
            </span>
          )}
        </p>
        {!validation.valid && validation.length > 0 ? (
          <p className="mt-1.5 text-xs leading-5 text-coral" role="status">
            {validation.message}
          </p>
        ) : null}
        {validation.length === 0 ? (
          <p className="mt-1.5 text-xs leading-5 text-paper/40">
            Pick a preset or combine color, fabric, cut and garment type — or
            use direct edit. The quality score is advisory and never blocks
            submission.
          </p>
        ) : null}

        {validation.length > 0 ? (
          <div className="mt-3 border-t border-paper/10 pt-3" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/40">
                Title quality score
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={QUALITY_TONES[quality.label]}>
                  {quality.label}
                </Badge>
                <span
                  aria-label="Title quality score"
                  className="font-mono text-[11px] text-paper/65"
                >
                  {quality.score}/100
                </span>
              </div>
            </div>

            <ul
              aria-label="Title score breakdown"
              className="mt-2 flex flex-wrap gap-1.5"
            >
              {QUALITY_CHECKS.map((check) => {
                const met = quality.signals[check.key];
                const stateLabel = met ? "present" : "missing";
                return (
                  <li
                    key={check.key}
                    data-title-check={check.key}
                    data-check-state={stateLabel}
                    aria-label={`${check.label}: ${stateLabel}`}
                    title={`${check.label}: ${stateLabel}`}
                    className={classNames(
                      "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em]",
                      met
                        ? "border-acid/45 bg-acid/10 text-acid"
                        : "border-paper/20 bg-paper/[0.03] text-paper/45",
                    )}
                  >
                    <span aria-hidden="true" className="text-[11px] leading-none">
                      {met ? "✓" : "○"}
                    </span>
                    <span>{check.label}</span>
                  </li>
                );
              })}
            </ul>

            <div
              aria-hidden="true"
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-paper/10"
            >
              <div
                className={classNames(
                  "h-full rounded-full transition-[width] duration-200",
                  quality.label === "Strong"
                    ? "bg-acid"
                    : quality.label === "Good"
                      ? "bg-amber-400"
                      : "bg-coral",
                )}
                style={{ width: `${quality.score}%` }}
              />
            </div>

            {quality.warnings.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs leading-5 text-amber-300/90">
                {quality.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs leading-5 text-paper/40">
                Garment, color, fabric and fit are all present. Advisory score
                only — overall length rules still apply.
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
