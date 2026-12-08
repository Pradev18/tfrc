/**
 * Database-backed WhatsApp inbound processing.
 * Graph API calls happen only AFTER DB writes commit — never inside a transaction.
 */
import {
  sendWhatsAppCloudMessage,
  type OutboundMessage,
} from "@/lib/whatsapp-cloud/client";
import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import { normalizeWhatsAppRecipient } from "@/lib/whatsapp-cloud/config";
import type { WhatsAppDiscoveryPort } from "@/lib/whatsapp-cloud/discovery";
import {
  handleWhatsAppConversation,
  type InboundKind,
} from "@/lib/whatsapp-cloud/handlers";
import { assertValidOutbound } from "@/lib/whatsapp-cloud/limits";
import {
  acquireCustomerProcessingLease,
  claimMessageReceipt,
  markReceiptOutcome,
  markReceiptSending,
  markReceiptSent,
  PrismaWhatsAppSessionStore,
  releaseCustomerProcessingLease,
  renewCustomerProcessingLease,
} from "@/lib/whatsapp-cloud/db-store";
import {
  hashCustomerKey,
  isStaleWebhookTimestamp,
  requireCustomerPepper,
} from "@/lib/whatsapp-cloud/processing";
import {
  WhatsAppSessionStoreError,
  type WhatsAppSessionStore,
} from "@/lib/whatsapp-cloud/session";

export interface RuntimeInboundEvent {
  messageId: string;
  from: string;
  phoneNumberId: string;
  businessAccountId: string;
  inbound: InboundKind;
  /** Unix seconds from Meta webhook, when present. */
  timestampSeconds?: number | null;
}

export interface RuntimeEventResult {
  /** Ask Meta to retry this webhook (HTTP 5xx). */
  retry: boolean;
  sent: number;
  skipped: boolean;
  reason?: string;
}

function ownerId(): string {
  return `pid:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
}

function logOps(event: string, fields: Record<string, unknown>): void {
  console.error(`[whatsapp-bot] ${event}`, fields);
}

/**
 * Full DB runtime for one inbound message.
 * Flow: claim receipt → customer lease → session → process → SENDING → Graph → outcome → release.
 */
export async function processDatabaseBackedEvent(input: {
  event: RuntimeInboundEvent;
  config: WhatsAppBotConfig;
  discovery?: WhatsAppDiscoveryPort;
  sessions?: WhatsAppSessionStore;
  fetchImpl?: typeof fetch;
  pepper?: string;
  now?: number;
}): Promise<RuntimeEventResult> {
  const now = input.now ?? Date.now();
  const owner = ownerId();
  let customerFence: string | null = null;
  let receiptFence: string | null = null;
  let hashedKey = "";

  try {
    requireCustomerPepper(input.pepper ?? process.env.WA_BOT_CUSTOMER_PEPPER);
  } catch (error) {
    logOps("misconfigured", {
      code: error instanceof WhatsAppSessionStoreError ? error.code : "misconfigured",
    });
    return { retry: false, sent: 0, skipped: true, reason: "missing_pepper" };
  }

  if (isStaleWebhookTimestamp(input.event.timestampSeconds, now)) {
    return { retry: false, sent: 0, skipped: true, reason: "stale_event" };
  }

  const rawFrom = normalizeWhatsAppRecipient(input.event.from);
  try {
    hashedKey = hashCustomerKey(rawFrom, input.pepper);
  } catch (error) {
    logOps("hash_failed", {
      code: error instanceof WhatsAppSessionStoreError ? error.code : "misconfigured",
    });
    return { retry: false, sent: 0, skipped: true, reason: "missing_pepper" };
  }

  const claim = await claimMessageReceipt({
    messageId: input.event.messageId,
    customerKey: hashedKey,
    owner,
    now,
  });

  if (claim.kind === "duplicate_sent" || claim.kind === "uncertain_no_resend") {
    return { retry: false, sent: 0, skipped: true, reason: claim.kind };
  }
  if (claim.kind === "failed_exhausted" || claim.kind === "deleted_customer") {
    return { retry: false, sent: 0, skipped: true, reason: claim.kind };
  }
  if (claim.kind === "in_flight") {
    // Do not discard — ask Meta to redeliver.
    return { retry: true, sent: 0, skipped: false, reason: "in_flight" };
  }
  if (claim.kind === "stale_event") {
    return { retry: false, sent: 0, skipped: true, reason: "stale_event" };
  }
  if (claim.kind !== "acquired") {
    return { retry: true, sent: 0, skipped: false, reason: "claim_unknown" };
  }
  receiptFence = claim.fenceToken;

  const lease = await acquireCustomerProcessingLease(hashedKey, owner, now);
  if (lease.kind === "deleted") {
    await markReceiptOutcome({
      messageId: input.event.messageId,
      fenceToken: receiptFence,
      outcome: "FAILED",
      errorCode: "customer_deleted",
    });
    return { retry: false, sent: 0, skipped: true, reason: "deleted_customer" };
  }
  if (lease.kind === "busy") {
    // Release receipt to RETRYABLE so another attempt can reclaim after lease frees.
    await markReceiptOutcome({
      messageId: input.event.messageId,
      fenceToken: receiptFence,
      outcome: "RETRYABLE",
      errorCode: "customer_lease_busy",
    });
    return { retry: true, sent: 0, skipped: false, reason: "customer_busy" };
  }
  customerFence = lease.fenceToken;

  const sessions = input.sessions ?? new PrismaWhatsAppSessionStore();
  let sent = 0;

  try {
    await renewCustomerProcessingLease(hashedKey, customerFence, Date.now());

    const conversation = await handleWhatsAppConversation({
      customerKey: hashedKey,
      inbound: input.event.inbound,
      discovery: input.discovery,
      sessions,
    });

    if (conversation.messages.length === 0) {
      await markReceiptSent({
        messageId: input.event.messageId,
        fenceToken: receiptFence,
        graphMessageId: null,
      });
      return { retry: false, sent: 0, skipped: false };
    }

    const stillOwns = await renewCustomerProcessingLease(hashedKey, customerFence, Date.now());
    if (!stillOwns) {
      logOps("lost_customer_lease", { stage: "before_send" });
      await markReceiptOutcome({
        messageId: input.event.messageId,
        fenceToken: receiptFence,
        outcome: "RETRYABLE",
        errorCode: "lost_lease_before_send",
      });
      return { retry: true, sent: 0, skipped: false, reason: "lost_lease" };
    }

    const firstOutbound = assertValidOutbound(conversation.messages[0]!);
    const marked = await markReceiptSending({
      messageId: input.event.messageId,
      fenceToken: receiptFence,
      outboundKind: firstOutbound.type,
    });
    if (!marked) {
      logOps("stale_receipt_fence", { stage: "sending" });
      return { retry: false, sent: 0, skipped: true, reason: "stale_fence" };
    }

    let lastGraphMessageId: string | null = null;
    for (const message of conversation.messages) {
      const owns = await renewCustomerProcessingLease(hashedKey, customerFence, Date.now());
      if (!owns) {
        logOps("lost_customer_lease", { stage: "mid_send" });
        // Already entered SENDING — do not blind-resend remaining messages.
        await markReceiptOutcome({
          messageId: input.event.messageId,
          fenceToken: receiptFence,
          outcome: sent > 0 ? "UNCERTAIN" : "RETRYABLE",
          errorCode: "lost_lease_mid_send",
        });
        return { retry: sent === 0, sent, skipped: false, reason: "lost_lease" };
      }

      const outbound: OutboundMessage = assertValidOutbound(message);
      // Graph I/O — outside any DB transaction.
      const graph = await sendWhatsAppCloudMessage({
        config: input.config,
        to: rawFrom,
        message: outbound,
        fetchImpl: input.fetchImpl,
      });

      if (graph.ok) {
        sent += 1;
        lastGraphMessageId = graph.graphMessageId ?? lastGraphMessageId;
        continue;
      }

      logOps("send_failed", {
        reason: graph.reason,
        status: graph.status ?? null,
        graphCode: graph.graphCode ?? null,
      });

      if (graph.reason === "timeout" || graph.reason === "network") {
        await markReceiptOutcome({
          messageId: input.event.messageId,
          fenceToken: receiptFence,
          outcome: "UNCERTAIN",
          errorCode: graph.reason,
        });
        return { retry: false, sent, skipped: false, reason: "uncertain_graph" };
      }

      if (
        graph.reason === "expired_token" ||
        graph.reason === "missing_token" ||
        graph.reason === "missing_phone_number_id"
      ) {
        // If earlier messages in this turn already accepted, do not resend them.
        await markReceiptOutcome({
          messageId: input.event.messageId,
          fenceToken: receiptFence,
          outcome: sent > 0 ? "UNCERTAIN" : "FAILED",
          errorCode: graph.reason,
        });
        return { retry: false, sent, skipped: false, reason: graph.reason };
      }

      await markReceiptOutcome({
        messageId: input.event.messageId,
        fenceToken: receiptFence,
        outcome: sent > 0 ? "UNCERTAIN" : "RETRYABLE",
        errorCode: `graph:${graph.graphCode ?? graph.status ?? "error"}`,
      });
      return { retry: sent === 0, sent, skipped: false, reason: "graph_retryable" };
    }

    const completed = await markReceiptSent({
      messageId: input.event.messageId,
      fenceToken: receiptFence,
      graphMessageId: lastGraphMessageId,
    });
    if (!completed) {
      await markReceiptOutcome({
        messageId: input.event.messageId,
        fenceToken: receiptFence,
        outcome: "UNCERTAIN",
        errorCode: "sent_fence_lost",
      }).catch(() => undefined);
      return { retry: false, sent, skipped: false, reason: "uncertain_after_accept" };
    }

    return { retry: false, sent, skipped: false };
  } catch (error) {
    const dbFailure = error instanceof WhatsAppSessionStoreError;
    logOps("processing_failed", {
      name: error instanceof Error ? error.name : "Error",
      code: dbFailure ? error.code : null,
    });
    if (receiptFence) {
      await markReceiptOutcome({
        messageId: input.event.messageId,
        fenceToken: receiptFence,
        outcome: dbFailure ? "RETRYABLE" : "RETRYABLE",
        errorCode: dbFailure ? error.code : "handler_error",
      }).catch(() => undefined);
    }
    // Database failure must not cause uncontrolled sending (we never reached Graph without SENDING).
    return { retry: true, sent, skipped: false, reason: dbFailure ? "database_unavailable" : "handler_error" };
  } finally {
    if (customerFence) {
      await releaseCustomerProcessingLease(hashedKey, customerFence).catch(() => undefined);
    }
  }
}
