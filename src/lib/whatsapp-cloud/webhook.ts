import { createHmac, timingSafeEqual } from "node:crypto";

export type WhatsAppWebhookKind =
  | "incoming_message"
  | "status_update"
  | "mixed"
  | "other";

export interface WhatsAppWebhookSummary {
  kind: WhatsAppWebhookKind;
  incomingCount: number;
  textCount: number;
  statusCount: number;
}

/** Compare secrets without leaking their contents through early-exit timing. */
export function timingSafeEqualString(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  if (leftBuffer.length === 0 || rightBuffer.length === 0) return false;
  if (leftBuffer.length !== rightBuffer.length) {
    timingSafeEqual(rightBuffer, rightBuffer);
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function readWebhookVerification(searchParams: URLSearchParams): {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
} {
  return {
    mode: searchParams.get("hub.mode"),
    verifyToken: searchParams.get("hub.verify_token"),
    challenge: searchParams.get("hub.challenge"),
  };
}

/**
 * Meta subscription handshake. Returns the challenge only when the token matches.
 * Missing configuration fails closed.
 */
export function verifySubscriptionChallenge(input: {
  mode: string | null;
  verifyToken: string | null;
  challenge: string | null;
  expectedToken: string | undefined;
}): { ok: true; challenge: string } | { ok: false } {
  const expectedToken = input.expectedToken?.trim() ?? "";
  if (
    !expectedToken ||
    input.mode !== "subscribe" ||
    !input.verifyToken ||
    input.challenge == null ||
    input.challenge.length === 0
  ) {
    return { ok: false };
  }
  if (!timingSafeEqualString(input.verifyToken, expectedToken)) {
    return { ok: false };
  }
  return { ok: true, challenge: input.challenge };
}

/** Validate X-Hub-Signature-256 against the raw request body. */
export function verifyHubSignature256(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string | undefined
): boolean {
  const secret = appSecret?.trim() ?? "";
  const header = signatureHeader?.trim() ?? "";
  if (!secret || !header.startsWith("sha256=")) return false;

  const provided = header.slice("sha256=".length).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return timingSafeEqualString(provided, expected);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Classify a parsed webhook without copying phone numbers or message text. */
export function summarizeWhatsAppWebhook(payload: unknown): WhatsAppWebhookSummary {
  let incomingCount = 0;
  let textCount = 0;
  let statusCount = 0;

  if (isRecord(payload) && Array.isArray(payload.entry)) {
    for (const entry of payload.entry) {
      if (!isRecord(entry) || !Array.isArray(entry.changes)) continue;
      for (const change of entry.changes) {
        if (!isRecord(change) || !isRecord(change.value)) continue;
        const value = change.value;
        if (Array.isArray(value.messages)) {
          for (const message of value.messages) {
            if (!isRecord(message)) continue;
            incomingCount += 1;
            if (message.type === "text") textCount += 1;
          }
        }
        if (Array.isArray(value.statuses)) {
          statusCount += value.statuses.length;
        }
      }
    }
  }

  let kind: WhatsAppWebhookKind = "other";
  if (incomingCount > 0 && statusCount > 0) kind = "mixed";
  else if (incomingCount > 0) kind = "incoming_message";
  else if (statusCount > 0) kind = "status_update";

  return { kind, incomingCount, textCount, statusCount };
}
