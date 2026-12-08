/**
 * Repeat ordering from the customer's own prior WhatsApp inquiries.
 * Never exposes another customer's history — lookup is by HMAC customerKey prefix in sessionId.
 */
import prisma from "@/lib/db";
import type { CartSnapshot } from "@/lib/whatsapp-cloud/cart";
import { prismaWhatsAppDiscovery } from "@/lib/whatsapp-cloud/discovery";
import type { WhatsAppCartStore } from "@/lib/whatsapp-cloud/cart";

export async function listOwnWhatsAppInquiries(customerKey: string, take = 5) {
  const sessionPrefix = customerKey.slice(0, 32);
  try {
    return await prisma.customerInquiry.findMany({
      where: {
        eventType: "WHATSAPP_CHECKOUT_INQUIRY",
        sessionId: sessionPrefix,
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(10, Math.max(1, take)),
      include: { items: true },
    });
  } catch {
    return [];
  }
}

/**
 * Re-adds currently eligible products from a prior inquiry into a new cart.
 * Prices are recalculated; confirmation is still required before a new inquiry.
 */
export async function rebuildCartFromInquiry(input: {
  customerKey: string;
  inquiryId: string;
  carts: WhatsAppCartStore;
}): Promise<{ ok: true; snapshot: CartSnapshot } | { ok: false; error: string }> {
  const sessionPrefix = input.customerKey.slice(0, 32);
  const inquiry = await prisma.customerInquiry.findFirst({
    where: {
      id: input.inquiryId,
      eventType: "WHATSAPP_CHECKOUT_INQUIRY",
      sessionId: sessionPrefix,
    },
    include: { items: true },
  });
  if (!inquiry) return { ok: false, error: "not_found" };

  await input.carts.clear(input.customerKey);
  for (const item of inquiry.items) {
    const envSlug = item.environmentSlug;
    if (!envSlug) continue;
    // Resolve via search of approved products by item code within catalogue when possible.
    const found = await prismaWhatsAppDiscovery.searchProducts({
      query: item.productId,
      page: 1,
      pageSize: 5,
      environmentSlug: envSlug,
    });
    const product = found.items.find((row) => row.productId === item.productId) ?? found.items[0];
    if (!product) continue;
    await input.carts.addProduct({
      customerKey: input.customerKey,
      product,
      quantity: Math.max(1, item.quantity),
    });
  }
  const snapshot = await input.carts.getSnapshot(input.customerKey);
  return { ok: true, snapshot };
}
