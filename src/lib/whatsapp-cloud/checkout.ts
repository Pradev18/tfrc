/**
 * WhatsApp checkout → CustomerInquiry (quotation / order inquiry, not a confirmed sale).
 * Idempotent via WhatsAppCheckoutAttempt.idempotencyKey uniqueness.
 */
import { createHash, randomUUID } from "node:crypto";
import prisma from "@/lib/db";
import type { CartSnapshot } from "@/lib/whatsapp-cloud/cart";
import { fromMinorUnits } from "@/lib/whatsapp-cloud/money";
import { createCustomerInquiry } from "@/services/inquiry.service";

export type CheckoutDetails = {
  customerName: string;
  companyName?: string | null;
  contactPhone?: string | null;
  locality?: string | null;
  fulfillment: "delivery" | "collection" | "unspecified";
  notes?: string | null;
};

export type CheckoutResult =
  | { ok: true; inquiryId: string; reference: string; duplicate: boolean }
  | { ok: false; error: "empty_cart" | "ineligible_items" | "price_changed" | "persist_failed" };

function payloadHash(details: CheckoutDetails, snapshot: CartSnapshot): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        details,
        lines: snapshot.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitPriceMinor: line.unitPriceMinor,
        })),
      }),
      "utf8"
    )
    .digest("hex");
}

export function buildCheckoutIdempotencyKey(customerKey: string, attemptSalt: string): string {
  return createHash("sha256").update(`${customerKey}:${attemptSalt}`, "utf8").digest("hex");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readCompletedAttempt(
  idempotencyKey: string
): Promise<{ inquiryId: string } | null> {
  const row = await prisma.whatsAppCheckoutAttempt.findUnique({
    where: { idempotencyKey },
  });
  if (row?.status === "COMPLETED" && row.inquiryId) {
    return { inquiryId: row.inquiryId };
  }
  return null;
}

async function waitForCompletedAttempt(
  idempotencyKey: string
): Promise<{ inquiryId: string } | null> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const done = await readCompletedAttempt(idempotencyKey);
    if (done) return done;
    await sleep(25);
  }
  return readCompletedAttempt(idempotencyKey);
}

export async function submitWhatsAppCheckout(input: {
  customerKey: string;
  idempotencyKey: string;
  snapshot: CartSnapshot;
  details: CheckoutDetails;
  locale: string;
}): Promise<CheckoutResult> {
  const eligible = input.snapshot.lines.filter((line) => line.eligible);
  if (eligible.length === 0) return { ok: false, error: "empty_cart" };
  if (input.snapshot.hasIneligible) return { ok: false, error: "ineligible_items" };
  if (input.snapshot.hasPriceChanges) return { ok: false, error: "price_changed" };

  const hash = payloadHash(input.details, input.snapshot);

  try {
    const already = await readCompletedAttempt(input.idempotencyKey);
    if (already) {
      return {
        ok: true,
        inquiryId: already.inquiryId,
        reference: already.inquiryId.slice(0, 8).toUpperCase(),
        duplicate: true,
      };
    }

    let ownsAttempt = false;
    try {
      await prisma.whatsAppCheckoutAttempt.create({
        data: {
          id: randomUUID(),
          idempotencyKey: input.idempotencyKey,
          customerKey: input.customerKey,
          status: "PENDING",
          payloadHash: hash,
          updatedAt: new Date(),
        },
      });
      ownsAttempt = true;
    } catch {
      const waited = await waitForCompletedAttempt(input.idempotencyKey);
      if (waited) {
        return {
          ok: true,
          inquiryId: waited.inquiryId,
          reference: waited.inquiryId.slice(0, 8).toUpperCase(),
          duplicate: true,
        };
      }
      // Stale PENDING with no inquiry — do not create a second inquiry.
      return { ok: false, error: "persist_failed" };
    }

    if (!ownsAttempt) return { ok: false, error: "persist_failed" };

    const estimatedTotal = fromMinorUnits(input.snapshot.subtotalMinor);
    const whatsappMessage = [
      "WhatsApp shopping inquiry (not a confirmed order)",
      `Name: ${input.details.customerName}`,
      input.details.companyName ? `Company: ${input.details.companyName}` : null,
      input.details.locality ? `Locality: ${input.details.locality}` : null,
      `Fulfillment: ${input.details.fulfillment}`,
      input.details.notes ? `Notes: ${input.details.notes}` : null,
      "",
      ...eligible.map(
        (line) =>
          `- ${line.productName} (${line.productCode}) × ${line.quantity} @ ${fromMinorUnits(line.unitPriceMinor).toFixed(2)} ${line.currency}`
      ),
      "",
      `Subtotal snapshot: ${estimatedTotal.toFixed(2)} ${input.snapshot.currency}`,
      "Delivery charges not calculated.",
    ]
      .filter(Boolean)
      .join("\n");

    const inquiry = await createCustomerInquiry(
      {
        eventType: "WHATSAPP_CHECKOUT_INQUIRY",
        sessionId: input.customerKey.slice(0, 32),
        customerName: input.details.customerName,
        customerPhone: input.details.contactPhone ?? undefined,
        environmentSlug: eligible[0]?.environmentSlug,
        environmentName: eligible[0]?.environmentSlug,
        pagePath: "/whatsapp/checkout",
        itemCount: eligible.reduce((sum, line) => sum + line.quantity, 0),
        estimatedTotal,
        currency: input.snapshot.currency,
        whatsappMessage,
        metadata: {
          source: "whatsapp_bot",
          locale: input.locale,
          fulfillment: input.details.fulfillment,
          companyName: input.details.companyName ?? null,
          locality: input.details.locality ?? null,
          quotationRequired: true,
          confirmedOrder: false,
          idempotencyKey: input.idempotencyKey,
        },
        items: eligible.map((line) => ({
          productId: line.productCode,
          productName: line.productName,
          slug: line.slug,
          price: fromMinorUnits(line.unitPriceMinor),
          quantity: line.quantity,
          currency: line.currency,
          environmentSlug: line.environmentSlug,
          environmentName: line.environmentSlug,
        })),
      },
      { ipAddress: null, userAgent: "whatsapp-cloud-bot", geo: undefined }
    );

    await prisma.whatsAppCheckoutAttempt.update({
      where: { idempotencyKey: input.idempotencyKey },
      data: {
        status: "COMPLETED",
        inquiryId: inquiry.id,
        updatedAt: new Date(),
      },
    });

    return {
      ok: true,
      inquiryId: inquiry.id,
      reference: inquiry.id.slice(0, 8).toUpperCase(),
      duplicate: false,
    };
  } catch (error) {
    try {
      const raced = await waitForCompletedAttempt(input.idempotencyKey);
      if (raced) {
        return {
          ok: true,
          inquiryId: raced.inquiryId,
          reference: raced.inquiryId.slice(0, 8).toUpperCase(),
          duplicate: true,
        };
      }
    } catch {
      /* fall through */
    }
    console.error("[whatsapp-checkout] persist failed", {
      name: error instanceof Error ? error.name : "Error",
    });
    return { ok: false, error: "persist_failed" };
  }
}

/** Memory/test checkout that never touches Prisma inquiries. */
export async function submitWhatsAppCheckoutMemory(input: {
  idempotencyKey: string;
  snapshot: CartSnapshot;
  details: CheckoutDetails;
  completedKeys: Map<string, string>;
}): Promise<CheckoutResult> {
  const eligible = input.snapshot.lines.filter((line) => line.eligible);
  if (eligible.length === 0) return { ok: false, error: "empty_cart" };
  if (input.snapshot.hasIneligible) return { ok: false, error: "ineligible_items" };
  if (input.snapshot.hasPriceChanges) return { ok: false, error: "price_changed" };
  const existing = input.completedKeys.get(input.idempotencyKey);
  if (existing) {
    return {
      ok: true,
      inquiryId: existing,
      reference: existing.slice(0, 8).toUpperCase(),
      duplicate: true,
    };
  }
  const inquiryId = randomUUID();
  input.completedKeys.set(input.idempotencyKey, inquiryId);
  return {
    ok: true,
    inquiryId,
    reference: inquiryId.slice(0, 8).toUpperCase(),
    duplicate: false,
  };
}
