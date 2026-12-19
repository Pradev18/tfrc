import { createHash } from "node:crypto";
import {
  KAPSO_RATE_LIMIT_MAX,
  KAPSO_RATE_LIMIT_WINDOW_MS,
} from "@/lib/kapso/types";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function keyFor(ip: string, authorizationHeader: string | null): string {
  const token = authorizationHeader ?? "";
  return createHash("sha256").update(`${ip}\n${token}`, "utf8").digest("hex");
}

export function clientIpFromHeaders(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  return headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

export function consumeKapsoRateLimit(input: {
  ip: string;
  authorizationHeader: string | null;
  now?: number;
}): { allowed: boolean; retryAfterSec: number } {
  const now = input.now ?? Date.now();
  const key = keyFor(input.ip, input.authorizationHeader);
  const current = buckets.get(key);
  if (!current || now >= current.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + KAPSO_RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (current.count >= KAPSO_RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function resetKapsoRateLimitForTests(): void {
  buckets.clear();
}
