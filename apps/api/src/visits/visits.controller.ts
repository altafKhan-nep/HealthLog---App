import { Response } from "express";
import mongoose from "mongoose";
import { Hospital } from "../hospitals/hospital.model";
import { Visit } from "./visit.model";
import { User } from "../auth/auth.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { uploadToCloudinary, deleteFromCloudinary } from "../careCircle/config/cloudinary";
import { enqueueReportProcessing } from "./processing";
import { recordAudit } from "../audit/audit";
import {
  isStringWithin,
  isValidDate,
  isValidObjectId,
  isVisitStatus,
  isVisitTag,
} from "../utils/validation";

const MAX_BATCH_FILES = 20;
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/pdf",
]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function cloudinaryResourceType(fileType: string): "image" | "raw" {
  return fileType.startsWith("image/") ? "image" : "raw";
}

function validateUpload(mimeType: string, byteLength: number): string | null {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return `Unsupported file type: ${mimeType}`;
  }
  if (byteLength <= 0) {
    return "File is empty";
  }
  if (byteLength > MAX_FILE_BYTES) {
    return `File exceeds the ${Math.round(MAX_FILE_BYTES / (1024 * 1024))}MB limit`;
  }
  return null;
}

/** Decode a base64 payload (with optional data: URL prefix) and validate its MIME type. */
function decodeBase64Upload(
  value: unknown,
  fallbackMimeType: unknown
): { fileBuffer: Buffer; mimeType: string } | { error: string } {
  if (typeof value !== "string" || !value.trim()) return { error: "No file provided" };

  let raw = value.trim();
  let mimeType = typeof fallbackMimeType === "string" && fallbackMimeType ? fallbackMimeType : "image/jpeg";
  const dataUrlMatch = raw.match(/^data:([\w/+.-]+);base64,(.*)$/s);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1];
    raw = dataUrlMatch[2];
  }

  mimeType = mimeType.toLowerCase().trim();
  raw = raw.replace(/\s+/g, "");
  if (!raw || raw.length % 4 !== 0 || !BASE64_RE.test(raw)) {
    return { error: "File data is not valid base64" };
  }

  const estimatedBytes = Math.floor((raw.length * 3) / 4) - (raw.endsWith("==") ? 2 : raw.endsWith("=") ? 1 : 0);
  const mimeError = mimeType ? null : "Missing file type";
  if (mimeError) return { error: mimeError };
  const sizeError = validateUpload(mimeType, estimatedBytes);
  if (sizeError) return { error: sizeError };

  const fileBuffer = Buffer.from(raw, "base64");
  const finalError = validateUpload(mimeType, fileBuffer.length);
  if (finalError) return { error: finalError };

  return { fileBuffer, mimeType };
}

async function canViewVisitOf(viewerId: string, ownerId: string): Promise<boolean> {
  if (viewerId === ownerId) return true;
  const owner = await User.findById(ownerId).select("careCircleMembers").lean();
  return !!owner?.careCircleMembers?.some((id) => id.toString() === viewerId);
}

async function recomputeHospitalStats(hospitalId: mongoose.Types.ObjectId | string) {
  const stats = await Visit.aggregate([
    { $match: { hospitalId: new mongoose.Types.ObjectId(String(hospitalId)) } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        first: { $min: "$visitDate" },
        last: { $max: "$visitDate" },
      },
    },
  ]);
  const s = stats[0];
  if (!s) {
    await Hospital.updateOne(
      { _id: hospitalId },
      { $set: { visitCount: 0 }, $unset: { firstVisitDate: 1, lastVisitDate: 1 } }
    );
  } else {
    await Hospital.updateOne(
      { _id: hospitalId },
      { $set: { visitCount: s.count, firstVisitDate: s.first, lastVisitDate: s.last } }
    );
  }
}

/** POST /api/visits — create a new visit */
export async function createVisit(req: AuthedRequest, res: Response) {
  try {
    const { hospitalId, visitDate, doctorName, reason, tag } = req.body ?? {};
    if (!isValidObjectId(hospitalId)) {
      return res.status(400).json({ error: "A valid hospitalId is required" });
    }
    const parsedDate = isValidDate(visitDate);
    if (!parsedDate) {
      return res.status(400).json({ error: "A valid visitDate is required" });
    }
    if (parsedDate.getFullYear() < 1900 || parsedDate.getFullYear() > 2100) {
      return res.status(400).json({ error: "visitDate is out of range" });
    }
    if (tag !== undefined && !isVisitTag(tag)) {
      return res.status(400).json({ error: "Invalid visit tag" });
    }
    if (doctorName !== undefined && !isStringWithin(doctorName, 0, 150)) {
      return res.status(400).json({ error: "doctorName is too long" });
    }
    if (reason !== undefined && !isStringWithin(reason, 0, 2000)) {
      return res.status(400).json({ error: "reason is too long" });
    }

    const hospital = await Hospital.findOne({
      _id: hospitalId,
      $or: [{ isGlobal: true }, { userId: req.userId }],
    });
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });

    const visit = await Visit.create({
      userId: req.userId,
      hospitalId,
      visitDate: parsedDate,
      doctorName: doctorName ? doctorName.trim() : "",
      reason: reason ? reason.trim() : "",
      tag: tag || "other",
      status: "ready",
      entryMethod: "manual",
    });

    await Hospital.findByIdAndUpdate(hospitalId, {
      $inc: { visitCount: 1 },
      $max: { lastVisitDate: parsedDate },
      $min: { firstVisitDate: parsedDate },
    });

    await recordAudit("visit.created", req, {
      userId: req.userId,
      metadata: { visitId: visit._id.toString() },
    });

    const populated = await visit.populate("hospitalId", "name location type");
    return res.status(201).json(populated);
  } catch (err) {
    console.error("[visits] create error:", err);
    return res.status(500).json({ error: "Failed to create visit" });
  }
}

/** POST /api/visits/:id/attachments — upload a photo/PDF (base64 or multipart) */
export async function uploadAttachment(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }
    const visit = await Visit.findOne({ _id: req.params.id, userId: req.userId });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    let fileBuffer: Buffer;
    let mimeType: string;

    if (req.body?.imageBase64) {
      const decoded = decodeBase64Upload(req.body.imageBase64, req.body.mimeType);
      if ("error" in decoded) return res.status(400).json({ error: decoded.error });
      fileBuffer = decoded.fileBuffer;
      mimeType = decoded.mimeType;
    } else if (req.file) {
      fileBuffer = req.file.buffer;
      mimeType = (req.file.mimetype || "").toLowerCase();
      const validateErr = validateUpload(mimeType, fileBuffer.length);
      if (validateErr) return res.status(400).json({ error: validateErr });
    } else {
      return res.status(400).json({ error: "No file provided" });
    }

    const { url, publicId } = await uploadToCloudinary(fileBuffer, mimeType);

    const rawName = req.body?.name ?? req.file?.originalname;
    const name = typeof rawName === "string" ? rawName.trim().slice(0, 200) : "";

    visit.attachments.push({
      fileUrl: url,
      fileType: mimeType,
      cloudinaryPublicId: publicId,
      name,
      size: fileBuffer.length,
    });
    visit.status = "processing";
    visit.entryMethod = "scan";
    visit.processingVersion = (visit.processingVersion ?? 0) + 1;
    await visit.save();

    enqueueReportProcessing({
      visitId: visit._id.toString(),
      fileUrl: url,
      fileType: mimeType,
      version: visit.processingVersion,
      fileBuffer,
    });

    await recordAudit("visit.attachment_uploaded", req, {
      userId: req.userId,
      metadata: { visitId: visit._id.toString(), fileType: mimeType },
    });

    return res.json(visit);
  } catch (err) {
    console.error("[visits] attachment error:", err);
    return res.status(500).json({ error: "Failed to upload attachment" });
  }
}

/** POST /api/visits/:id/attachments/batch — upload multiple files (base64 array) */
export async function uploadBatchAttachments(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }
    const visit = await Visit.findOne({ _id: req.params.id, userId: req.userId });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const { files } = req.body ?? {};
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ error: "files array is required" });
    }
    if (files.length > MAX_BATCH_FILES) {
      return res.status(400).json({ error: `You can upload a maximum of ${MAX_BATCH_FILES} files at once` });
    }

    const uploaded: Array<{
      fileUrl: string;
      fileType: string;
      cloudinaryPublicId: string;
      name: string;
      size: number;
    }> = [];
    const toProcess: Array<{ url: string; mimeType: string; fileBuffer: Buffer }> = [];
    const rejected: string[] = [];

    for (const file of files) {
      try {
        if (!file || typeof file !== "object") {
          rejected.push("Invalid file entry");
          continue;
        }
        const decoded = decodeBase64Upload(file.imageBase64, file.mimeType);
        if ("error" in decoded) {
          rejected.push(decoded.error);
          continue;
        }

        const { url, publicId } = await uploadToCloudinary(decoded.fileBuffer, decoded.mimeType);
        const name = typeof file.name === "string" ? file.name.trim().slice(0, 200) : "";
        uploaded.push({
          fileUrl: url,
          fileType: decoded.mimeType,
          cloudinaryPublicId: publicId,
          name,
          size: decoded.fileBuffer.length,
        });
        toProcess.push({ url, mimeType: decoded.mimeType, fileBuffer: decoded.fileBuffer });
      } catch (fileErr) {
        console.error("[batch] failed to upload file:", fileErr);
        rejected.push("Upload failed");
      }
    }

    if (uploaded.length === 0) {
      return res.status(400).json({ error: rejected[0] || "All file uploads failed" });
    }

    visit.attachments.push(...uploaded);
    visit.status = "processing";
    visit.entryMethod = "scan";
    visit.processingVersion = (visit.processingVersion ?? 0) + 1;
    await visit.save();

    const visitIdStr = visit._id.toString();
    for (const p of toProcess) {
      enqueueReportProcessing({
        visitId: visitIdStr,
        fileUrl: p.url,
        fileType: p.mimeType,
        version: visit.processingVersion,
        fileBuffer: p.fileBuffer,
      });
    }

    await recordAudit("visit.attachments_uploaded", req, {
      userId: req.userId,
      metadata: { visitId: visitIdStr, count: uploaded.length },
    });

    const populated = await visit.populate("hospitalId", "name location type");
    return res.json({
      ...populated.toObject(),
      uploadedCount: uploaded.length,
      rejected,
    });
  } catch (err) {
    console.error("[visits] batch attachment error:", err);
    return res.status(500).json({ error: "Failed to upload attachments" });
  }
}

/** GET /api/visits — timeline with filters */
export async function listVisits(req: AuthedRequest, res: Response) {
  try {
    const { from, to, hospitalId, tag, status, limit, skip } = req.query;
    const filter: Record<string, any> = { userId: req.userId };

    if (from !== undefined || to !== undefined) {
      const fromDate = from !== undefined ? isValidDate(from) : null;
      const toDate = to !== undefined ? isValidDate(to) : null;
      if ((from !== undefined && !fromDate) || (to !== undefined && !toDate)) {
        return res.status(400).json({ error: "Invalid date filter" });
      }
      if (fromDate && toDate && fromDate > toDate) {
        return res.status(400).json({ error: "from date must be before to date" });
      }
      filter.visitDate = {};
      if (fromDate) filter.visitDate.$gte = fromDate;
      if (toDate) filter.visitDate.$lte = toDate;
    }
    if (hospitalId !== undefined) {
      if (!isValidObjectId(hospitalId)) return res.status(400).json({ error: "Invalid hospitalId" });
      filter.hospitalId = hospitalId;
    }
    if (tag !== undefined) {
      if (!isVisitTag(tag)) return res.status(400).json({ error: "Invalid tag filter" });
      filter.tag = tag;
    }
    if (status !== undefined) {
      if (!isVisitStatus(status)) return res.status(400).json({ error: "Invalid status filter" });
      filter.status = status;
    }

    const parsedLimit = limit !== undefined ? Number(limit) : NaN;
    const parsedSkip = skip !== undefined ? Number(skip) : 0;
    if (limit !== undefined && (!Number.isFinite(parsedLimit) || parsedLimit < 1)) {
      return res.status(400).json({ error: "Invalid limit" });
    }
    if (!Number.isFinite(parsedSkip) || parsedSkip < 0) {
      return res.status(400).json({ error: "Invalid skip" });
    }

    let query = Visit.find(filter).populate("hospitalId", "name location type").sort({ visitDate: -1 });
    if (limit !== undefined) query = query.skip(Math.trunc(parsedSkip)).limit(Math.min(Math.trunc(parsedLimit), 500));

    const visits = await query;
    return res.json(visits);
  } catch (err) {
    console.error("[visits] list error:", err);
    return res.status(500).json({ error: "Failed to fetch visits" });
  }
}

/** GET /api/visits/:id — visit detail (owner or approved care-circle member) */
export async function getVisit(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }

    const visit = await Visit.findById(req.params.id).populate({
      path: "hospitalId",
      select: "name location type isGlobal",
    });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const allowed = await canViewVisitOf(req.userId!, visit.userId.toString());
    if (!allowed) return res.status(404).json({ error: "Visit not found" });

    return res.json(visit);
  } catch (err) {
    console.error("[visits] get error:", err);
    return res.status(500).json({ error: "Failed to fetch visit" });
  }
}

/** PUT /api/visits/:id — update a visit */
export async function updateVisit(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }
    const visit = await Visit.findOne({ _id: req.params.id, userId: req.userId });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const { hospitalId, visitDate, doctorName, reason, tag } = req.body ?? {};

    if (hospitalId !== undefined && !isValidObjectId(hospitalId)) {
      return res.status(400).json({ error: "Invalid hospitalId" });
    }
    const parsedDate = visitDate !== undefined ? isValidDate(visitDate) : null;
    if (visitDate !== undefined && !parsedDate) {
      return res.status(400).json({ error: "Invalid visitDate" });
    }
    if (tag !== undefined && !isVisitTag(tag)) {
      return res.status(400).json({ error: "Invalid visit tag" });
    }
    if (doctorName !== undefined && !isStringWithin(doctorName, 0, 150)) {
      return res.status(400).json({ error: "doctorName is too long" });
    }
    if (reason !== undefined && !isStringWithin(reason, 0, 2000)) {
      return res.status(400).json({ error: "reason is too long" });
    }

    const oldHospitalId = visit.hospitalId.toString();
    const hospitalChanged = hospitalId !== undefined && hospitalId !== oldHospitalId;

    if (hospitalChanged) {
      const targetHospital = await Hospital.findOne({
        _id: hospitalId,
        $or: [{ isGlobal: true }, { userId: req.userId }],
      });
      if (!targetHospital) return res.status(404).json({ error: "Hospital not found" });
      visit.hospitalId = new mongoose.Types.ObjectId(hospitalId);
    }

    if (parsedDate) visit.visitDate = parsedDate;
    if (doctorName !== undefined) visit.doctorName = doctorName.trim();
    if (reason !== undefined) visit.reason = reason.trim();
    if (tag !== undefined) visit.tag = tag;

    await visit.save();

    if (hospitalChanged) {
      await recomputeHospitalStats(oldHospitalId);
      await recomputeHospitalStats(hospitalId);
    } else if (parsedDate) {
      await recomputeHospitalStats(oldHospitalId);
    }

    await recordAudit("visit.updated", req, {
      userId: req.userId,
      metadata: { visitId: visit._id.toString() },
    });

    const populated = await visit.populate("hospitalId", "name location type");
    return res.json(populated);
  } catch (err) {
    console.error("[visits] update error:", err);
    return res.status(500).json({ error: "Failed to update visit" });
  }
}

/** DELETE /api/visits/:id — delete a visit and its attachments */
export async function deleteVisit(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }
    const visit = await Visit.findOne({ _id: req.params.id, userId: req.userId });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const hospitalId = visit.hospitalId;
    await Visit.deleteOne({ _id: visit._id });

    for (const att of visit.attachments) {
      try {
        await deleteFromCloudinary(att.cloudinaryPublicId, cloudinaryResourceType(att.fileType));
      } catch (e) {
        console.error("[visits] failed to delete attachment:", att.cloudinaryPublicId);
      }
    }

    await recomputeHospitalStats(hospitalId);
    await recordAudit("visit.deleted", req, {
      userId: req.userId,
      metadata: { visitId: visit._id.toString() },
    });
    return res.json({ message: "Visit deleted" });
  } catch (err) {
    console.error("[visits] delete error:", err);
    return res.status(500).json({ error: "Failed to delete visit" });
  }
}

/** DELETE /api/visits/:id/attachments/:attIndex — delete a single attachment */
export async function deleteAttachment(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid visit id" });
    }
    if (!/^\d+$/.test(req.params.attIndex)) {
      return res.status(400).json({ error: "Invalid attachment index" });
    }
    const visit = await Visit.findOne({ _id: req.params.id, userId: req.userId });
    if (!visit) return res.status(404).json({ error: "Visit not found" });

    const attIndex = parseInt(req.params.attIndex, 10);
    if (attIndex < 0 || attIndex >= visit.attachments.length) {
      return res.status(400).json({ error: "Invalid attachment index" });
    }

    const [attachment] = visit.attachments.splice(attIndex, 1);

    if (attachment?.cloudinaryPublicId) {
      try {
        await deleteFromCloudinary(
          attachment.cloudinaryPublicId,
          cloudinaryResourceType(attachment.fileType || "")
        );
      } catch (e) {
        console.error("[visits] failed to delete attachment from cloudinary:", attachment.cloudinaryPublicId);
      }
    }

    // Bump the version so any in-flight processing of the deleted file cannot
    // write results after this request completes.
    visit.processingVersion = (visit.processingVersion ?? 0) + 1;
    visit.extractedFields = {
      diagnosis: null,
      medication: null,
      plainLanguageSummary: null,
      testResults: [],
    };

    const remaining = visit.attachments[0];
    if (remaining) {
      // Re-run extraction against the remaining source document so the stored
      // summary/results never describe a file the user just deleted.
      visit.status = "processing";
      visit.entryMethod = "scan";
      await visit.save();
      enqueueReportProcessing({
        visitId: visit._id.toString(),
        fileUrl: remaining.fileUrl,
        fileType: remaining.fileType,
        version: visit.processingVersion,
      });
    } else {
      visit.status = "ready";
      await visit.save();
    }

    await recordAudit("visit.attachment_deleted", req, {
      userId: req.userId,
      metadata: { visitId: visit._id.toString(), attachmentIndex: attIndex },
    });

    const populated = await visit.populate({ path: "hospitalId", select: "name location type isGlobal" });
    return res.json(populated);
  } catch (err) {
    console.error("[visits] delete attachment error:", err);
    return res.status(500).json({ error: "Failed to delete attachment" });
  }
}
