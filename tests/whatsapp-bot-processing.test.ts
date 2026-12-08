import { describe, expect, it } from "vitest";
import {
  isTerminalNoResend,
  nextRetryableOrFailed,
  hashCustomerKey,
  isStaleWebhookTimestamp,
  requireCustomerPepper,
  CUSTOMER_LEASE_MS,
  SEND_LEASE_MS,
  DELETION_MARKER_TTL_MS,
  RECEIPT_RETENTION_MS,
  SESSION_TTL_MS,
  WEBHOOK_MAX_AGE_MS,
} from "@/lib/whatsapp-cloud/processing";
import { WhatsAppSessionStoreError } from "@/lib/whatsapp-cloud/session";

describe("WhatsApp processing state helpers", () => {
  it("treats SENT UNCERTAIN and FAILED as no-resend terminals", () => {
    expect(isTerminalNoResend("SENT")).toBe(true);
    expect(isTerminalNoResend("UNCERTAIN")).toBe(true);
    expect(isTerminalNoResend("FAILED")).toBe(true);
    expect(isTerminalNoResend("RETRYABLE")).toBe(false);
    expect(isTerminalNoResend("SENDING")).toBe(false);
  });

  it("bounds retries before permanent failure", () => {
    expect(nextRetryableOrFailed(1, 5)).toBe("RETRYABLE");
    expect(nextRetryableOrFailed(5, 5)).toBe("FAILED");
    expect(nextRetryableOrFailed(6, 5)).toBe("FAILED");
  });

  it("keeps customer and send leases short and finite", () => {
    expect(CUSTOMER_LEASE_MS).toBeLessThanOrEqual(60_000);
    expect(SEND_LEASE_MS).toBeLessThanOrEqual(CUSTOMER_LEASE_MS);
  });

  it("aligns retention with Meta seven-day retries", () => {
    expect(SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(WEBHOOK_MAX_AGE_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(RECEIPT_RETENTION_MS).toBeGreaterThanOrEqual(8 * 24 * 60 * 60 * 1000);
    expect(DELETION_MARKER_TTL_MS).toBeGreaterThanOrEqual(8 * 24 * 60 * 60 * 1000);
  });

  it("hashes customer keys and requires a pepper", () => {
    expect(hashCustomerKey("97400000000", "pepper-a-at-least-16")).toHaveLength(64);
    expect(hashCustomerKey("97400000000", "pepper-a-at-least-16")).not.toBe(
      hashCustomerKey("97400000000", "pepper-b-at-least-16")
    );
    expect(() => requireCustomerPepper("")).toThrow(WhatsAppSessionStoreError);
    expect(isStaleWebhookTimestamp(Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60)).toBe(true);
    expect(isStaleWebhookTimestamp(Math.floor(Date.now() / 1000) - 60)).toBe(false);
  });
});
