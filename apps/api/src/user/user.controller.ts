import { Response } from "express";
import { User } from "../auth/auth.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { uploadToCloudinary } from "../careCircle/config/cloudinary";
import { isStringWithin, isValidDate, normalizeName } from "../utils/validation";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const GENDERS = new Set(["", "Male", "Female", "Other", "Prefer not to say"]);
const BLOOD_TYPES = new Set(["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);

/** GET /api/user/profile — get current user's profile */
export async function getProfile(req: AuthedRequest, res: Response) {
  try {
    const user = await User.findById(req.userId).select("-passwordHash");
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
      const current = await User.findById(req.userId).select("-passwordHash");
      if (!current) return res.status(404).json({ error: "User not found" });
      return res.json(current);
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: update },
      { returnDocument: "after", runValidators: true }
    ).select("-passwordHash");
    if (!user) return res.status(404).json({ error: "User not found" });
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

    const { url } = await uploadToCloudinary(fileBuffer, mime);

    const user = await User.findByIdAndUpdate(
      req.userId,
      { profilePicture: url },
      { returnDocument: "after", runValidators: true }
    ).select("-passwordHash");
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user);
  } catch (err) {
    console.error("[user] upload picture error:", err);
    return res.status(500).json({ error: "Failed to upload picture" });
  }
}
