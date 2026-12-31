import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth";
import { authLimiter } from "../middleware/rateLimit";
import {
  getProfile,
  updateProfile,
  uploadProfilePicture,
  exportUserData,
  deleteAccount,
} from "./user.controller";

const router = Router();

router.use(requireAuth);

router.get("/profile", getProfile);
router.put("/profile", updateProfile);
router.post("/profile/picture", uploadProfilePicture);
router.get("/export", exportUserData);
router.delete("/account", authLimiter, deleteAccount);

export default router;
