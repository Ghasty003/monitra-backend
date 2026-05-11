import type { Request, Response } from "express";
import * as authService from "../services/auth.service";
import { AppError } from "../services/auth.service";

// -------------------------------------------------------
// Auth Controller
// Extracts data from req, calls the service, sends res.
// Never contains business logic or DB queries.
// -------------------------------------------------------

const REFRESH_COOKIE = "monitra_refresh";
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

// -------------------------------------------------------
// Utility — catches AppError and sends the right status.
// Avoids try/catch boilerplate in every controller method.
// -------------------------------------------------------

function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("[AuthController] Unhandled error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}

// -------------------------------------------------------
// register
// -------------------------------------------------------

export const register = handle(async (req: any, res) => {
  const result = await authService.register({
    ...req.body,
    userAgent: req.headers["user-agent"],
  });

  res.cookie(REFRESH_COOKIE, result.refreshToken, COOKIE_OPTIONS);
  res.status(201).json({
    accessToken: result.accessToken,
    user: result.user,
    org: result.org,
  });
});

// -------------------------------------------------------
// login
// -------------------------------------------------------

export const login = handle(async (req: any, res) => {
  const result = await authService.login({
    ...req.body,
    userAgent: req.headers["user-agent"],
  });

  res.cookie(REFRESH_COOKIE, result.refreshToken, COOKIE_OPTIONS);
  res.json({
    accessToken: result.accessToken,
    user: result.user,
  });
});

// -------------------------------------------------------
// refresh
// -------------------------------------------------------

export const refresh = handle(async (req: any, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];

  if (!token) {
    res.status(401).json({ error: "No refresh token" });
    return;
  }

  const result = await authService.refresh(token);

  res.cookie(REFRESH_COOKIE, result.refreshToken, COOKIE_OPTIONS);
  res.json({ accessToken: result.accessToken });
});

// -------------------------------------------------------
// logout
// -------------------------------------------------------

export const logout = handle(async (req: any, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];

  if (token) {
    await authService.logout(token);
  }

  res.clearCookie(REFRESH_COOKIE);
  res.json({ success: true });
});

// -------------------------------------------------------
// logoutAll
// -------------------------------------------------------

export const logoutAll = handle(async (req: any, res) => {
  await authService.logoutAll(req.user.userId);
  res.clearCookie(REFRESH_COOKIE);
  res.json({ success: true });
});

// -------------------------------------------------------
// me
// -------------------------------------------------------

export const me = handle(async (req: any, res) => {
  const user = await authService.getMe(req.user.userId);
  res.json(user);
});

// -------------------------------------------------------
// sessions
// -------------------------------------------------------

export const sessions = handle(async (req: any, res) => {
  const data = await authService.getSessions(req.user.userId);
  res.json(data);
});
