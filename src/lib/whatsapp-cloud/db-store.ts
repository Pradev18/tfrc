/**
 * Prisma-backed WhatsApp session/receipt coordination.
 * Graph API calls must happen OUTSIDE any open DB transaction.
 */
import prisma from "@/lib/db";
import type { MessageReceiptStore, ClaimResult } from "@/lib/whatsapp-cloud/idempotency";
import {
  CUSTOMER_LEASE_MS,
  DEFAULT_MAX_ATTEMPTS,
  DELETION_MARKER_TTL_MS,
  RECEIPT_RETENTION_MS,
  SEND_LEASE_MS,
  SESSION_TTL_MS,
  newFenceToken,
  nextRetryableOrFailed,
  type ClaimOutcome,
  type CustomerLeaseOutcome,
  type ReceiptLifecycleStatus,
} from "@/lib/whatsapp-cloud/processing";
import {
  defaultSession,
  touchSession,
  WhatsAppSessionStoreError,
  type WhatsAppBotSession,
  type WhatsAppSessionStore,
} from "@/lib/whatsapp-cloud/session";

function asLifecycle(status: string): ReceiptLifecycleStatus {
  return status as ReceiptLifecycleStatus;
}

function toSession(row: {
  customerKey: string;
  locale: string;
  screen: string;
  environmentId: string | null;
  environmentSlug: string | null;
  shopCategorySlug: string | null;
  searchQuery: string | null;
  page: number;
  version: number;
  updatedAt: Date;
  deletedAt: Date | null;
  humanTakeover?: boolean;
  checkoutName?: string | null;
  checkoutLocality?: string | null;
  checkoutFulfillment?: string | null;
  checkoutIdempotencyKey?: string | null;
}): WhatsAppBotSession | null {
  if (row.deletedAt) return null;
  const fulfillment =
    row.checkoutFulfillment === "delivery" ||
    row.checkoutFulfillment === "collection" ||
    row.checkoutFulfillment === "unspecified"
      ? row.checkoutFulfillment
      : null;
  return {
    customerKey: row.customerKey,
    locale: row.locale === "ar-QA" ? "ar-QA" : "en",
    screen: row.screen as WhatsAppBotSession["screen"],
    environmentId: row.environmentId,
    environmentSlug: row.environmentSlug,
    shopCategorySlug: row.shopCategorySlug,
    searchQuery: row.searchQuery,
    page: row.page,
    updatedAt: row.updatedAt.getTime(),
    version: row.version,
    humanTakeover: Boolean(row.humanTakeover),
    checkoutName: row.checkoutName ?? null,
    checkoutLocality: row.checkoutLocality ?? null,
    checkoutFulfillment: fulfillment,
    checkoutIdempotencyKey: row.checkoutIdempotencyKey ?? null,
  };
}

export class PrismaWhatsAppSessionStore implements WhatsAppSessionStore {
  async get(customerKey: string): Promise<WhatsAppBotSession> {
    try {
      const row = await prisma.whatsAppBotSession.findUnique({ where: { customerKey } });
      if (!row || row.deletedAt) return defaultSession(customerKey);
      if (row.expiresAt.getTime() < Date.now()) return defaultSession(customerKey);
      return toSession(row) ?? defaultSession(customerKey);
    } catch (error) {
      throw new WhatsAppSessionStoreError(
        error instanceof Error ? error.message : "session_get_failed",
        "database_unavailable"
      );
    }
  }

  async save(session: WhatsAppBotSession): Promise<void> {
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    try {
      const existing = await prisma.whatsAppBotSession.findUnique({
        where: { customerKey: session.customerKey },
      });
      if (existing?.deletedAt) {
        throw new WhatsAppSessionStoreError("customer_deleted", "concurrency_conflict");
      }
      if (!existing) {
        await prisma.whatsAppBotSession.create({
          data: {
            customerKey: session.customerKey,
            locale: session.locale,
            screen: session.screen,
            environmentId: session.environmentId,
            environmentSlug: session.environmentSlug,
            shopCategorySlug: session.shopCategorySlug,
            searchQuery: session.searchQuery,
            page: session.page,
            humanTakeover: Boolean(session.humanTakeover),
            checkoutName: session.checkoutName ?? null,
            checkoutLocality: session.checkoutLocality ?? null,
            checkoutFulfillment: session.checkoutFulfillment ?? null,
            checkoutIdempotencyKey: session.checkoutIdempotencyKey ?? null,
            version: session.version ?? 1,
            expiresAt,
          },
        });
        return;
      }
      const expected = session.version != null ? session.version - 1 : existing.version;
      const updated = await prisma.whatsAppBotSession.updateMany({
        where: {
          customerKey: session.customerKey,
          version: expected,
          deletedAt: null,
        },
        data: {
          locale: session.locale,
          screen: session.screen,
          environmentId: session.environmentId,
          environmentSlug: session.environmentSlug,
          shopCategorySlug: session.shopCategorySlug,
          searchQuery: session.searchQuery,
          page: session.page,
          humanTakeover: Boolean(session.humanTakeover),
          checkoutName: session.checkoutName ?? null,
          checkoutLocality: session.checkoutLocality ?? null,
          checkoutFulfillment: session.checkoutFulfillment ?? null,
          checkoutIdempotencyKey: session.checkoutIdempotencyKey ?? null,
          version: { increment: 1 },
          expiresAt,
        },
      });
      if (updated.count !== 1) {
        throw new WhatsAppSessionStoreError("session_version_conflict", "concurrency_conflict");
      }
    } catch (error) {
      if (error instanceof WhatsAppSessionStoreError) throw error;
      throw new WhatsAppSessionStoreError(
        error instanceof Error ? error.message : "session_save_failed",
        "database_unavailable"
      );
    }
  }
}

/** Acquire a short customer lease without holding a transaction across Graph I/O. */
export async function acquireCustomerProcessingLease(
  customerKey: string,
  owner: string,
  now = Date.now()
): Promise<CustomerLeaseOutcome> {
  const fenceToken = newFenceToken();
  const leaseExpiresAt = new Date(now + CUSTOMER_LEASE_MS);
  const expiresAt = new Date(now + SESSION_TTL_MS);

  const existing = await prisma.whatsAppBotSession.findUnique({ where: { customerKey } });
  if (existing?.deletedAt) return { kind: "deleted" };

  if (
    existing?.processingLeaseOwner &&
    existing.processingLeaseExpiresAt &&
    existing.processingLeaseExpiresAt.getTime() > now &&
    existing.processingLeaseOwner !== owner
  ) {
    return { kind: "busy" };
  }

  if (!existing) {
    const created = await prisma.whatsAppBotSession.create({
      data: {
        customerKey,
        expiresAt,
        processingLeaseOwner: owner,
        processingLeaseExpiresAt: leaseExpiresAt,
        processingFenceToken: fenceToken,
      },
    });
    return { kind: "acquired", fenceToken, session: toSession(created)! };
  }

  const updated = await prisma.whatsAppBotSession.updateMany({
    where: {
      customerKey,
      deletedAt: null,
      OR: [
        { processingLeaseExpiresAt: null },
        { processingLeaseExpiresAt: { lt: new Date(now) } },
        { processingLeaseOwner: owner },
      ],
    },
    data: {
      processingLeaseOwner: owner,
      processingLeaseExpiresAt: leaseExpiresAt,
      processingFenceToken: fenceToken,
    },
  });
  if (updated.count !== 1) return { kind: "busy" };
  const row = await prisma.whatsAppBotSession.findUniqueOrThrow({ where: { customerKey } });
  return { kind: "acquired", fenceToken, session: toSession(row)! };
}

export async function releaseCustomerProcessingLease(
  customerKey: string,
  fenceToken: string
): Promise<void> {
  await prisma.whatsAppBotSession.updateMany({
    where: { customerKey, processingFenceToken: fenceToken },
    data: {
      processingLeaseOwner: null,
      processingLeaseExpiresAt: null,
      processingFenceToken: null,
    },
  });
}

/** Extend an owned customer lease without opening a transaction across Graph I/O. */
export async function renewCustomerProcessingLease(
  customerKey: string,
  fenceToken: string,
  now = Date.now()
): Promise<boolean> {
  const updated = await prisma.whatsAppBotSession.updateMany({
    where: {
      customerKey,
      processingFenceToken: fenceToken,
      deletedAt: null,
    },
    data: {
      processingLeaseExpiresAt: new Date(now + CUSTOMER_LEASE_MS),
    },
  });
  return updated.count === 1;
}

/**
 * Controlled recovery for abandoned non-terminal receipts.
 * Expired SENDING → UNCERTAIN (no blind resend).
 * Expired PROCESSING → RETRYABLE (bounded reclaim later).
 * Never touches active leases.
 */
export async function recoverAbandonedWhatsAppReceipts(now = Date.now()): Promise<{
  uncertain: number;
  retryable: number;
}> {
  const cutoff = new Date(now);
  const uncertain = await prisma.whatsAppMessageReceipt.updateMany({
    where: {
      status: "SENDING",
      leaseExpiresAt: { lt: cutoff },
    },
    data: {
      status: "UNCERTAIN",
      lastErrorCode: "abandoned_sending_lease",
      leaseOwner: null,
      leaseExpiresAt: null,
      fenceToken: null,
    },
  });
  const retryable = await prisma.whatsAppMessageReceipt.updateMany({
    where: {
      status: { in: ["PROCESSING", "RECEIVED"] },
      leaseExpiresAt: { lt: cutoff },
    },
    data: {
      status: "RETRYABLE",
      lastErrorCode: "abandoned_processing_lease",
      leaseOwner: null,
      leaseExpiresAt: null,
      fenceToken: null,
    },
  });
  return { uncertain: uncertain.count, retryable: retryable.count };
}

export async function claimMessageReceipt(input: {
  messageId: string;
  customerKey: string;
  owner: string;
  now?: number;
}): Promise<ClaimOutcome> {
  const now = input.now ?? Date.now();
  const fenceToken = newFenceToken();
  const leaseExpiresAt = new Date(now + CUSTOMER_LEASE_MS);
  const expiresAt = new Date(now + RECEIPT_RETENTION_MS);

  const deleted = await prisma.whatsAppBotSession.findUnique({
    where: { customerKey: input.customerKey },
    select: { deletedAt: true },
  });
  if (deleted?.deletedAt) return { kind: "deleted_customer" };

  try {
    await prisma.whatsAppMessageReceipt.create({
      data: {
        messageId: input.messageId,
        customerKey: input.customerKey,
        status: "PROCESSING",
        attemptCount: 1,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
        leaseOwner: input.owner,
        leaseExpiresAt,
        fenceToken,
        expiresAt,
      },
    });
    return { kind: "acquired", fenceToken, attemptCount: 1 };
  } catch {
    const existing = await prisma.whatsAppMessageReceipt.findUnique({
      where: { messageId: input.messageId },
    });
    if (!existing) return { kind: "failed_exhausted" };
    const status = asLifecycle(existing.status);
    if (status === "SENT") return { kind: "duplicate_sent" };
    if (status === "UNCERTAIN") return { kind: "uncertain_no_resend" };
    if (status === "FAILED" && existing.attemptCount >= existing.maxAttempts) {
      return { kind: "failed_exhausted" };
    }
    const leaseActive =
      existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() > now && existing.leaseOwner;
    if (leaseActive && existing.leaseOwner !== input.owner) return { kind: "in_flight" };

    if (status === "SENDING" && existing.leaseExpiresAt && existing.leaseExpiresAt.getTime() <= now) {
      await prisma.whatsAppMessageReceipt.updateMany({
        where: { messageId: input.messageId, fenceToken: existing.fenceToken ?? undefined },
        data: {
          status: "UNCERTAIN",
          lastErrorCode: "lease_expired_during_sending",
          leaseOwner: null,
          leaseExpiresAt: null,
          fenceToken: null,
        },
      });
      return { kind: "uncertain_no_resend" };
    }

    if (existing.attemptCount >= existing.maxAttempts) return { kind: "failed_exhausted" };

    const reclaimed = await prisma.whatsAppMessageReceipt.updateMany({
      where: {
        messageId: input.messageId,
        OR: [
          { leaseExpiresAt: null },
          { leaseExpiresAt: { lt: new Date(now) } },
          { status: "RETRYABLE" },
          { status: "RECEIVED" },
        ],
      },
      data: {
        status: "PROCESSING",
        attemptCount: { increment: 1 },
        leaseOwner: input.owner,
        leaseExpiresAt,
        fenceToken,
        lastErrorCode: null,
      },
    });
    if (reclaimed.count !== 1) return { kind: "in_flight" };
    const row = await prisma.whatsAppMessageReceipt.findUniqueOrThrow({
      where: { messageId: input.messageId },
    });
    return { kind: "acquired", fenceToken, attemptCount: row.attemptCount };
  }
}

/** Persist SENDING before the Graph HTTP request. Requires current fence. */
export async function markReceiptSending(input: {
  messageId: string;
  fenceToken: string;
  outboundKind: string;
  now?: number;
}): Promise<boolean> {
  const now = input.now ?? Date.now();
  const updated = await prisma.whatsAppMessageReceipt.updateMany({
    where: {
      messageId: input.messageId,
      fenceToken: input.fenceToken,
      status: "PROCESSING",
    },
    data: {
      status: "SENDING",
      outboundKind: input.outboundKind,
      leaseExpiresAt: new Date(now + SEND_LEASE_MS),
    },
  });
  return updated.count === 1;
}

export async function markReceiptSent(input: {
  messageId: string;
  fenceToken: string;
  graphMessageId?: string | null;
}): Promise<boolean> {
  const updated = await prisma.whatsAppMessageReceipt.updateMany({
    where: {
      messageId: input.messageId,
      fenceToken: input.fenceToken,
      status: { in: ["SENDING", "PROCESSING"] },
    },
    data: {
      status: "SENT",
      graphMessageId: input.graphMessageId ?? null,
      leaseOwner: null,
      leaseExpiresAt: null,
      fenceToken: null,
      lastErrorCode: null,
    },
  });
  return updated.count === 1;
}

export async function markReceiptOutcome(input: {
  messageId: string;
  fenceToken: string;
  outcome: "RETRYABLE" | "UNCERTAIN" | "FAILED";
  errorCode: string;
}): Promise<boolean> {
  const row = await prisma.whatsAppMessageReceipt.findFirst({
    where: { messageId: input.messageId, fenceToken: input.fenceToken },
  });
  if (!row) return false;
  const status =
    input.outcome === "RETRYABLE"
      ? nextRetryableOrFailed(row.attemptCount, row.maxAttempts)
      : input.outcome;
  const updated = await prisma.whatsAppMessageReceipt.updateMany({
    where: { messageId: input.messageId, fenceToken: input.fenceToken },
    data: {
      status,
      lastErrorCode: input.errorCode,
      leaseOwner: null,
      leaseExpiresAt: null,
      fenceToken: null,
    },
  });
  return updated.count === 1;
}

/**
 * File-store compatible adapter used until Hostinger switches WA_BOT_SESSION_BACKEND=database.
 * Maps claim/complete/release onto the lifecycle helpers when Prisma models exist.
 */
export class PrismaMessageReceiptStore implements MessageReceiptStore {
  constructor(private readonly owner = `pid:${process.pid}`) {}

  async claim(messageId: string): Promise<ClaimResult> {
    const outcome = await claimMessageReceipt({
      messageId,
      customerKey: "unknown",
      owner: this.owner,
    });
    if (outcome.kind === "acquired") return "new";
    if (outcome.kind === "in_flight") return "in_flight";
    return "duplicate";
  }

  async complete(messageId: string): Promise<void> {
    await prisma.whatsAppMessageReceipt.updateMany({
      where: { messageId, status: { in: ["PROCESSING", "SENDING"] } },
      data: {
        status: "SENT",
        leaseOwner: null,
        leaseExpiresAt: null,
        fenceToken: null,
      },
    });
  }

  async release(messageId: string): Promise<void> {
    const row = await prisma.whatsAppMessageReceipt.findUnique({ where: { messageId } });
    if (!row) return;
    if (row.status === "SENDING") {
      await prisma.whatsAppMessageReceipt.updateMany({
        where: { messageId, status: "SENDING" },
        data: {
          status: "UNCERTAIN",
          lastErrorCode: "released_after_sending",
          leaseOwner: null,
          leaseExpiresAt: null,
          fenceToken: null,
        },
      });
      return;
    }
    await prisma.whatsAppMessageReceipt.updateMany({
      where: { messageId, status: { in: ["PROCESSING", "RETRYABLE", "RECEIVED"] } },
      data: {
        status: nextRetryableOrFailed(row.attemptCount, row.maxAttempts),
        leaseOwner: null,
        leaseExpiresAt: null,
        fenceToken: null,
      },
    });
  }
}

/**
 * Soft-delete with a bounded deletion marker (default 72h webhook retry window).
 * customerKey must already be a hashed identifier (see hashCustomerKey).
 * Clears conversation-ish fields; does not retain raw phone numbers.
 */
export async function softDeleteWhatsAppCustomer(customerKey: string, now = Date.now()): Promise<void> {
  await prisma.whatsAppBotSession.updateMany({
    where: { customerKey },
    data: {
      deletedAt: new Date(now),
      deletionMarkerExpiresAt: new Date(now + DELETION_MARKER_TTL_MS),
      processingLeaseOwner: null,
      processingLeaseExpiresAt: null,
      processingFenceToken: null,
      searchQuery: null,
      lastInboundMessageId: null,
      environmentId: null,
      environmentSlug: null,
      shopCategorySlug: null,
    },
  });
}

export async function cleanupExpiredWhatsAppRows(now = Date.now()): Promise<{
  sessions: number;
  receipts: number;
  markers: number;
}> {
  const nowDate = new Date(now);
  const leaseIdle = [
    { processingLeaseExpiresAt: null },
    { processingLeaseExpiresAt: { lt: nowDate } },
  ];

  // Bounded deletion markers: purge after webhook retry window, never while leased.
  const markers = await prisma.whatsAppBotSession.deleteMany({
    where: {
      deletedAt: { not: null },
      deletionMarkerExpiresAt: { lt: nowDate },
      OR: leaseIdle,
    },
  });

  // Idle non-deleted sessions past TTL.
  const sessions = await prisma.whatsAppBotSession.deleteMany({
    where: {
      deletedAt: null,
      expiresAt: { lt: nowDate },
      OR: leaseIdle,
    },
  });

  // Terminal receipts only; keep RETRYABLE/PROCESSING/SENDING/RECEIVED for dup protection.
  const receipts = await prisma.whatsAppMessageReceipt.deleteMany({
    where: {
      expiresAt: { lt: nowDate },
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: nowDate } }],
      status: { in: ["SENT", "FAILED", "UNCERTAIN"] },
    },
  });
  return { sessions: sessions.count, receipts: receipts.count, markers: markers.count };
}

export { touchSession };
