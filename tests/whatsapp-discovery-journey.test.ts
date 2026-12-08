import { describe, expect, it } from "vitest";
import { handleWhatsAppConversation } from "@/lib/whatsapp-cloud/handlers";
import { createSeedDiscovery, type SeedDiscoveryProduct } from "@/lib/whatsapp-cloud/discovery";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";
import { navCatalogue, navCategory, navExplore, navProduct, navQuickOrder } from "@/lib/whatsapp-cloud/nav-ids";

const catalogues = [
  {
    id: "env_pets",
    slug: "pawmart",
    name: "PawMart",
    description: "Pet supplies",
    tagline: "Pets",
  },
];

const categories = {
  pawmart: [{ slug: "food", name: "Pet Food", productCount: 2 }],
};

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
  {
    id: "prod_unreviewed",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: "110009999",
    sku: "UNREV-1",
    slug: "mystery-110009999",
    name: "Mystery Treat",
    displayPrice: 12,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/pawmart/product/mystery-110009999",
    whatsappCommerceStatus: "UNREVIEWED",
  },
];

describe("Phase 4E discovery journey", () => {
  it("walks Hi → catalogues → category → product details", async () => {
    const sessions = new MemoryWhatsAppSessionStore();
    const discovery = createSeedDiscovery({ catalogues, categories, products });
    const key = "cust_journey_1";

    const hi = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "text", body: "Hi" },
      discovery,
      sessions,
    });
    expect(hi.messages[0]?.type).toBe("interactive_buttons");

    const explore = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navExplore() },
      discovery,
      sessions,
    });
    expect(explore.messages[0]?.type).toBe("interactive_list");

    const catalogue = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: navCatalogue("env_pets") },
      discovery,
      sessions,
    });
    expect(catalogue.messages[0]?.type).toBe("interactive_list");

    const category = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: navCategory("env_pets", "food") },
      discovery,
      sessions,
    });
    expect(category.messages[0]?.type).toBe("interactive_list");
    const list = category.messages[0];
    if (list?.type === "interactive_list") {
      const ids = list.sections[0]?.rows.map((row) => row.id) ?? [];
      expect(ids.some((id) => id.includes("prod_food_1") || id.includes("110005860"))).toBe(true);
      expect(ids.some((id) => id.includes("prod_unreviewed") || id.includes("110009999"))).toBe(
        false
      );
    }

    const product = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: navProduct("env_pets", "prod_food_1") },
      discovery,
      sessions,
    });
    expect(product.messages[0]?.type).toBe("interactive_buttons");
    if (product.messages[0]?.type === "interactive_buttons") {
      expect(product.messages[0].body).toContain("Premium Dog Food");
      expect(product.messages[0].body).toContain("110005860");
    }
  });

  it("supports Quick Order search by item code", async () => {
    const sessions = new MemoryWhatsAppSessionStore();
    const discovery = createSeedDiscovery({ catalogues, categories, products });
    const key = "cust_search_1";

    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: navQuickOrder() },
      discovery,
      sessions,
    });
    const results = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "text", body: "110005860" },
      discovery,
      sessions,
    });
    expect(results.messages[0]?.type).toBe("interactive_list");
  });

  it("persists language across session store reloads", async () => {
    const sessions = new MemoryWhatsAppSessionStore();
    const discovery = createSeedDiscovery({ catalogues, categories, products });
    const key = "cust_lang_1";
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: "m:lang:ar" },
      discovery,
      sessions,
    });
    const again = await sessions.get(key);
    expect(again.locale).toBe("ar-QA");
  });
});
