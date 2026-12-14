import type {
  ManufacturingSpec,
  SpecDiffField,
  SpecFieldKey,
} from "../database/types";

export interface SpecFieldMetadata {
  field: SpecFieldKey;
  label: string;
  unit: string | null;
  numeric: boolean;
}

export const SPEC_FIELDS: readonly SpecFieldMetadata[] = [
  { field: "title", label: "Part / Order Title", unit: null, numeric: false },
  { field: "customer_name", label: "Customer Name", unit: null, numeric: false },
  { field: "width_mm", label: "Width", unit: "mm", numeric: true },
  { field: "height_mm", label: "Height", unit: "mm", numeric: true },
  { field: "depth_mm", label: "Depth", unit: "mm", numeric: true },
  { field: "material", label: "Material", unit: null, numeric: false },
  { field: "color", label: "Color", unit: null, numeric: false },
  { field: "finish", label: "Surface Finish", unit: null, numeric: false },
  { field: "quantity", label: "Quantity", unit: "pcs", numeric: true },
  { field: "notes", label: "Manufacturing Notes", unit: null, numeric: false },
] as const;

function normalizeValue(
  value: string | number | null | undefined,
  numeric: boolean
): string | number | null {
  if (value === null || value === undefined) return null;
  if (numeric) {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(n * 100) / 100;
  }
  return String(value).trim();
}

export function computeSpecDiff(
  before: ManufacturingSpec | null,
  after: ManufacturingSpec
): SpecDiffField[] {
  return SPEC_FIELDS.map((meta) => {
    const rawBefore = before ? before[meta.field] : null;
    const rawAfter = after[meta.field];
    const normBefore = normalizeValue(rawBefore, meta.numeric);
    const normAfter = normalizeValue(rawAfter, meta.numeric);

    const changed = normBefore !== normAfter;

    return {
      field: meta.field,
      label: meta.label,
      unit: meta.unit,
      before: normBefore,
      after: normAfter,
      changed,
    };
  });
}

export function summarizeSpecDiff(diff: SpecDiffField[]): {
  changedCount: number;
  changedFields: SpecFieldKey[];
  summaryText: string;
} {
  const changedItems = diff.filter((d) => d.changed);
  const changedFields = changedItems.map((d) => d.field);

  if (changedItems.length === 0) {
    return { changedCount: 0, changedFields: [], summaryText: "No specification changes" };
  }

  const parts = changedItems.map((item) => {
    const unitSuffix = item.unit ? ` ${item.unit}` : "";
    const beforeDisplay =
      item.before === null || item.before === "" ? "—" : `${item.before}${unitSuffix}`;
    const afterDisplay =
      item.after === null || item.after === "" ? "—" : `${item.after}${unitSuffix}`;
    return `${item.label}: ${beforeDisplay} -> ${afterDisplay}`;
  });

  return {
    changedCount: changedItems.length,
    changedFields,
    summaryText: parts.join("; ").slice(0, 500),
  };
}
