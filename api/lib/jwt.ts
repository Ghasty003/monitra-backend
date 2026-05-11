import jwt from "jsonwebtoken";
import { createHash } from "crypto";

// -------------------------------------------------------
// JWT helpers
//
// Two token types:
//
// Access token  — short-lived (15 min), sent in Authorization header.
//                 Stateless — we verify the signature, no DB lookup.
//
// Refresh token — long-lived (7 days), sent in httpOnly cookie.
//                 Stateful — stored (hashed) in the Session table so
//                 we can revoke it (logout, suspicious activity).
// -------------------------------------------------------

const ACCESS_SECRET = process.env.ACCESS_TOKEN_SECRET!;
const REFRESH_SECRET = process.env.REFRESH_TOKEN_SECRET!;

if (!ACCESS_SECRET || !REFRESH_SECRET) {
  throw new Error(
    "ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be set in environment variables",
  );
}

export interface AccessTokenPayload {
  userId: string;
  email: string;
}

export interface RefreshTokenPayload {
  userId: string;
  sessionId: string;
}

export function generateAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: "15m" });
}

export function generateRefreshToken(payload: RefreshTokenPayload): string {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: "7d" });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    return jwt.verify(token, ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): RefreshTokenPayload | null {
  try {
    return jwt.verify(token, REFRESH_SECRET) as RefreshTokenPayload;
  } catch {
    return null;
  }
}

// Store only the hash — never the raw refresh token
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
