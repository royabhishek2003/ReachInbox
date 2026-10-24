import { Router } from "express";
import mailRouter from "./mail/send.router.js";
import authRouter from "./auth/auth.router.js";
import settingsRouter from "./settings/settings.router.js";

const router = Router();

// Auth Router
router.use("/auth", authRouter);

// Settings Router (Slack & alerts)
router.use("/settings", settingsRouter);

// Mail Router
router.use("/mail", mailRouter);

export default router;
