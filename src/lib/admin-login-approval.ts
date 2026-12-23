import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import prisma from "@/lib/db";
import {
  adminLoginErrorMessage,
  decideAdminLogin,
  type AdminLoginDecision,
} from "@/lib/admin-login-decision";
import {
  clearLoginFailures,
  loginLockRemainingMs,
  recordLoginFailure,
} from "@/lib/login-throttle";
import { SEALED_ADMIN_PASSWORD_HASH } from "@/lib/admin-password-seal";
import { enforceSealedAdminPassword } from "@/lib/enforce-admin-password.server";

const DUMMY_PASSWORD_HASH = SEALED_ADMIN_PASSWORD_HASH;
const ADMIN_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

export const LOGIN_APPROVAL_TTL_MS = 10 * 60 * 1000;

export type VerifiedAdminCredentials = {
  id: string;
  email: string;
  name: string | null;
  roles: string[];
};

export type AdminCredentialCheck =
  | { status: "ok"; user: VerifiedAdminCredentials }
  | { status: "invalid"; error: string }
  | { status: "locked"; error: string; retryAfterSeconds: number };

export function adminEmailApprovalRequired(): boolean {
  if (process.env.ADMIN_EMAIL_APPROVAL_REQUIRED === "false") return false;
  return (
    process.env.NODE_ENV === "production" ||
    process.env.ADMIN_EMAIL_APPROVAL_REQUIRED === "true"
  );
}

export function loginRequestIp(headers: Headers): string {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}

export function hashLoginToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newLoginToken(): string {
  return randomBytes(32).toString("base64url");
}

export function safeTokenEqual(token: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashLoginToken(token), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Verifies admin credentials. A correct password is accepted even if earlier
 * failures locked the email or IP. Callers must never send approval email
 * unless status is "ok".
 */
export async function checkAdminCredentials(
  emailInput: string,
  passwordInput: string,
  ipAddress: string
): Promise<AdminCredentialCheck> {
  const email = String(emailInput ?? "").trim().toLowerCase();
  const password = String(passwordInput ?? "").trim();
  if (!email || !password || email.length > 254 || password.length > 256) {
    return { status: "invalid", error: adminLoginErrorMessage("invalid") };
  }

  // Keep sealed portal password intact before any credential check.
  await enforceSealedAdminPassword();

  const blockedMs = await loginLockRemainingMs(email, ipAddress);
  const user = await prisma.user.findUnique({
    where: { email },
    include: { roles: { include: { role: true } } },
  });
  const valid = await bcrypt.compare(
    password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH
  );
  const roles = user?.roles.map((assignment) => assignment.role.name) ?? [];
  const isAdmin = roles.some((role) => ADMIN_ROLES.has(role));
  const credentialsValid = Boolean(user?.isActive && valid && isAdmin);
  const decision: AdminLoginDecision = decideAdminLogin({
    blocked: blockedMs > 0,
    credentialsValid,
  });

  if (decision === "accept" && user) {
    // Valid credentials always clear prior lockouts so a real login request proceeds.
    await clearLoginFailures(email, ipAddress);
    return {
      status: "ok",
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        roles,
      },
    };
  }

  if (decision === "locked") {
    const retryAfterSeconds = Math.max(1, Math.ceil(blockedMs / 1000));
    return {
      status: "locked",
      error: adminLoginErrorMessage("locked", retryAfterSeconds),
      retryAfterSeconds,
    };
  }

  await recordLoginFailure(email, ipAddress);
  const lockedAfterFailureMs = await loginLockRemainingMs(email, ipAddress);
  if (lockedAfterFailureMs > 0) {
    const retryAfterSeconds = Math.max(1, Math.ceil(lockedAfterFailureMs / 1000));
    return {
      status: "locked",
      error: adminLoginErrorMessage("locked", retryAfterSeconds),
      retryAfterSeconds,
    };
  }

  return { status: "invalid", error: adminLoginErrorMessage("invalid") };
}

/**
 * Verifies the same credentials used by NextAuth. Invalid credentials are
 * throttled and return null; callers must never send approval email on null.
 */
export async function verifyAdminCredentials(
  emailInput: string,
  passwordInput: string,
  ipAddress: string
): Promise<VerifiedAdminCredentials | null> {
  const result = await checkAdminCredentials(emailInput, passwordInput, ipAddress);
  return result.status === "ok" ? result.user : null;
}

/** Atomically consumes a previously approved one-time login grant. */
export async function consumeApprovedLoginGrant(
  userId: string,
  grantToken: string
): Promise<boolean> {
  if (!grantToken || grantToken.length > 256) return false;
  const now = new Date();
  const consumed = await prisma.loginApproval.updateMany({
    where: {
      userId,
      grantTokenHash: hashLoginToken(grantToken),
      status: "APPROVED",
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: {
      status: "CONSUMED",
      consumedAt: now,
    },
  });
  return consumed.count === 1;
}
