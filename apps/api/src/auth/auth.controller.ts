import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { User } from "./auth.model";
import { getJwtSecret } from "../config";
import {
  isNonEmptyString,
  isValidEmail,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from "../utils/validation";

const TOKEN_EXPIRY = "7d";
const BCRYPT_ROUNDS = 12;

function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, getJwtSecret(), { expiresIn: TOKEN_EXPIRY, algorithm: "HS256" });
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

    return res.status(201).json({
      token: signToken(user._id.toString()),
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
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    return res.json({
      token: signToken(user._id.toString()),
      user: publicUser(user),
    });
  } catch (err) {
    console.error("[auth] login error:", err);
    return res.status(500).json({ error: "Something went wrong logging in" });
  }
}
