const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isValidEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
}

export function isValidObjectId(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_RE.test(value);
}

export function isStringWithin(value: unknown, min: number, max: number): value is string {
  return typeof value === "string" && value.trim().length >= min && value.trim().length <= max;
}

export function isValidDate(value: unknown): Date | null {
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const VISIT_TAGS = ["consultation", "lab_test", "prescription", "vaccination", "surgery", "other"] as const;
export type VisitTag = (typeof VISIT_TAGS)[number];

export function isVisitTag(value: unknown): value is VisitTag {
  return typeof value === "string" && (VISIT_TAGS as readonly string[]).includes(value);
}

const VISIT_STATUSES = ["processing", "ready", "failed"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export function isVisitStatus(value: unknown): value is VisitStatus {
  return typeof value === "string" && (VISIT_STATUSES as readonly string[]).includes(value);
}

const HOSPITAL_TYPES = ["hospital", "clinic"] as const;
export type HospitalType = (typeof HOSPITAL_TYPES)[number];

export function isHospitalType(value: unknown): value is HospitalType {
  return typeof value === "string" && (HOSPITAL_TYPES as readonly string[]).includes(value);
}

export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

/** Reference ranges can look like "70-100", "0.4 - 4.0", "<200", ">40", "<=5", ">=3". */
export type RangeStatus = "normal" | "high" | "low" | "unknown";

export function parseReferenceRange(
  referenceRange?: string | null
): { min?: number; max?: number; exclusiveMin?: boolean; exclusiveMax?: boolean } | null {
  if (!referenceRange || typeof referenceRange !== "string") return null;
  const raw = referenceRange.trim().replace(/\u2013|\u2014/g, "-").replace(/,/g, "");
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
    return { max: Number(upper[2]), exclusiveMax: upper[1] === "<" };
  }

  const lower = raw.match(/^(>=|>)\s*([+-]?\d+(?:\.\d+)?)$/);
  if (lower) {
    return { min: Number(lower[2]), exclusiveMin: lower[1] === ">" };
  }

  return null;
}

export function classifyValue(value: number, referenceRange?: string | null): RangeStatus {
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
