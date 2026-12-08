import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { WhatsAppBotSession } from "@/lib/whatsapp-cloud/session";
import { WhatsAppSessionStoreError } from "@/lib/whatsapp-cloud/session";

/** Maximum wall time a customer processing lease may be held. */
export const CUSTOMER_LEASE_MS = 45_000;
/** Maximum Graph send window once SENDING is persisted. */
export const SEND_LEASE_MS = 30_000;
/** Terminal receipt retention (Meta retries up to ~7 days; keep ≥8). */
export const RECEIPT_RETENTION_MS = 8 * 24 * 60 * 60 * 1000;
/** Customer session inactivity TTL. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Hashed deletion marker retention for webhook replay protection. */
export const DELETION_MARKER_TTL_MS = 8 * 24 * 60 * 60 * 1000;
/** Reject inbound events older than this (Meta retry window). */
export const WEBHOOK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_ATTEMPTS = 5;
/** Bounded backoff base for RETRYABLE reclaim (milliseconds). */
export const RETRY_BACKOFF_BASE_MS = 2_000;

export type ReceiptLifecycleStatus =
  | "RECEIVED"
  | "PROCESSING"
  | "SENDING"
  | "SENT"
  | "RETRYABLE"
  | "UNCERTAIN"
  | "FAILED";

export type ClaimOutcome =
  | { kind: "acquired"; fenceToken: string; attemptCount: number }
  | { kind: "duplicate_sent" }
  | { kind: "uncertain_no_resend" }
  | { kind: "in_flight" }
  | { kind: "failed_exhausted" }
  | { kind: "deleted_customer" }
  | { kind: "stale_event" };

export type CustomerLeaseOutcome =
  | { kind: "acquired"; fenceToken: string; session: WhatsAppBotSession }
  | { kind: "busy" }
  | { kind: "deleted" };

/**
 * Message ordering limitation:
 * Meta may redeliver or reorder webhooks. We serialize per customerKey but do not
 * guarantee global chronological order across delayed deliveries. Each messageId
 * is processed at most once for customer-visible replies (SENT/UNCERTAIN terminal
 * for outbound duplication).
 */
export function newFenceToken(): string {
  return randomUUID();
}

export function isTerminalNoResend(status: ReceiptLifecycleStatus): boolean {
  return status === "SENT" || status === "UNCERTAIN" || status === "FAILED";
}

export function nextRetryableOrFailed(attemptCount: number, maxAttempts: number): ReceiptLifecycleStatus {
  return attemptCount >= maxAttempts ? "FAILED" : "RETRYABLE";
}

export function retryBackoffMs(attemptCount: number): number {
  const exp = Math.min(5, Math.max(0, attemptCount - 1));
  return RETRY_BACKOFF_BASE_MS * 2 ** exp;
}

/** Generate a pepper for operators (never log the return value in app logs). */
export function generateCustomerPepper(): string {
  return randomBytes(32).toString("base64url");
}

export function requireCustomerPepper(pepper = process.env.WA_BOT_CUSTOMER_PEPPER): string {
  const value = pepper?.trim() ?? "";
  if (!value || value.length < 16) {
    throw new WhatsAppSessionStoreError("WA_BOT_CUSTOMER_PEPPER missing or too short", "misconfigured");
  }
  return value;
}

/**
 * Privacy-preserving customer key (HMAC-SHA256).
 * Requires WA_BOT_CUSTOMER_PEPPER when used by the database runtime.
 */
export function hashCustomerKey(rawCustomerKey: string, pepper?: string): string {
  const key = pepper ?? requireCustomerPepper();
  return createHmac("sha256", key).update(rawCustomerKey, "utf8").digest("hex");
}

export function isStaleWebhookTimestamp(timestampSeconds: number | null | undefined, now = Date.now()): boolean {
  if (timestampSeconds == null || !Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
    return false;
  }
  const eventMs = timestampSeconds * 1000;
  if (eventMs > now + 5 * 60 * 1000) return true;
  return now - eventMs > WEBHOOK_MAX_AGE_MS;
}
