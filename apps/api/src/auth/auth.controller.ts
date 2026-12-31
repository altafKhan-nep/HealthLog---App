import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { User } from "./auth.model";
import { getJwtSecret } from "../config";
import { AuthedRequest } from "../middleware/requireAuth";
import { recordAudit } from "../audit/audit";
import {
  isNonEmptyString,
  isValidEmail,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../utils/validation";

const TOKEN_EXPIRY = "7d";
const BCRYPT_ROUNDS = 12;

function signToken(userId: string, tokenVersion = 0): string {
  return jwt.sign(
    { sub: userId, ver: tokenVersion },
    getJwtSecret(),
    { expiresIn: TOKEN_EXPIRY, algorithm: "HS256" }
  );
}

function publicUser(user: any) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    profilePicture: user.profilePicture,
  };
}

export async function signup(req: Request, res: Response) {
  try {
    const { name, email, password } = req.body ?? {};

    if (!isNonEmptyString(name) || !isValidEmail(email) || typeof password !== "string") {
      return res.status(400).json({ error: "A valid name, email, and password are required" });
    }
    if (name.trim().length > 100) {
      return res.status(400).json({ error: "Name is too long" });
    }
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return res
        .status(400)
        .json({ error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters` });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail }).lean();
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await User.create({
      name: name.trim().replace(/\s+/g, " "),
      email: normalizedEmail,
      passwordHash,
    });

    await recordAudit("auth.signup", req, { userId: user._id.toString() });

    return res.status(201).json({
      token: signToken(user._id.toString(), user.tokenVersion ?? 0),
      user: publicUser(user),
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    console.error("[auth] signup error:", err);
    return res.status(500).json({ error: "Something went wrong creating your account" });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body ?? {};

    if (!isValidEmail(email) || typeof password !== "string" || password.length === 0) {
      return res.status(400).json({ error: "email and password are required" });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "Invalid email or password" });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      await recordAudit("auth.login_failed", req, { metadata: { reason: "unknown_email" } });
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      await recordAudit("auth.login_failed", req, {
        userId: user._id.toString(),
        metadata: { reason: "bad_password" },
      });
      return res.status(401).json({ error: "Invalid email or password" });
    }

    await recordAudit("auth.login", req, { userId: user._id.toString() });

    return res.json({
      token: signToken(user._id.toString(), user.tokenVersion ?? 0),
      user: publicUser(user),
    });
  } catch (err) {
    console.error("[auth] login error:", err);
    return res.status(500).json({ error: "Something went wrong logging in" });
  }
}

/** POST /api/auth/logout — revoke all JWTs issued to this account so far */
export async function logout(req: AuthedRequest, res: Response) {
  try {
    const user = await User.findByIdAndUpdate(
      req.userId,
      { $inc: { tokenVersion: 1 } },
      { returnDocument: "after" }
    ).select("tokenVersion");
    if (!user) return res.status(404).json({ error: "User not found" });

    await recordAudit("auth.logout", req, { userId: req.userId });
    return res.json({ message: "Logged out" });
  } catch (err) {
    console.error("[auth] logout error:", err);
    return res.status(500).json({ error: "Failed to logout" });
  }
}
