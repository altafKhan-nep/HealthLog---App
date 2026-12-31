import { Request, Response } from "express";
import { randomBytes } from "crypto";
import { ShareLink } from "./shareLink.model";
import { Visit } from "../visits/visit.model";
import { User } from "../auth/auth.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { getPublicBaseUrl } from "../config";
import { recordAudit } from "../audit/audit";
import { isValidObjectId, isValidDate } from "../utils/validation";

const TOKEN_RE = /^[a-f0-9]{24,128}$/;

export async function createShareLink(req: AuthedRequest, res: Response) {
  try {
    const { scope = "all", scopeParams = {}, expiresInDays } = req.body ?? {};

    if (!["all", "lastNVisits", "dateRange", "singleVisit"].includes(scope)) {
      return res.status(400).json({ error: "Invalid share scope" });
    }

    const requestedDays = Number(expiresInDays);
    const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), 365) : 30;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    let sanitizedParams: Record<string, unknown> = {};

    if (scope === "lastNVisits") {
      const lastN = Number(scopeParams?.lastN);
      if (!Number.isFinite(lastN) || lastN < 1) {
        return res.status(400).json({ error: "lastN must be a positive number" });
      }
      sanitizedParams = { lastN: Math.min(Math.trunc(lastN), 100) };
      if (scopeParams?.hospitalId !== undefined) {
        if (!isValidObjectId(scopeParams.hospitalId)) {
          return res.status(400).json({ error: "Invalid hospitalId" });
        }
        sanitizedParams.hospitalId = scopeParams.hospitalId;
      }
    } else if (scope === "dateRange") {
      const from = scopeParams?.from ? isValidDate(scopeParams.from) : null;
      const to = scopeParams?.to ? isValidDate(scopeParams.to) : null;
      if (scopeParams?.from && !from) return res.status(400).json({ error: "Invalid from date" });
      if (scopeParams?.to && !to) return res.status(400).json({ error: "Invalid to date" });
      if (from && to && from > to) {
        return res.status(400).json({ error: "from date must be before to date" });
      }
      if (from) sanitizedParams.from = from;
      if (to) sanitizedParams.to = to;
      if (scopeParams?.hospitalId !== undefined) {
        if (!isValidObjectId(scopeParams.hospitalId)) {
          return res.status(400).json({ error: "Invalid hospitalId" });
        }
        sanitizedParams.hospitalId = scopeParams.hospitalId;
      }
    } else if (scope === "singleVisit") {
      const { visitId } = scopeParams ?? {};
      if (!isValidObjectId(visitId)) {
        return res.status(400).json({ error: "A valid visitId is required" });
      }
      const visit = await Visit.findOne({ _id: visitId, userId: req.userId }).select("_id").lean();
      if (!visit) return res.status(404).json({ error: "Visit not found" });
      sanitizedParams = { visitId };
    }

    const token = randomBytes(32).toString("hex");
    const link = await ShareLink.create({
      userId: req.userId,
      scope,
      scopeParams: sanitizedParams,
      token,
      expiresAt,
    });

    await recordAudit("share_link.created", req, {
      userId: req.userId,
      metadata: { scope, linkId: link._id.toString() },
    });

    const publicBase = getPublicBaseUrl(`${req.protocol}://${req.get("host")}`);
    return res.status(201).json({
      ...link.toObject(),
      shareUrl: `${publicBase}/share/report/${token}`,
    });
  } catch (err) {
    console.error("[shareLinks] create error:", err);
    return res.status(500).json({ error: "Failed to create share link" });
  }
}

export async function createVisitShareLink(req: AuthedRequest, res: Response) {
  try {
    const { visitId, expiresInHours, expiresInMinutes } = req.body ?? {};
    if (!isValidObjectId(visitId)) return res.status(400).json({ error: "A valid visitId is required" });

    const visit = await Visit.findOne({ _id: visitId, userId: req.userId }).select("_id").lean();
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const requestedMinutes = Number(expiresInMinutes);
    const requestedHours = Number(expiresInHours);
    let totalMinutes: number;
    if (Number.isFinite(requestedMinutes) && requestedMinutes > 0) {
      totalMinutes = Math.min(Math.max(Math.trunc(requestedMinutes), 15), 1440);
    } else {
      const hours = Number.isFinite(requestedHours) && requestedHours > 0 ? requestedHours : 24;
      totalMinutes = Math.min(Math.max(Math.round(hours), 1), 168) * 60;
    }

    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + totalMinutes * 60 * 1000);

    const link = await ShareLink.create({
      userId: req.userId,
      scope: "singleVisit",
      scopeParams: { visitId },
      token,
      oneTimeUse: true,
      used: false,
      expiresAt,
    });

    await recordAudit("share_link.visit_created", req, {
      userId: req.userId,
      metadata: { visitId, linkId: link._id.toString() },
    });

    const publicBase = getPublicBaseUrl(`${req.protocol}://${req.get("host")}`);
    const shareUrl = `${publicBase}/share/report/${token}`;

    return res.status(201).json({
      shareUrl,
      token,
      expiresAt,
      expiresInMinutes: totalMinutes,
      linkId: link._id,
    });
  } catch (err) {
    console.error("[shareLinks] create visit link error:", err);
    return res.status(500).json({ error: "Failed to create share link" });
  }
}

export async function listShareLinks(req: AuthedRequest, res: Response) {
  try {
    const links = await ShareLink.find({ userId: req.userId }).sort({ createdAt: -1 });
    return res.json(links);
  } catch (err) {
    console.error("[shareLinks] list error:", err);
    return res.status(500).json({ error: "Failed to fetch share links" });
  }
}

export async function revokeShareLink(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid link id" });
    }
    const link = await ShareLink.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!link) return res.status(404).json({ error: "Share link not found" });
    await recordAudit("share_link.revoked", req, {
      userId: req.userId,
      metadata: { linkId: String(link._id) },
    });
    return res.json({ message: "Share link revoked" });
  } catch (err) {
    console.error("[shareLinks] revoke error:", err);
    return res.status(500).json({ error: "Failed to revoke share link" });
  }
}

export async function getSharedVisits(req: Request, res: Response) {
  res.set("Cache-Control", "no-store");
  try {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) {
      return res.status(404).json({ error: "Share link not found" });
    }

    const link = await ShareLink.findOne({ token }).lean();
    if (!link) return res.status(404).json({ error: "Share link not found or expired" });
    if (link.expiresAt < new Date()) return res.status(410).json({ error: "Share link has expired" });
    if (link.oneTimeUse && link.used) {
      return res.status(410).json({ error: "This link has already been used" });
    }

    const filter: Record<string, unknown> = { userId: link.userId };
    let limit: number | null = null;

    if (link.scope === "singleVisit") {
      const visitId = (link.scopeParams as any)?.visitId;
      if (!isValidObjectId(visitId)) return res.status(404).json({ error: "Visit not found" });
      filter._id = visitId;
    } else if (link.scope === "lastNVisits") {
      const lastN = Number((link.scopeParams as any)?.lastN);
      if (Number.isFinite(lastN) && lastN > 0) {
        limit = Math.min(Math.max(Math.trunc(lastN), 1), 100);
      }
      const hospitalId = (link.scopeParams as any)?.hospitalId;
      if (hospitalId) {
        if (!isValidObjectId(hospitalId)) return res.status(404).json({ error: "No visits found" });
        filter.hospitalId = hospitalId;
      }
    } else if (link.scope === "dateRange") {
      const visitDate: Record<string, Date> = {};
      if ((link.scopeParams as any)?.from) visitDate.$gte = new Date((link.scopeParams as any).from);
      if ((link.scopeParams as any)?.to) visitDate.$lte = new Date((link.scopeParams as any).to);
      if (Object.keys(visitDate).length > 0) filter.visitDate = visitDate;
      if ((link.scopeParams as any)?.hospitalId) filter.hospitalId = (link.scopeParams as any).hospitalId;
    }

    let query = Visit.find(filter).populate("hospitalId", "name location").sort({ visitDate: -1 });
    if (limit) query = query.limit(limit);
    const visits = await query.lean();

    if (link.scope === "singleVisit" && visits.length === 0) {
      return res.status(404).json({ error: "Visit not found" });
    }

    if (link.oneTimeUse) {
      const consumed = await ShareLink.findOneAndUpdate(
        { _id: link._id, used: false, expiresAt: { $gt: new Date() } },
        { $set: { used: true } }
      );
      if (!consumed) {
        return res.status(410).json({ error: "This link has already been used" });
      }
    }

    const owner = await User.findById(link.userId).select("name").lean();
    const publicVisits = visits.map((visit: any) => ({
      _id: visit._id,
      hospitalId: visit.hospitalId,
      visitDate: visit.visitDate,
      doctorName: visit.doctorName,
      tag: visit.tag,
      status: visit.status,
      attachments: Array.isArray(visit.attachments)
        ? visit.attachments
            .filter((att: any) => typeof att?.fileUrl === "string" && /^https?:\/\//i.test(att.fileUrl))
            .map((att: any) => ({
              fileUrl: att.fileUrl,
              fileType: typeof att.fileType === "string" ? att.fileType : "",
              name: typeof att.name === "string" ? att.name : "",
              size: typeof att.size === "number" ? att.size : 0,
            }))
        : [],
      extractedFields: {
        diagnosis: visit.extractedFields?.diagnosis ?? null,
        medication: visit.extractedFields?.medication ?? null,
        plainLanguageSummary: visit.extractedFields?.plainLanguageSummary ?? null,
        testResults: Array.isArray(visit.extractedFields?.testResults)
          ? visit.extractedFields.testResults
          : [],
      },
    }));

    return res.json({
      visits: publicVisits,
      ownerName: owner?.name || "HealthLog user",
      oneTimeUse: !!link.oneTimeUse,
      expiresAt: link.expiresAt,
    });
  } catch (err) {
    console.error("[shareLinks] public fetch error:", err);
    return res.status(500).json({ error: "Failed to fetch shared visits" });
  }
}
