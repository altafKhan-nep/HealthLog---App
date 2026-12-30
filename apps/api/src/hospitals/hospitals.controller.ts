import { Response } from "express";
import { Hospital } from "./hospital.model";
import { Visit } from "../visits/visit.model";
import { AuthedRequest } from "../middleware/requireAuth";
import {
  HospitalType,
  isHospitalType,
  isNonEmptyString,
  isStringWithin,
  isValidObjectId,
  normalizeName,
} from "../utils/validation";

const HOSPITAL_NAME_MAX = 150;
const LOCATION_MAX = 300;

interface ValidatedHospitalFields {
  error?: string;
  name?: string;
  type?: HospitalType;
  location?: string;
}

function validateHospitalFields(body: any, requireName: boolean): ValidatedHospitalFields {
  const out: ValidatedHospitalFields = {};

  if (requireName || body?.name !== undefined) {
    if (!isStringWithin(body?.name, 1, HOSPITAL_NAME_MAX)) {
      return { error: `Hospital name is required and must be at most ${HOSPITAL_NAME_MAX} characters` };
    }
    out.name = normalizeName(body.name);
  }
  if (body?.type !== undefined) {
    if (!isHospitalType(body.type)) return { error: "Invalid hospital type" };
    out.type = body.type;
  }
  if (body?.location !== undefined) {
    if (!isStringWithin(body.location, 0, LOCATION_MAX)) {
      return { error: `location must be at most ${LOCATION_MAX} characters` };
    }
    out.location = body.location.trim();
  }
  return out;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** GET /api/hospitals — list global hospitals + user's hospitals */
export async function listHospitals(req: AuthedRequest, res: Response) {
  try {
    const hospitals = await Hospital.find({
      $or: [{ isGlobal: true }, { userId: req.userId }],
    }).sort({ isGlobal: -1, lastVisitDate: -1 });
    return res.json(hospitals);
  } catch (err) {
    console.error("[hospitals] list error:", err);
    return res.status(500).json({ error: "Failed to fetch hospitals" });
  }
}

/** GET /api/hospitals/visited — only hospitals the user has actually visited */
export async function listVisitedHospitals(req: AuthedRequest, res: Response) {
  try {
    const visitedHospitalIds = await Visit.distinct("hospitalId", { userId: req.userId });
    const hospitals = await Hospital.find({ _id: { $in: visitedHospitalIds } }).sort({ lastVisitDate: -1 });
    return res.json(hospitals);
  } catch (err) {
    console.error("[hospitals] visited list error:", err);
    return res.status(500).json({ error: "Failed to fetch visited hospitals" });
  }
}

/** POST /api/hospitals — create a new hospital (user-specific) */
export async function createHospital(req: AuthedRequest, res: Response) {
  try {
    const body = req.body ?? {};
    if (!isNonEmptyString(body.name)) return res.status(400).json({ error: "Hospital name is required" });

    const parsed = validateHospitalFields(body, true);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const existing = await Hospital.findOne({
      userId: req.userId,
      name: { $regex: `^${escapeRegex(parsed.name!)}$`, $options: "i" },
    });
    if (existing) return res.status(409).json({ error: "Hospital already exists", hospital: existing });

    const hospital = await Hospital.create({
      userId: req.userId,
      name: parsed.name,
      type: parsed.type || "hospital",
      location: parsed.location || "",
      isGlobal: false,
    });
    return res.status(201).json(hospital);
  } catch (err: any) {
    if (err?.code === 11000) {
      const name = isNonEmptyString(req.body?.name) ? normalizeName(req.body.name) : "";
      const hospital = name
        ? await Hospital.findOne({ userId: req.userId, name: { $regex: `^${escapeRegex(name)}$`, $options: "i" } })
        : null;
      return res.status(409).json({ error: "Hospital already exists", hospital });
    }
    console.error("[hospitals] create error:", err);
    return res.status(500).json({ error: "Failed to create hospital" });
  }
}

/** PUT /api/hospitals/:id — update a user-owned (non-global) hospital */
export async function updateHospital(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid hospital id" });
    const hospital = await Hospital.findOne({ _id: req.params.id, userId: req.userId, isGlobal: false });
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });

    const body = req.body ?? {};
    const parsed = validateHospitalFields(body, false);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    if (parsed.name && parsed.name.toLowerCase() !== hospital.name.toLowerCase()) {
      const dup = await Hospital.findOne({
        userId: req.userId,
        name: { $regex: `^${escapeRegex(parsed.name)}$`, $options: "i" },
        _id: { $ne: hospital._id },
      });
      if (dup) return res.status(409).json({ error: "You already have a hospital with that name" });
    }

    if (parsed.name !== undefined) hospital.name = parsed.name;
    if (parsed.type !== undefined) hospital.type = parsed.type as "hospital" | "clinic";
    if (parsed.location !== undefined) hospital.location = parsed.location;

    await hospital.save();
    return res.json(hospital);
  } catch (err: any) {
    if (err?.code === 11000) return res.status(409).json({ error: "You already have a hospital with that name" });
    console.error("[hospitals] update error:", err);
    return res.status(500).json({ error: "Failed to update hospital" });
  }
}

/** DELETE /api/hospitals/:id — delete a user-owned hospital (blocked if it has visits) */
export async function deleteHospital(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid hospital id" });
    const hospital = await Hospital.findOne({ _id: req.params.id, userId: req.userId, isGlobal: false });
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });

    const visitCount = await Visit.countDocuments({ hospitalId: hospital._id });
    if (visitCount > 0) {
      return res.status(409).json({
        error: `This hospital has ${visitCount} visit${visitCount > 1 ? "s" : ""} attached. Delete or move those visits first.`,
      });
    }

    await Hospital.findByIdAndDelete(hospital._id);
    return res.json({ message: "Hospital deleted" });
  } catch (err) {
    console.error("[hospitals] delete error:", err);
    return res.status(500).json({ error: "Failed to delete hospital" });
  }
}

/** GET /api/hospitals/:id — get hospital detail */
export async function getHospital(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid hospital id" });
    const hospital = await Hospital.findOne({
      _id: req.params.id,
      $or: [{ isGlobal: true }, { userId: req.userId }],
    });
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });
    return res.json(hospital);
  } catch (err) {
    console.error("[hospitals] get error:", err);
    return res.status(500).json({ error: "Failed to fetch hospital" });
  }
}

/** GET /api/hospitals/:id/doctors — distinct doctors at this hospital */
export async function getHospitalDoctors(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid hospital id" });

    const hospital = await Hospital.findOne({
      _id: req.params.id,
      $or: [{ isGlobal: true }, { userId: req.userId }],
    }).select("_id");
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });

    const visits = await Visit.find({
      userId: req.userId,
      hospitalId: req.params.id,
      doctorName: { $ne: "" },
    })
      .select("doctorName")
      .sort({ visitDate: -1 })
      .lean();

    const doctors = [...new Set(visits.map((v) => v.doctorName).filter(Boolean))];
    return res.json(doctors);
  } catch (err) {
    console.error("[hospitals] doctors error:", err);
    return res.status(500).json({ error: "Failed to fetch doctors" });
  }
}

/** GET /api/hospitals/:id/visits — visits for a specific hospital */
export async function getHospitalVisits(req: AuthedRequest, res: Response) {
  try {
    if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid hospital id" });
    const hospital = await Hospital.findOne({
      _id: req.params.id,
      $or: [{ isGlobal: true }, { userId: req.userId }],
    });
    if (!hospital) return res.status(404).json({ error: "Hospital not found" });

    const visits = await Visit.find({
      userId: req.userId,
      hospitalId: req.params.id,
    })
      .populate("hospitalId", "name location")
      .sort({ visitDate: -1 });

    return res.json({ hospital, visits });
  } catch (err) {
    console.error("[hospitals] visits error:", err);
    return res.status(500).json({ error: "Failed to fetch hospital visits" });
  }
}
