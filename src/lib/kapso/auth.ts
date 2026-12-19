import { createHash } from "node:crypto";
import { timingSafeEqualString } from "@/lib/whatsapp-cloud/webhook";

const SECRET_ENV = "TFRC_KAPSO_TOOL_SECRET";

export function readKapsoToolSecret(): string {
  return process.env[SECRET_ENV]?.trim() ?? "";
}

export function isKapsoToolSecretConfigured(): boolean {
  return readKapsoToolSecret().length >= 16;
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Constant-time compare of presented Bearer token against the configured secret. */
export function kapsoBearerMatches(presented: string, expected: string): boolean {
  if (!presented || !expected) return false;
  return timingSafeEqualString(digest(presented), digest(expected));
}

export function readBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const match = authorizationHeader.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1] ?? null;
}

export function authorizeKapsoRequest(authorizationHeader: string | null): {
  ok: boolean;
  reason: "missing_secret" | "unauthorized" | "ok";
} {
  const expected = readKapsoToolSecret();
  if (!expected || expected.length < 16) {
    return { ok: false, reason: "missing_secret" };
  }
  const presented = readBearerToken(authorizationHeader);
  if (!presented || !kapsoBearerMatches(presented, expected)) {
    return { ok: false, reason: "unauthorized" };
  }
  return { ok: true, reason: "ok" };
}
