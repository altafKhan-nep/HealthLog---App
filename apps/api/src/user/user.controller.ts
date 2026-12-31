import { Response } from "express";
import bcrypt from "bcryptjs";
import { User } from "../auth/auth.model";
import { Visit } from "../visits/visit.model";
import { Hospital } from "../hospitals/hospital.model";
import { ShareLink } from "../shareLinks/shareLink.model";
import { CareCircleRequest } from "../careCircle/careCircleRequest.model";
import { AuditLog } from "../audit/auditLog.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { uploadToCloudinary, deleteFromCloudinary } from "../careCircle/config/cloudinary";
import { recordAudit } from "../audit/audit";
import {
  isStringWithin,
  isValidDate,
  MAX_PASSWORD_LENGTH,
  normalizeName,
} from "../utils/validation";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const GENDERS = new Set(["", "Male", "Female", "Other", "Prefer not to say"]);
const BLOOD_TYPES = new Set(["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);

/** GET /api/user/profile — get current user's profile */
export async function getProfile(req: AuthedRequest, res: Response) {
  try {
    const user = await User.findById(req.userId).select("-passwordHash -tokenVersion -profilePicturePublicId");
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user);
  } catch (err) {
    console.error("[user] get profile error:", err);
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
}

/** PUT /api/user/profile — update profile fields */
export async function updateProfile(req: AuthedRequest, res: Response) {
  try {
    const body = req.body ?? {};
    const { name, phone, dateOfBirth, gender, bloodType, emergencyContact } = body;
    const update: Record<string, any> = {};

    if (name !== undefined) {
      if (!isStringWithin(name, 1, 100)) return res.status(400).json({ error: "name must be 1–100 characters" });
      update.name = normalizeName(name);
    }

    if (phone !== undefined) {
      if (!isStringWithin(phone, 0, 30)) return res.status(400).json({ error: "phone must be at most 30 characters" });
      update.phone = phone.trim();
    }

    if (dateOfBirth !== undefined) {
      if (dateOfBirth === null || dateOfBirth === "") {
        update.dateOfBirth = null;
      } else {
        const parsed = isValidDate(dateOfBirth);
        if (!parsed) return res.status(400).json({ error: "Invalid dateOfBirth" });
        if (parsed.getFullYear() < 1900 || parsed.getTime() > Date.now()) {
          return res.status(400).json({ error: "dateOfBirth is out of range" });
        }
        update.dateOfBirth = parsed;
      }
    }

    if (gender !== undefined) {
      if (typeof gender !== "string" || !GENDERS.has(gender)) {
        return res.status(400).json({ error: "Invalid gender" });
      }
      update.gender = gender;
    }

    if (bloodType !== undefined) {
      if (typeof bloodType !== "string" || !BLOOD_TYPES.has(bloodType)) {
        return res.status(400).json({ error: "Invalid bloodType" });
      }
      update.bloodType = bloodType;
    }

    if (emergencyContact !== undefined) {
      if (!emergencyContact || typeof emergencyContact !== "object" || Array.isArray(emergencyContact)) {
        return res.status(400).json({ error: "Invalid emergencyContact" });
      }
      const limits: Record<string, number> = { name: 100, phone: 30, relationship: 60 };
      const clean: Record<string, string> = {};
      for (const [field, max] of Object.entries(limits)) {
        if (emergencyContact[field] !== undefined) {
          if (!isStringWithin(emergencyContact[field], 0, max)) {
            return res.status(400).json({ error: `Invalid emergencyContact.${field}` });
          }
          clean[field] = emergencyContact[field].trim();
        }
      }
      for (const [field, value] of Object.entries(clean)) {
        update[`emergencyContact.${field}`] = value;
      }
    }

    if (Object.keys(update).length === 0) {
      const current = await User.findById(req.userId).select("-passwordHash -tokenVersion -profilePicturePublicId");
      if (!current) return res.status(404).json({ error: "User not found" });
      return res.json(current);
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: update },
      { returnDocument: "after", runValidators: true }
    ).select("-passwordHash -tokenVersion -profilePicturePublicId");
    if (!user) return res.status(404).json({ error: "User not found" });
    await recordAudit("user.profile_updated", req, { userId: req.userId });
    return res.json(user);
  } catch (err) {
    console.error("[user] update profile error:", err);
    return res.status(500).json({ error: "Failed to update profile" });
  }
}

/** POST /api/user/profile/picture — upload profile picture (base64) */
export async function uploadProfilePicture(req: AuthedRequest, res: Response) {
  try {
    const { imageBase64, mimeType } = req.body ?? {};
    if (typeof imageBase64 !== "string" || !imageBase64.trim()) {
      return res.status(400).json({ error: "imageBase64 is required" });
    }

    let raw = imageBase64.trim();
    let mime = typeof mimeType === "string" && mimeType ? mimeType.toLowerCase() : "image/jpeg";
    const dataUrlMatch = raw.match(/^data:([\w/+.-]+);base64,(.*)$/s);
    if (dataUrlMatch) {
      mime = dataUrlMatch[1].toLowerCase();
      raw = dataUrlMatch[2];
    }
    if (!ALLOWED_IMAGE_TYPES.has(mime)) {
      return res.status(400).json({ error: "Unsupported image type" });
    }
    raw = raw.replace(/\s+/g, "");
    if (!raw || raw.length % 4 !== 0 || !BASE64_RE.test(raw)) {
      return res.status(400).json({ error: "Invalid image data" });
    }

    const fileBuffer = Buffer.from(raw, "base64");
    if (fileBuffer.length <= 0) return res.status(400).json({ error: "Image is empty" });
    if (fileBuffer.length > MAX_IMAGE_BYTES) {
      return res.status(400).json({ error: "Image must be smaller than 5MB" });
    }

    const existing = await User.findById(req.userId).select("profilePicturePublicId").lean();
    if (!existing) return res.status(404).json({ error: "User not found" });

    const { url, publicId } = await uploadToCloudinary(fileBuffer, mime);

    const user = await User.findByIdAndUpdate(
      req.userId,
      { profilePicture: url, profilePicturePublicId: publicId },
      { returnDocument: "after", runValidators: true }
    ).select("-passwordHash -tokenVersion -profilePicturePublicId");
    if (!user) return res.status(404).json({ error: "User not found" });

    const previousPublicId = existing.profilePicturePublicId;
    if (previousPublicId && previousPublicId !== publicId) {
      try {
        await deleteFromCloudinary(previousPublicId);
      } catch {
        console.error("[user] failed to delete previous profile picture");
      }
    }

    await recordAudit("user.picture_updated", req, { userId: req.userId });
    return res.json(user);
  } catch (err) {
    console.error("[user] upload picture error:", err);
    return res.status(500).json({ error: "Failed to upload picture" });
  }
}

/** GET /api/user/export — download all of the user's HealthLog data as JSON */
export async function exportUserData(req: AuthedRequest, res: Response) {
  try {
    const userId = req.userId!;
    const user = await User.findById(userId)
      .select("-passwordHash -tokenVersion -profilePicturePublicId -__v")
      .lean();
    if (!user) return res.status(404).json({ error: "User not found" });

    const [visits, hospitals, shareLinks, careCircleMembers, activity] = await Promise.all([
      Visit.find({ userId }).populate("hospitalId", "name location type").sort({ visitDate: -1 }).lean(),
      Hospital.find({ userId, isGlobal: false }).sort({ name: 1 }).lean(),
      ShareLink.find({ userId })
        .select("scope scopeParams oneTimeUse used expiresAt createdAt")
        .sort({ createdAt: -1 })
        .lean(),
      User.find({ _id: { $in: user.careCircleMembers || [] } }).select("name email").lean(),
      AuditLog.find({ userId }).sort({ createdAt: -1 }).limit(1000).lean(),
    ]);

    const { careCircleMembers: _memberIds, ...profile } = user as unknown as Record<string, unknown>;

    await recordAudit("user.exported", req, { userId });

    res.setHeader("Content-Disposition", `attachment; filename="healthlog-export-${userId}.json"`);
    return res.json({
      exportedAt: new Date().toISOString(),
      formatVersion: 1,
      profile,
      careCircleMembers,
      hospitals,
      visits,
      shareLinks,
      activity,
    });
  } catch (err) {
    console.error("[user] export error:", err);
    return res.status(500).json({ error: "Failed to export your data" });
  }
}

/** DELETE /api/user/account — permanently delete the account and all owned data */
export async function deleteAccount(req: AuthedRequest, res: Response) {
  try {
    const userId = req.userId!;
    const { password } = req.body ?? {};
    if (typeof password !== "string" || password.length === 0) {
      return res.status(400).json({ error: "Password is required to delete your account" });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(401).json({ error: "Incorrect password" });
    }

    const user = await User.findById(userId).select("passwordHash profilePicturePublicId");
    if (!user) return res.status(404).json({ error: "User not found" });

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      await recordAudit("user.account_delete_denied", req, { userId, metadata: { reason: "bad_password" } });
      return res.status(401).json({ error: "Incorrect password" });
    }

    const visits = await Visit.find({ userId })
      .select("attachments.cloudinaryPublicId attachments.fileType")
      .lean();
    const assets: Array<{ publicId: string; resourceType: "image" | "raw" }> = [];
    for (const visit of visits) {
      for (const attachment of visit.attachments || []) {
        if (attachment.cloudinaryPublicId) {
          assets.push({
            publicId: attachment.cloudinaryPublicId,
            resourceType: attachment.fileType?.startsWith("image/") ? "image" : "raw",
          });
        }
      }
    }
    if (user.profilePicturePublicId) {
      assets.push({ publicId: user.profilePicturePublicId, resourceType: "image" });
    }

    await Promise.all([
      Visit.deleteMany({ userId }),
      Hospital.deleteMany({ userId, isGlobal: false }),
      ShareLink.deleteMany({ userId }),
      CareCircleRequest.deleteMany({ $or: [{ ownerId: userId }, { requesterId: userId }] }),
      AuditLog.deleteMany({ userId }),
      User.updateMany({ careCircleMembers: userId }, { $pull: { careCircleMembers: userId } }),
      User.deleteOne({ _id: userId }),
    ]);

    for (const asset of assets) {
      try {
        await deleteFromCloudinary(asset.publicId, asset.resourceType);
      } catch {
        console.error("[user] failed to delete a Cloudinary asset during account deletion");
      }
    }

    await recordAudit("user.account_deleted", req, { metadata: { deletedUserId: userId } });
    return res.json({ message: "Account deleted" });
  } catch (err) {
    console.error("[user] delete account error:", err);
    return res.status(500).json({ error: "Failed to delete account" });
  }
}
