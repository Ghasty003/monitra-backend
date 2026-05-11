import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashToken,
} from "../lib/jwt";

// -------------------------------------------------------
// Auth Service
// Pure business logic — no req/res here.
// Throws plain Error objects with a message and optional
// status code so the controller can respond appropriately.
// -------------------------------------------------------

export type RevokeReason =
  | "logout"
  | "logout_all"
  | "reuse_detected"
  | "expired";

export class AppError extends Error {
  constructor(
    public message: string,
    public statusCode: number = 400,
  ) {
    super(message);
  }
}

// -------------------------------------------------------
// register
// -------------------------------------------------------

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  orgName: string;
  userAgent?: string;
}

export async function register(input: RegisterInput) {
  const { name, email, password, orgName, userAgent } = input;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError("An account with this email already exists", 409);
  }

  const password_hash = await bcrypt.hash(password, 12);

  const { user, org } = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { name, email, password_hash },
    });

    const baseSlug = orgName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

    const org = await tx.organization.create({
      data: { name: orgName, slug },
    });

    await tx.membership.create({
      data: { user_id: user.id, organization_id: org.id, role: "OWNER" },
    });

    return { user, org };
  });

  const { accessToken, refreshToken } = await createSession(user.id, userAgent);

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, name: user.name, email: user.email },
    org: { id: org.id, name: org.name, slug: org.slug },
  };
}

// -------------------------------------------------------
// login
// -------------------------------------------------------

interface LoginInput {
  email: string;
  password: string;
  userAgent?: string;
}

export async function login(input: LoginInput) {
  const { email, password, userAgent } = input;

  const user = await prisma.user.findUnique({ where: { email } });

  // Always run bcrypt even when user not found — prevents timing
  // attacks that reveal whether an email exists.
  const passwordMatch = user
    ? await bcrypt.compare(password, user.password_hash)
    : await bcrypt.compare(
        password,
        "$2a$12$placeholder.hash.to.prevent.timing.attacks",
      );

  if (!user || !passwordMatch) {
    throw new AppError("Invalid email or password", 401);
  }

  const { accessToken, refreshToken } = await createSession(user.id, userAgent);

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, name: user.name, email: user.email },
  };
}

// -------------------------------------------------------
// refresh
// -------------------------------------------------------

export async function refresh(token: string) {
  const payload = verifyRefreshToken(token);
  if (!payload) {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  const session = await prisma.session.findUnique({
    where: { id: payload.sessionId },
    include: { user: true },
  });

  if (!session) {
    throw new AppError("Session not found — please log in again", 401);
  }

  if (session.revoked_at) {
    throw new AppError("Session has been revoked — please log in again", 401);
  }

  const incomingHash = hashToken(token);

  if (session.token_hash !== incomingHash) {
    // Reuse detected — revoke all sessions for this user
    await revokeAllSessions(session.user_id, "reuse_detected");
    throw new AppError(
      "Security alert: session token reuse detected. All active sessions have been revoked. Please log in again.",
      401,
    );
  }

  if (session.expires_at < new Date()) {
    await revokeSession(session.id, "expired");
    throw new AppError("Session expired — please log in again", 401);
  }

  // Rotate
  const newRefreshToken = generateRefreshToken({
    userId: session.user_id,
    sessionId: session.id,
  });

  await prisma.session.update({
    where: { id: session.id },
    data: {
      token_hash: hashToken(newRefreshToken),
      last_used: new Date(),
    },
  });

  const accessToken = generateAccessToken({
    userId: session.user.id,
    email: session.user.email,
  });

  return { accessToken, refreshToken: newRefreshToken };
}

// -------------------------------------------------------
// logout
// -------------------------------------------------------

export async function logout(token: string) {
  const payload = verifyRefreshToken(token);
  if (payload) {
    await revokeSession(payload.sessionId, "logout");
  }
}

// -------------------------------------------------------
// logoutAll
// -------------------------------------------------------

export async function logoutAll(userId: string) {
  await revokeAllSessions(userId, "logout_all");
}

// -------------------------------------------------------
// getMe
// -------------------------------------------------------

export async function getMe(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      avatar_url: true,
      created_at: true,
      memberships: {
        select: {
          role: true,
          organization: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  });

  if (!user) throw new AppError("User not found", 404);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatar_url: user.avatar_url,
    created_at: user.created_at,
    organizations: user.memberships.map((m) => ({
      ...m.organization,
      role: m.role,
    })),
  };
}

// -------------------------------------------------------
// getSessions
// -------------------------------------------------------

export async function getSessions(userId: string) {
  const sessions = await prisma.session.findMany({
    where: { user_id: userId },
    orderBy: { created_at: "desc" },
    select: {
      id: true,
      device: true,
      ip: true,
      created_at: true,
      last_used: true,
      expires_at: true,
      revoked_at: true,
      revoke_reason: true,
    },
  });

  return sessions.map((s) => ({
    ...s,
    is_active: !s.revoked_at && s.expires_at > new Date(),
  }));
}

// -------------------------------------------------------
// Internal helpers
// -------------------------------------------------------

async function createSession(userId: string, userAgent?: string) {
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const session = await prisma.session.create({
    data: {
      user_id: userId,
      token_hash: "pending",
      device: userAgent?.slice(0, 255) ?? null,
      expires_at: expiresAt,
    },
  });

  const refreshToken = generateRefreshToken({
    userId,
    sessionId: session.id,
  });

  await prisma.session.update({
    where: { id: session.id },
    data: { token_hash: hashToken(refreshToken) },
  });

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true },
  });

  const accessToken = generateAccessToken({ userId, email: user.email });

  return { accessToken, refreshToken };
}

async function revokeSession(sessionId: string, reason: RevokeReason) {
  await prisma.session.update({
    where: { id: sessionId },
    data: { revoked_at: new Date(), revoke_reason: reason },
  });
}

async function revokeAllSessions(userId: string, reason: RevokeReason) {
  await prisma.session.updateMany({
    where: { user_id: userId, revoked_at: null },
    data: { revoked_at: new Date(), revoke_reason: reason },
  });
}
