import { randomUUID } from "node:crypto";
import prisma from "@/lib/db";

export async function createSupportRequest(customerKey: string, locale: string): Promise<void> {
  try {
    await prisma.whatsAppSupportRequest.create({
      data: {
        id: randomUUID(),
        customerKey,
        status: "PENDING",
        locale,
        updatedAt: new Date(),
      },
    });
  } catch {
    // Missing tables must not break chatbot replies.
  }
}

export async function recordAnalyticsEvent(
  eventType: string,
  customerKey?: string | null,
  meta?: Record<string, unknown>
): Promise<void> {
  try {
    await prisma.whatsAppAnalyticsEvent.create({
      data: {
        id: randomUUID(),
        eventType,
        customerKey: customerKey ?? null,
        meta: meta ? JSON.stringify(meta) : null,
      },
    });
  } catch {
    /* fail open for analytics */
  }
}

export async function handleMarketingOptOut(customerKey: string, source: string): Promise<void> {
  try {
    await prisma.whatsAppMarketingConsent.upsert({
      where: { customerKey },
      create: {
        id: randomUUID(),
        customerKey,
        optedIn: false,
        scope: "marketing",
        source,
        optedOutAt: new Date(),
        updatedAt: new Date(),
      },
      update: {
        optedIn: false,
        source,
        optedOutAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await recordAnalyticsEvent("marketing_opt_out", customerKey, { source });
  } catch {
    /* fail closed for marketing only — shopping continues */
  }
}

export async function setMarketingOptIn(input: {
  customerKey: string;
  source: string;
  scope?: string;
}): Promise<void> {
  await prisma.whatsAppMarketingConsent.upsert({
    where: { customerKey: input.customerKey },
    create: {
      id: randomUUID(),
      customerKey: input.customerKey,
      optedIn: true,
      scope: input.scope ?? "marketing",
      source: input.source,
      consentedAt: new Date(),
      optedOutAt: null,
      updatedAt: new Date(),
    },
    update: {
      optedIn: true,
      scope: input.scope ?? "marketing",
      source: input.source,
      consentedAt: new Date(),
      optedOutAt: null,
      updatedAt: new Date(),
    },
  });
}

export async function isMarketingAllowed(customerKey: string): Promise<boolean> {
  try {
    const row = await prisma.whatsAppMarketingConsent.findUnique({ where: { customerKey } });
    return Boolean(row?.optedIn);
  } catch {
    return false;
  }
}
