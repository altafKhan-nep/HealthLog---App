import { Response } from "express";
import { randomBytes } from "crypto";
import { User } from "../auth/auth.model";
import { Visit } from "../visits/visit.model";
import { CareCircleRequest } from "./careCircleRequest.model";
import { AuthedRequest } from "../middleware/requireAuth";
import { getPublicBaseUrl } from "../config";
import { recordAudit } from "../audit/audit";
import { isNonEmptyString, isValidObjectId, isStringWithin } from "../utils/validation";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateCode(): string {
  const bytes = randomBytes(8);
  let code = "HL-";
  for (let i = 0; i < 8; i++) {
    code += CODE_ALPHABET.charAt(bytes[i] % CODE_ALPHABET.length);
  }
  return code;
}

export async function getCircleMembers(req: AuthedRequest, res: Response) {
  try {
    const user = await User.findById(req.userId).populate("careCircleMembers", "name email profilePicture");
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user.careCircleMembers);
  } catch (err) {
    console.error("[careCircle] get members error:", err);
    return res.status(500).json({ error: "Failed to fetch care circle" });
  }
}

export async function generateInviteCode(req: AuthedRequest, res: Response) {
  try {
    const { expiresInDays, role } = req.body ?? {};
    const requestedDays = Number(expiresInDays);
    const days = Number.isFinite(requestedDays) ? Math.min(Math.max(Math.trunc(requestedDays), 1), 90) : 7;
    const cleanRole = isStringWithin(role, 1, 40) ? role.trim() : "Family Member";
    const code = generateCode();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + days);

    // Replace only previously generated invite codes. Pending joins submitted by
    // family members are owned by this user too, so never delete those.
    await CareCircleRequest.deleteMany({
      ownerId: req.userId,
      requesterId: req.userId,
      status: "pending",
    });

    const request = await CareCircleRequest.create({
      code,
      ownerId: req.userId,
      requesterId: req.userId,
      role: cleanRole,
      status: "pending",
      expiresAt,
    });

    await recordAudit("care_circle.invite_generated", req, {
      userId: req.userId,
      metadata: { requestId: String(request._id), expiresInDays: days },
    });

    const publicBase = getPublicBaseUrl(`${req.protocol}://${req.get("host")}`);
    const shareUrl = `${publicBase}/share/circle/${code}`;

    return res.status(201).json({
      code,
      shareUrl,
      expiresAt,
      expiresInDays: days,
      requestId: request._id,
    });
  } catch (err) {
    console.error("[careCircle] generate code error:", err);
    return res.status(500).json({ error: "Failed to generate invite code" });
  }
}

export async function joinWithCode(req: AuthedRequest, res: Response) {
  try {
    const { code, role } = req.body ?? {};
    if (!isNonEmptyString(code)) return res.status(400).json({ error: "Invite code is required" });

    const normalizedCode = code.trim().toUpperCase();
    if (!/^HL-[A-Z2-9]{8}$/.test(normalizedCode)) {
      return res.status(400).json({ error: "Invalid invite code format" });
    }

    const invite = await CareCircleRequest.findOne({
      code: normalizedCode,
      status: "pending",
    }).sort({ createdAt: -1 });

    if (!invite) {
      return res.status(404).json({ error: "Invalid or expired invite code" });
    }
    if (invite.expiresAt < new Date()) {
      return res.status(410).json({ error: "This invite code has expired" });
    }
    if (invite.ownerId.toString() === req.userId) {
      return res.status(400).json({ error: "You cannot join your own care circle" });
    }

    const existing = await CareCircleRequest.findOne({
      ownerId: invite.ownerId,
      requesterId: req.userId,
      status: "pending",
    });
    if (existing) {
      return res.status(409).json({ error: "You already have a pending request with this user" });
    }

    const owner = await User.findById(invite.ownerId);
    if (!owner) return res.status(404).json({ error: "Circle owner no longer exists" });
    if (owner.careCircleMembers.some((id) => id.toString() === req.userId)) {
      return res.status(409).json({ error: "You are already in this care circle" });
    }

    const cleanRole = isStringWithin(role, 1, 40) ? role.trim() : "Family Member";
    await CareCircleRequest.create({
      code: normalizedCode,
      ownerId: invite.ownerId,
      requesterId: req.userId,
      role: cleanRole,
      status: "pending",
      expiresAt: invite.expiresAt,
    });

    await recordAudit("care_circle.join_requested", req, {
      userId: req.userId,
      metadata: { ownerId: invite.ownerId.toString() },
    });

    return res.json({ message: "Request sent! Waiting for approval.", ownerName: owner.name });
  } catch (err) {
    console.error("[careCircle] join error:", err);
    return res.status(500).json({ error: "Failed to join care circle" });
  }
}

export async function getPendingRequests(req: AuthedRequest, res: Response) {
  try {
    const requests = await CareCircleRequest.find({
      ownerId: req.userId,
      requesterId: { $ne: req.userId },
      status: "pending",
      expiresAt: { $gt: new Date() },
    })
      .populate("requesterId", "name email profilePicture")
      .sort({ createdAt: -1 });

    return res.json(requests);
  } catch (err) {
    console.error("[careCircle] pending requests error:", err);
    return res.status(500).json({ error: "Failed to fetch requests" });
  }
}

export async function handleApprove(req: AuthedRequest, res: Response) {
  try {
    const { requestId } = req.params;
    if (!isValidObjectId(requestId)) {
      return res.status(400).json({ error: "Invalid request id" });
    }

    const request = await CareCircleRequest.findOneAndUpdate(
      {
        _id: requestId,
        ownerId: req.userId,
        requesterId: { $ne: req.userId },
        status: "pending",
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: "approved" } },
      { returnDocument: "after" }
    );
    if (!request) {
      const existing = await CareCircleRequest.findById(requestId);
      if (!existing) return res.status(404).json({ error: "Request not found" });
      if (existing.ownerId.toString() !== req.userId) {
        return res.status(403).json({ error: "Not authorized" });
      }
      if (existing.status === "pending" && existing.expiresAt < new Date()) {
        return res.status(410).json({ error: "Request has expired" });
      }
      return res.status(400).json({ error: "Request already handled" });
    }

    const requester = await User.findById(request.requesterId).select("_id");
    if (!requester) {
      return res.status(404).json({ error: "Requesting user no longer exists" });
    }

    // Care circle membership is mutual once approved: owner and member can
    // each view the other's timeline, matching the product requirements.
    await Promise.all([
      User.updateOne({ _id: req.userId }, { $addToSet: { careCircleMembers: request.requesterId } }),
      User.updateOne({ _id: request.requesterId }, { $addToSet: { careCircleMembers: req.userId } }),
      CareCircleRequest.updateMany(
        {
          $or: [
            { ownerId: req.userId, requesterId: request.requesterId },
            { ownerId: request.requesterId, requesterId: req.userId },
          ],
          status: "pending",
          _id: { $ne: request._id },
        },
        { $set: { status: "declined" } }
      ),
    ]);

    await recordAudit("care_circle.member_approved", req, {
      userId: req.userId,
      metadata: { memberId: request.requesterId.toString() },
    });

    return res.json({ message: "Request approved" });
  } catch (err) {
    console.error("[careCircle] approve error:", err);
    return res.status(500).json({ error: "Failed to approve request" });
  }
}

export async function handleDecline(req: AuthedRequest, res: Response) {
  try {
    const { requestId } = req.params;
    if (!isValidObjectId(requestId)) {
      return res.status(400).json({ error: "Invalid request id" });
    }

    const request = await CareCircleRequest.findOneAndUpdate(
      { _id: requestId, ownerId: req.userId, status: "pending" },
      { $set: { status: "declined" } },
      { returnDocument: "after" }
    );
    if (!request) {
      const existing = await CareCircleRequest.findById(requestId);
      if (!existing) return res.status(404).json({ error: "Request not found" });
      if (existing.ownerId.toString() !== req.userId) {
        return res.status(403).json({ error: "Not authorized" });
      }
      return res.status(400).json({ error: "Request already handled" });
    }

    await recordAudit("care_circle.request_declined", req, {
      userId: req.userId,
      metadata: { requestId: String(request._id) },
    });

    return res.json({ message: "Request declined" });
  } catch (err) {
    console.error("[careCircle] decline error:", err);
    return res.status(500).json({ error: "Failed to decline request" });
  }
}

export async function removeMember(req: AuthedRequest, res: Response) {
  try {
    const { memberId } = req.params;
    if (!isValidObjectId(memberId)) {
      return res.status(400).json({ error: "Invalid member id" });
    }
    if (memberId === req.userId) {
      return res.status(400).json({ error: "You cannot remove yourself" });
    }

    // Revoke access in both directions and clean up any pending requests.
    const [ownerUpdate] = await Promise.all([
      User.updateOne({ _id: req.userId }, { $pull: { careCircleMembers: memberId } }),
      User.updateOne({ _id: memberId }, { $pull: { careCircleMembers: req.userId } }),
    ]);
    if (ownerUpdate.matchedCount === 0) return res.status(404).json({ error: "Member not found" });

    await CareCircleRequest.updateMany(
      {
        $or: [
          { ownerId: req.userId, requesterId: memberId },
          { ownerId: memberId, requesterId: req.userId },
        ],
        status: "pending",
      },
      { $set: { status: "declined" } }
    );

    await recordAudit("care_circle.member_removed", req, {
      userId: req.userId,
      metadata: { memberId },
    });

    return res.json({ message: "Member removed" });
  } catch (err) {
    console.error("[careCircle] remove error:", err);
    return res.status(500).json({ error: "Failed to remove member" });
  }
}

export async function getMemberTimeline(req: AuthedRequest, res: Response) {
  try {
    const { memberId } = req.params;
    if (!isValidObjectId(memberId)) {
      return res.status(400).json({ error: "Invalid member id" });
    }

    const user = await User.findById(req.userId).select("careCircleMembers");
    if (!user) return res.status(404).json({ error: "User not found" });

    if (!user.careCircleMembers.some((id) => id.toString() === memberId)) {
      return res.status(403).json({ error: "Not in your care circle" });
    }

    const visits = await Visit.find({ userId: memberId })
      .populate("hospitalId", "name location")
      .sort({ visitDate: -1 });

    return res.json(visits);
  } catch (err) {
    console.error("[careCircle] member timeline error:", err);
    return res.status(500).json({ error: "Failed to fetch member timeline" });
  }
}
