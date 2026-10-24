import type { Request, Response, NextFunction } from "express";
import { AuthService } from "../services/auth.service.js";
import type { User } from "@mailq/db";

// Extend Express Request to include authenticated user
declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

/**
 * Middleware requiring a valid user session.
 * Checks HTTP-only cookie `mailq_session` or Authorization Bearer header.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token =
    req.cookies?.mailq_session ||
    (req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : undefined);

  if (!token) {
    res.status(401).json({ error: "Authentication required", code: "UNAUTHORIZED" });
    return;
  }

  const user = await AuthService.verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: "Session expired or invalid", code: "INVALID_SESSION" });
    return;
  }

  req.user = user;
  next();
}

/**
 * Optional authentication middleware that attaches user if present, but does not block.
 */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token =
    req.cookies?.mailq_session ||
    (req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : undefined);

  if (token) {
    const user = await AuthService.verifySessionToken(token);
    if (user) {
      req.user = user;
    }
  }

  next();
}
