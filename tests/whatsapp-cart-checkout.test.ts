import { describe, expect, it } from "vitest";
import { MemoryWhatsAppCartStore } from "@/lib/whatsapp-cloud/cart";
import { submitWhatsAppCheckoutMemory } from "@/lib/whatsapp-cloud/checkout";
import { createSeedDiscovery, type SeedDiscoveryProduct } from "@/lib/whatsapp-cloud/discovery";
import { handleWhatsAppConversation } from "@/lib/whatsapp-cloud/handlers";
import { navAddCart, navCheckoutConfirm, navFulfillment, navQty } from "@/lib/whatsapp-cloud/nav-ids";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";
import { toMinorUnits } from "@/lib/whatsapp-cloud/money";

const catalogues = [
  {
    id: "env_pets",
    slug: "pawmart",
    name: "PawMart",
    description: null,
    tagline: null,
  },
];
const categories = { pawmart: [{ slug: "food", name: "Pet Food", productCount: 1 }] };
const products: SeedDiscoveryProduct[] = [
  {
    id: "prod_food_1",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: "110005860",
    sku: "DOG-FOOD-1",
    slug: "premium-dog-food-110005860",
    name: "Premium Dog Food 15kg",
    displayPrice: 120,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/pawmart/product/premium-dog-food-110005860",
    whatsappCommerceStatus: "APPROVED",
  },
];

describe("WhatsApp cart and checkout", () => {
  it("adds quantity and keeps integer money totals", async () => {
    const carts = new MemoryWhatsAppCartStore();
    const discovery = createSeedDiscovery({ catalogues, categories, products });
    const sessions = new MemoryWhatsAppSessionStore();
    const key = "cart_cust_1";

    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navAddCart("env_pets", "prod_food_1") },
      discovery,
      sessions,
      carts,
    });
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navQty(5) },
      discovery,
      sessions,
      carts,
    });
    const snap = await carts.getSnapshot(key);
    expect(snap.itemCount).toBe(5);
    expect(snap.subtotalMinor).toBe(toMinorUnits(120) * 5);
  });

  it("deduplicates checkout confirmation via idempotency key", async () => {
    const carts = new MemoryWhatsAppCartStore();
    const product = products[0]!;
    await carts.addProduct({ customerKey: "c1", product, quantity: 2 });
    const snapshot = await carts.getSnapshot("c1");
    const completed = new Map<string, string>();
    const first = await submitWhatsAppCheckoutMemory({
      idempotencyKey: "key-1",
      snapshot,
      details: { customerName: "Test Buyer", fulfillment: "delivery" },
      completedKeys: completed,
    });
    const second = await submitWhatsAppCheckoutMemory({
      idempotencyKey: "key-1",
      snapshot,
      details: { customerName: "Test Buyer", fulfillment: "delivery" },
      completedKeys: completed,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.duplicate).toBe(true);
      expect(second.inquiryId).toBe(first.inquiryId);
    }
  });

  it("walks checkout confirmation buttons without claiming a paid order", async () => {
    const carts = new MemoryWhatsAppCartStore();
    const discovery = createSeedDiscovery({ catalogues, categories, products });
    const sessions = new MemoryWhatsAppSessionStore();
    const key = "cart_cust_2";
    await carts.addProduct({ customerKey: key, product: products[0]!, quantity: 1 });

    const { navCheckout } = await import("@/lib/whatsapp-cloud/nav-ids");
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navCheckout() },
      discovery,
      sessions,
      carts,
    });
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "text", body: "Ali Merchant" },
      discovery,
      sessions,
      carts,
    });
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "text", body: "Al Rayyan" },
      discovery,
      sessions,
      carts,
    });
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navFulfillment("delivery") },
      discovery,
      sessions,
      carts,
    });
    const confirmed = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navCheckoutConfirm() },
      discovery,
      sessions,
      carts,
    });
    expect(confirmed.messages[0]?.type).toBe("text");
    if (confirmed.messages[0]?.type === "text") {
      expect(confirmed.messages[0].text.toLowerCase()).toContain("inquiry");
      expect(confirmed.messages[0].text.toLowerCase()).not.toContain("payment received");
      expect(confirmed.messages[0].text.toLowerCase()).not.toContain("order confirmed");
    }
  });
});
