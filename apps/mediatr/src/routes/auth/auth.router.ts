import { Router, type Request, type Response } from "express";
import crypto from "node:crypto";
import { AuthService } from "../../services/auth.service.js";
import { requireAuth } from "../../middlewares/auth.middleware.js";

const authRouter = Router();

const CLIENT_URL = process.env.CLIENT_SERVER_LOCATION || "http://localhost:5173";

/**
 * GET /api/v1/auth/google — Initiate Google OAuth flow
 */
authRouter.get("/google", (_req: Request, res: Response): void => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    res.status(500).json({
      error: "Google OAuth credentials not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
    });
    return;
  }

  const state = crypto.randomBytes(24).toString("hex");
  const isProduction = process.env.NODE_ENV === "production";

  // Store CSRF state in secure short-lived cookie
  res.cookie("mailq_oauth_state", state, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    maxAge: 10 * 60 * 1000, // 10 minutes
    path: "/",
  });

  const authUrl = AuthService.getAuthUrl(state);
  res.redirect(authUrl);
});

/**
 * GET /api/v1/auth/google/callback — Handle OAuth callback from Google
 */
authRouter.get("/google/callback", async (req: Request, res: Response): Promise<void> => {
  const { code, state, error } = req.query;
  const isProduction = process.env.NODE_ENV === "production";

  if (error) {
    console.warn("[Auth] Google OAuth returned error:", error);
    res.redirect(`${CLIENT_URL}/login?error=${encodeURIComponent(String(error))}`);
    return;
  }

  const storedState = req.cookies?.mailq_oauth_state;
  if (!state || !storedState || state !== storedState) {
    console.warn("[Auth] OAuth state mismatch or expired CSRF token");
    res.redirect(`${CLIENT_URL}/login?error=Invalid+or+expired+OAuth+session`);
    return;
  }

  // Clear the state cookie
  res.clearCookie("mailq_oauth_state", {
    path: "/",
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });

  if (!code || typeof code !== "string") {
    res.redirect(`${CLIENT_URL}/login?error=Missing+authorization+code`);
    return;
  }

  try {
    const { sessionToken } = await AuthService.handleGoogleCallback(code);

    // Set secure HTTP-only session cookie (7 days)
    res.cookie("mailq_session", sessionToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: isProduction ? "none" : "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: "/",
    });

    res.redirect(`${CLIENT_URL}?token=${sessionToken}`);
  } catch (err) {
    console.error("[Auth] Google callback failed:", (err as Error).message);
    res.redirect(`${CLIENT_URL}/login?error=${encodeURIComponent((err as Error).message)}`);
  }
});

/**
 * GET /api/v1/auth/me — Return current authenticated user profile
 */
authRouter.get("/me", requireAuth, (req: Request, res: Response): void => {
  if (!req.user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  res.status(200).json({
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.name,
      picture: req.user.picture,
    },
  });
});

/**
 * POST /api/v1/auth/logout — End user session and clear cookie
 */
authRouter.post("/logout", (_req: Request, res: Response): void => {
  const isProduction = process.env.NODE_ENV === "production";
  res.clearCookie("mailq_session", {
    path: "/",
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
  });
  res.status(200).json({ message: "Logged out successfully" });
});

export default authRouter;
