import { NextResponse } from "next/server";
import { authorizeKapsoRequest } from "@/lib/kapso/auth";
import {
  clientIpFromHeaders,
  consumeKapsoRateLimit,
} from "@/lib/kapso/rate-limit";
import type { KapsoErrorCode } from "@/lib/kapso/types";

export const KAPSO_NO_STORE = {
  "Cache-Control": "private, no-store, max-age=0",
} as const;

export function kapsoJson(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...KAPSO_NO_STORE, ...extraHeaders },
  });
}

export function kapsoError(
  code: KapsoErrorCode,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>
): NextResponse {
  return kapsoJson({ ok: false, error: { code, message } }, status, extraHeaders);
}

export function guardKapsoRequest(request: Request): NextResponse | null {
  const authorization = request.headers.get("authorization");
  const auth = authorizeKapsoRequest(authorization);
  if (!auth.ok) {
    if (auth.reason === "missing_secret") {
      return kapsoError("unavailable", "Commerce tools are not configured.", 503);
    }
    return kapsoError("unauthorized", "Authentication required.", 401);
  }

  const limited = consumeKapsoRateLimit({
    ip: clientIpFromHeaders(request.headers),
    authorizationHeader: authorization,
  });
  if (!limited.allowed) {
    return kapsoError("rate_limited", "Too many requests.", 429, {
      "Retry-After": String(limited.retryAfterSec),
    });
  }
  return null;
}

export function parseSearchParams(request: Request): Record<string, string> {
  const url = new URL(request.url);
  const out: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (!(key in out)) out[key] = value;
  });
  return out;
}
