"use client";

import { useId, useState } from "react";
import { classNames } from "@/lib/format";
import {
  assembleTitle,
  EMPTY_TITLE_FIELDS,
  SAMPLE_TITLE_FIELDS,
  validateGarmentTitle,
  type TitleFields,
} from "@/lib/title";
import { Badge } from "@/components/ui";

type TitleBuilderProps = {
  title: string;
  onChange: (next: string) => void;
  disabled?: boolean;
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

export function TitleBuilder({ title, onChange, disabled = false }: TitleBuilderProps) {
  const idPrefix = useId();
  const [fields, setFields] = useState<TitleFields>(EMPTY_TITLE_FIELDS);
  const [directEdit, setDirectEdit] = useState(false);
  const [directValue, setDirectValue] = useState("");
  const validation = validateGarmentTitle(title);

  function updateField(key: FieldKey, value: string): void {
    const next: TitleFields = { ...fields, [key]: value };
    setFields(next);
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
      onChange(seeded);
    } else {
      setDirectEdit(false);
      onChange(assembleTitle(fields));
    }
  }

  function handleDirectChange(value: string): void {
    setDirectValue(value);
    onChange(value);
  }

  function applySample(): void {
    if (disabled) {
      return;
    }
    setFields(SAMPLE_TITLE_FIELDS);
    setDirectEdit(false);
    setDirectValue("");
    onChange(assembleTitle(SAMPLE_TITLE_FIELDS));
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
          Assemble a precise garment title from four guided parts, or switch to
          direct editing.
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
            Combine color, fabric, cut and garment type — or use direct edit.
          </p>
        ) : null}
      </div>
    </div>
  );
}
