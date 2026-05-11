import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../lib/jwt";

// -------------------------------------------------------
// Auth middleware
//
// Protects routes that require a logged-in user.
// Reads the access token from the Authorization header:
//   Authorization: Bearer <access_token>
//
// If valid, attaches the decoded payload to req.user so
// downstream route handlers know who is making the request.
// If invalid or missing, returns 401 immediately.
// -------------------------------------------------------

// Extend Express's Request type so TypeScript knows about req.user
declare global {
  namespace Express {
    interface Request {
      user: {
        userId: string;
        email: string;
      };
    }
  }
}

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers["authorization"] ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (!token) {
    res.status(401).json({ error: "Missing access token" });
    return;
  }

  const payload = verifyAccessToken(token);

  if (!payload) {
    res.status(401).json({ error: "Invalid or expired access token" });
    return;
  }

  req.user = { userId: payload.userId, email: payload.email };
  next();
}
