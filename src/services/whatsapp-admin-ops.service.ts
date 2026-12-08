/**
 * Admin operations for WhatsApp customers, support, analytics, and readiness.
 * Missing WhatsApp tables fail soft so unrelated admin pages keep working.
 */
import prisma from "@/lib/db";
import { readWhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import { formatMinorQar } from "@/lib/whatsapp-cloud/money";
import { PrismaWhatsAppCartStore } from "@/lib/whatsapp-cloud/cart";
import { sendStaffTextMessage } from "@/lib/whatsapp-cloud/staff-messaging";

export async function listWhatsAppCustomerSessions(limit = 50) {
  try {
    const sessions = await prisma.whatsAppBotSession.findMany({
      where: { deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: Math.min(100, Math.max(1, limit)),
      select: {
        customerKey: true,
        locale: true,
        screen: true,
        humanTakeover: true,
        updatedAt: true,
        expiresAt: true,
      },
    });
    const carts = await prisma.whatsAppCart.findMany({
      where: { customerKey: { in: sessions.map((s) => s.customerKey) } },
      include: { _count: { select: { items: true } } },
    });
    const cartByKey = new Map(carts.map((c) => [c.customerKey, c._count.items]));
    const support = await prisma.whatsAppSupportRequest.findMany({
      where: {
        customerKey: { in: sessions.map((s) => s.customerKey) },
        status: { in: ["PENDING", "ACTIVE"] },
      },
      orderBy: { updatedAt: "desc" },
    });
    const supportByKey = new Map<string, string>();
    for (const row of support) {
      if (!supportByKey.has(row.customerKey)) supportByKey.set(row.customerKey, row.status);
    }
    return sessions.map((session) => ({
      customerKeyPrefix: `${session.customerKey.slice(0, 10)}…`,
      customerKey: session.customerKey,
      locale: session.locale,
      screen: session.screen,
      humanTakeover: session.humanTakeover,
      updatedAt: session.updatedAt,
      cartItemCount: cartByKey.get(session.customerKey) ?? 0,
      supportStatus: supportByKey.get(session.customerKey) ?? null,
    }));
  } catch {
    return [];
  }
}

export async function getWhatsAppCustomerContext(customerKey: string) {
  const session = await prisma.whatsAppBotSession.findUnique({ where: { customerKey } });
  const carts = new PrismaWhatsAppCartStore();
  const cart = await carts.getSnapshot(customerKey);
  const support = await prisma.whatsAppSupportRequest.findMany({
    where: { customerKey },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
  const inquiries = await prisma.customerInquiry.findMany({
    where: {
      eventType: "WHATSAPP_CHECKOUT_INQUIRY",
      sessionId: customerKey.slice(0, 32),
    },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { items: true },
  });
  const consent = await prisma.whatsAppMarketingConsent.findUnique({ where: { customerKey } });
  return {
    session,
    cart: {
      itemCount: cart.itemCount,
      subtotal: formatMinorQar(cart.subtotalMinor, cart.currency),
      lines: cart.lines.map((line) => ({
        productCode: line.productCode,
        productName: line.productName,
        quantity: line.quantity,
        eligible: line.eligible,
      })),
    },
    support,
    inquiries: inquiries.map((row) => ({
      id: row.id,
      reference: row.id.slice(0, 8).toUpperCase(),
      itemCount: row.itemCount,
      estimatedTotal: row.estimatedTotal,
      createdAt: row.createdAt,
    })),
    consent: consent
      ? {
          optedIn: consent.optedIn,
          scope: consent.scope,
          source: consent.source,
          consentedAt: consent.consentedAt,
          optedOutAt: consent.optedOutAt,
        }
      : null,
  };
}

export async function listWhatsAppSupportRequests(limit = 50) {
  try {
    return await prisma.whatsAppSupportRequest.findMany({
      orderBy: { updatedAt: "desc" },
      take: Math.min(100, Math.max(1, limit)),
    });
  } catch {
    return [];
  }
}

export async function setSupportStatus(input: {
  id: string;
  status: "PENDING" | "ACTIVE" | "RESOLVED";
  assignedTo?: string | null;
  notes?: string | null;
  actorUserId?: string | null;
}) {
  const row = await prisma.whatsAppSupportRequest.update({
    where: { id: input.id },
    data: {
      status: input.status,
      assignedTo: input.assignedTo ?? undefined,
      notes: input.notes !== undefined ? input.notes : undefined,
      resolvedAt: input.status === "RESOLVED" ? new Date() : null,
      updatedAt: new Date(),
    },
  });
  if (input.actorUserId) {
    await prisma.auditLog.create({
      data: {
        userId: input.actorUserId,
        action: "WHATSAPP_SUPPORT_UPDATE",
        resource: "WhatsAppSupportRequest",
        resourceId: row.id,
        newValue: JSON.stringify({
          status: input.status,
          assignedTo: input.assignedTo ?? null,
        }),
      },
    });
  }
  return row;
}

export async function setHumanTakeover(
  customerKey: string,
  active: boolean,
  actorUserId?: string | null
) {
  await prisma.whatsAppBotSession.updateMany({
    where: { customerKey },
    data: {
      humanTakeover: active,
      screen: active ? "human_takeover" : "main",
      updatedAt: new Date(),
    },
  });
  if (actorUserId) {
    await prisma.auditLog.create({
      data: {
        userId: actorUserId,
        action: active ? "WHATSAPP_HUMAN_TAKEOVER" : "WHATSAPP_RESUME_BOT",
        resource: "WhatsAppBotSession",
        resourceId: customerKey.slice(0, 32),
        newValue: JSON.stringify({ humanTakeover: active }),
      },
    });
  }
}

/**
 * Draft/mock staff reply. Does not accept raw phone from the browser —
 * staff must supply digits only when live messaging is explicitly enabled.
 * Default mode returns mocked Graph body without network I/O.
 */
export async function draftOrSendStaffReply(input: {
  recipientDigits?: string;
  text: string;
  actorUserId: string;
}) {
  if (!input.recipientDigits) {
    return {
      ok: false as const,
      error:
        "Staff Cloud API replies require a verified recipient and WA_BOT_STAFF_MESSAGING_ENABLED=true. Use the business WhatsApp app for live customer chat until production messaging is approved.",
    };
  }
  const result = await sendStaffTextMessage({
    recipientDigits: input.recipientDigits,
    text: input.text,
  });
  await prisma.auditLog.create({
    data: {
      userId: input.actorUserId,
      action: "WHATSAPP_STAFF_REPLY_ATTEMPT",
      resource: "WhatsAppStaffMessage",
      resourceId: input.recipientDigits.slice(0, 4) + "…",
      newValue: JSON.stringify({
        mode: result.ok ? result.mode : "error",
        enabled: process.env.WA_BOT_STAFF_MESSAGING_ENABLED === "true",
      }),
    },
  });
  return result;
}

export async function getWhatsAppAnalyticsSummary(from: Date, to: Date) {
  const empty = {
    available: false,
    uniqueCustomers: 0,
    newCustomers: 0,
    returningCustomers: 0,
    catalogueInteractions: 0,
    searches: 0,
    searchesWithoutResults: 0,
    cartAdds: 0,
    activeCarts: 0,
    checkouts: 0,
    inquiries: 0,
    inquiryConversionRate: 0,
    supportRequests: 0,
    automationFailures: 0,
    optOuts: 0,
    reorderRebuilds: 0,
    popularProducts: [] as Array<{ productId: string; adds: number }>,
    definitions: {} as Record<string, string>,
  };
  try {
    const events = await prisma.whatsAppAnalyticsEvent.groupBy({
      by: ["eventType"],
      where: { createdAt: { gte: from, lte: to } },
      _count: { _all: true },
    });
    const count = (type: string) =>
      events.find((row) => row.eventType === type)?._count._all ?? 0;

    const uniqueRows = await prisma.whatsAppAnalyticsEvent.findMany({
      where: { createdAt: { gte: from, lte: to }, customerKey: { not: null } },
      distinct: ["customerKey"],
      select: { customerKey: true },
    });
    const uniqueCustomers = uniqueRows.length;

    const prior = await prisma.whatsAppAnalyticsEvent.findMany({
      where: {
        createdAt: { lt: from },
        customerKey: { in: uniqueRows.map((r) => r.customerKey!).filter(Boolean) },
      },
      distinct: ["customerKey"],
      select: { customerKey: true },
    });
    const returningCustomers = prior.length;
    const newCustomers = Math.max(0, uniqueCustomers - returningCustomers);

    const inquiries = await prisma.customerInquiry.count({
      where: {
        eventType: "WHATSAPP_CHECKOUT_INQUIRY",
        createdAt: { gte: from, lte: to },
      },
    });

    const activeCarts = await prisma.whatsAppCart.count({
      where: { expiresAt: { gt: new Date() } },
    });

    const cartAddEvents = await prisma.whatsAppAnalyticsEvent.findMany({
      where: { eventType: "cart_add", createdAt: { gte: from, lte: to } },
      select: { meta: true },
      take: 5000,
    });
    const popular = new Map<string, number>();
    for (const row of cartAddEvents) {
      try {
        const meta = row.meta ? (JSON.parse(row.meta) as { productId?: string }) : {};
        if (meta.productId) popular.set(meta.productId, (popular.get(meta.productId) ?? 0) + 1);
      } catch {
        /* ignore */
      }
    }
    const popularProducts = [...popular.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([productId, adds]) => ({ productId, adds }));

    const inquiryConversionRate =
      uniqueCustomers > 0 ? Number(((inquiries / uniqueCustomers) * 100).toFixed(2)) : 0;

    return {
      available: true,
      uniqueCustomers,
      newCustomers,
      returningCustomers,
      catalogueInteractions: count("catalogue_view"),
      searches: count("product_search"),
      searchesWithoutResults: count("product_search_empty"),
      cartAdds: count("cart_add"),
      activeCarts,
      checkouts: count("checkout_start"),
      inquiries,
      inquiryConversionRate,
      supportRequests: count("support_request"),
      automationFailures: count("automation_failure"),
      optOuts: count("marketing_opt_out"),
      reorderRebuilds: count("reorder_rebuild"),
      popularProducts,
      definitions: {
        uniqueCustomers: "Distinct HMAC customer keys with any analytics event in range.",
        newCustomers: "Unique customers in range with no prior analytics event before range start.",
        returningCustomers: "Unique customers in range who also had events before range start.",
        inquiries: "Submitted WHATSAPP_CHECKOUT_INQUIRY rows — not confirmed sales or revenue.",
        inquiryConversionRate: "inquiries ÷ uniqueCustomers × 100. Not a sales conversion rate.",
        activeCarts: "Non-expired WhatsAppCart rows at query time.",
      },
    };
  } catch {
    return empty;
  }
}

export async function listMarketingConsent(limit = 100) {
  try {
    return await prisma.whatsAppMarketingConsent.findMany({
      orderBy: { updatedAt: "desc" },
      take: Math.min(200, Math.max(1, limit)),
      select: {
        customerKey: true,
        optedIn: true,
        scope: true,
        source: true,
        consentedAt: true,
        optedOutAt: true,
        updatedAt: true,
      },
    });
  } catch {
    return [];
  }
}

export function getWhatsAppAutomationReadiness() {
  const config = readWhatsAppBotConfig();
  return {
    enabled: config.enabled,
    hasVerifyToken: Boolean(config.verifyToken),
    hasAppSecret: Boolean(config.appSecret),
    hasAccessToken: Boolean(config.accessToken),
    hasPhoneNumberId: Boolean(config.phoneNumberId),
    hasBusinessAccountId: Boolean(config.businessAccountId),
    hasCustomerPepper: Boolean(process.env.WA_BOT_CUSTOMER_PEPPER?.trim()),
    sessionBackend: process.env.WA_BOT_SESSION_BACKEND?.trim() || "file",
    testRecipientCount: config.testRecipients.size,
    staffMessagingEnabled: process.env.WA_BOT_STAFF_MESSAGING_ENABLED === "true",
    // Never include secret values.
  };
}
