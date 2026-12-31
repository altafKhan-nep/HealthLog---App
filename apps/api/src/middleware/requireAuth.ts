import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { User } from "../auth/auth.model";
import { getJwtSecret } from "../config";
import { isValidObjectId } from "../utils/validation";

export interface AuthedRequest extends Request {
  userId?: string;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or malformed Authorization header" });
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    return res.status(401).json({ error: "Missing or malformed Authorization header" });
  }

  let payload: { sub?: unknown; ver?: unknown };
  try {
    payload = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] }) as { sub?: unknown; ver?: unknown };
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  if (typeof payload.sub !== "string" || !isValidObjectId(payload.sub)) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  const tokenVersion =
    typeof payload.ver === "number" && Number.isInteger(payload.ver) && payload.ver >= 0 ? payload.ver : 0;

  try {
    const user = await User.findById(payload.sub).select("tokenVersion").lean();
    if (!user) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
    if ((user.tokenVersion ?? 0) !== tokenVersion) {
      return res.status(401).json({ error: "Session has been revoked. Please sign in again." });
    }
  } catch (err) {
    return next(err);
  }

  req.userId = payload.sub;
  return next();
}
