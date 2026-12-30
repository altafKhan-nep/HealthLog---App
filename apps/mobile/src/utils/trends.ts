export type TrendStatus = "normal" | "high" | "low" | "unknown";

export interface ParsedRange {
  min?: number;
  max?: number;
  exclusiveMin?: boolean;
  exclusiveMax?: boolean;
}

export function parseReferenceRange(referenceRange?: string | null): ParsedRange | null {
  if (!referenceRange || typeof referenceRange !== "string") return null;
  const raw = referenceRange
    .trim()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/,/g, "");
  if (!raw) return null;

  const rangeMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)\s*-\s*([+-]?\d+(?:\.\d+)?)$/);
  if (rangeMatch) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return null;
    return { min, max };
  }

  const upper = raw.match(/^(<=|<)\s*([+-]?\d+(?:\.\d+)?)$/);
  if (upper) {
    const max = Number(upper[2]);
    return Number.isFinite(max) ? { max, exclusiveMax: upper[1] === "<" } : null;
  }

  const lower = raw.match(/^(>=|>)\s*([+-]?\d+(?:\.\d+)?)$/);
  if (lower) {
    const min = Number(lower[2]);
    return Number.isFinite(min) ? { min, exclusiveMin: lower[1] === ">" } : null;
  }

  return null;
}

export function classifyValue(value: number, referenceRange?: string | null): TrendStatus {
  if (!Number.isFinite(value)) return "unknown";
  const range = parseReferenceRange(referenceRange);
  if (!range) return "unknown";
  if (range.min !== undefined) {
    if (range.exclusiveMin ? value <= range.min : value < range.min) return "low";
  }
  if (range.max !== undefined) {
    if (range.exclusiveMax ? value >= range.max : value > range.max) return "high";
  }
  return "normal";
}

export function statusLabelFor(status: TrendStatus): string {
  switch (status) {
    case "normal":
      return "Normal";
    case "high":
      return "High";
    case "low":
      return "Low";
    default:
      return "Unknown";
  }
}
