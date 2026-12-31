import { Router } from "express";
import { signup, login, logout } from "./auth.controller";
import { authLimiter } from "../middleware/rateLimit";
import { requireAuth } from "../middleware/requireAuth";

const router = Router();

router.post("/signup", authLimiter, signup);
router.post("/login", authLimiter, login);
router.post("/logout", requireAuth, logout);

export default router;
