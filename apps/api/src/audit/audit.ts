import { Request } from "express";
import { AuditLog } from "./auditLog.model";

type MetadataValue = string | number | boolean | null;

const MAX_METADATA_KEYS = 20;
const MAX_METADATA_STRING = 200;

function sanitizeMetadata(input: Record<string, unknown> | undefined): Record<string, MetadataValue> {
  const clean: Record<string, MetadataValue> = {};
  if (!input || typeof input !== "object") return clean;

  for (const [key, value] of Object.entries(input).slice(0, MAX_METADATA_KEYS)) {
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(key)) continue;
    if (typeof value === "string") {
      clean[key] = value.slice(0, MAX_METADATA_STRING);
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      clean[key] = value;
    }
  }
  return clean;
}

/**
 * Persist a non-blocking security/activity record. Audit failures must never
 * break the request being audited, and metadata is restricted to short scalar
 * values so health data or secrets are not accidentally written to logs.
 */
export async function recordAudit(
  action: string,
  req: Request,
  options: { userId?: string | null; metadata?: Record<string, unknown> } = {}
): Promise<void> {
  try {
    const forwarded = req.headers["x-forwarded-for"];
    const ip = (req.ip || (typeof forwarded === "string" ? forwarded.split(",")[0] : "") || "").trim();
    const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "";

    await AuditLog.create({
      userId: options.userId || null,
      action,
      ip: ip.slice(0, 64),
      userAgent: userAgent.slice(0, 300),
      metadata: sanitizeMetadata(options.metadata),
    });
  } catch {
    // Never fail the primary operation because audit logging failed.
  }
}
