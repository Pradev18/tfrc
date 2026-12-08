import { describe, expect, it, vi, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { processWhatsAppAutomation } from "@/lib/whatsapp-cloud/automation";
import { buildCloudApiBody } from "@/lib/whatsapp-cloud/client";
import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import {
  evaluateWhatsAppProductEligibility,
  isWhatsAppCategoryLabelEligible,
  isWhatsAppProductEligible,
} from "@/lib/whatsapp-cloud/eligibility";
import { createSeedDiscovery, type SeedDiscoveryProduct } from "@/lib/whatsapp-cloud/discovery";
import { handleWhatsAppConversation } from "@/lib/whatsapp-cloud/handlers";
import { FileMessageReceiptStore } from "@/lib/whatsapp-cloud/idempotency";
import { navCatalogue, navCategory, navProduct, parseNavId } from "@/lib/whatsapp-cloud/nav-ids";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";

const PHONE_NUMBER_ID = "100000000000001";
const BUSINESS_ID = "200000000000002";
const RECIPIENT = "97450000000";

const catalogues = [
  {
    id: "env_pets",
    slug: "pawmart",
    name: "PawMart",
    description: "Pet supplies",
    tagline: "Pets",
  },
  {
    id: "env_tools",
    slug: "hardware",
    name: "Pro Tools",
    description: "Tools",
    tagline: "Hardware",
  },
];

const categories = {
  pawmart: [
    { slug: "food", name: "Pet Food", productCount: 2 },
    { slug: "toys", name: "Toys", productCount: 1 },
  ],
  hardware: [{ slug: "hand-tools", name: "Hand Tools", productCount: 1 }],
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
    id: "prod_food_2",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: "110005861",
    sku: "CAT-FOOD-1",
    slug: "cat-tuna-110005861",
    name: "Cat Tuna Feast",
    displayPrice: 18,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/pawmart/product/cat-tuna-110005861",
    whatsappCommerceStatus: "APPROVED",
  },
  {
    id: "prod_toy_1",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "toys",
    productId: "220001111",
    sku: "TOY-1",
    slug: "rubber-ball-220001111",
    name: "Rubber Ball",
    displayPrice: 9.5,
    currency: "QAR",
    isInStock: false,
    url: "https://tfrcwholesale.com/pawmart/product/rubber-ball-220001111",
    whatsappCommerceStatus: "APPROVED",
  },
  {
    id: "prod_gun_1",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: "999000001",
    sku: "BAD-1",
    slug: "tactical-rifle-case-999000001",
    name: "Tactical Rifle Cleaning Kit",
    displayPrice: 50,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/pawmart/product/tactical-rifle-case-999000001",
    whatsappCommerceStatus: "APPROVED",
  },
  {
    id: "prod_unreviewed_1",
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: "110009999",
    sku: "UNREV-1",
    slug: "mystery-treat-110009999",
    name: "Mystery Treat Pack",
    displayPrice: 12,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/pawmart/product/mystery-treat-110009999",
    whatsappCommerceStatus: "UNREVIEWED",
  },
  {
    id: "prod_tool_1",
    environmentId: "env_tools",
    environmentSlug: "hardware",
    shopCategorySlug: "hand-tools",
    productId: "330001000",
    sku: "HAMMER-1",
    slug: "claw-hammer-330001000",
    name: "Claw Hammer",
    displayPrice: 35,
    currency: "QAR",
    isInStock: true,
    url: "https://tfrcwholesale.com/hardware/product/claw-hammer-330001000",
    whatsappCommerceStatus: "APPROVED",
  },
];

function discovery() {
  return createSeedDiscovery({ catalogues, categories, products });
}

function config(overrides: Partial<WhatsAppBotConfig> = {}): WhatsAppBotConfig {
  return {
    verifyToken: "verify",
    appSecret: "secret",
    accessToken: "access-token",
    phoneNumberId: PHONE_NUMBER_ID,
    businessAccountId: BUSINESS_ID,
    graphApiVersion: "v25.0",
    enabled: true,
    testRecipients: new Set([RECIPIENT]),
    ...overrides,
  };
}

function buttonPayload(buttonId: string, messageId = `wamid.${buttonId}`) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: RECIPIENT,
                  id: messageId,
                  type: "interactive",
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: buttonId, title: "Button" },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function listPayload(rowId: string, messageId = `wamid.list.${rowId}`) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: RECIPIENT,
                  id: messageId,
                  type: "interactive",
                  interactive: {
                    type: "list_reply",
                    list_reply: { id: rowId, title: "Row" },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

describe("WhatsApp eligibility", () => {
  it("excludes restricted weapons and shooting goods", () => {
    expect(
      isWhatsAppProductEligible({
        name: "Tactical Rifle Cleaning Kit",
        slug: "tactical-rifle",
        productId: "1",
        status: "ACTIVE",
        whatsappCommerceStatus: "APPROVED",
      })
    ).toBe(false);
    expect(
      evaluateWhatsAppProductEligibility({
        name: "9mm Ammunition Box",
        slug: "ammo",
        productId: "2",
        status: "ACTIVE",
        whatsappCommerceStatus: "APPROVED",
      }).reason
    ).toBe("restricted_policy");
    expect(isWhatsAppCategoryLabelEligible("Firearms", "firearms")).toBe(false);
  });

  it("excludes unreviewed products even when they look ordinary", () => {
    expect(
      evaluateWhatsAppProductEligibility({
        name: "Mystery Treat Pack",
        slug: "mystery-treat",
        productId: "110009999",
        status: "ACTIVE",
        whatsappCommerceStatus: "UNREVIEWED",
      }).reason
    ).toBe("unreviewed");
    expect(
      isWhatsAppProductEligible({
        name: "Mystery Treat Pack",
        slug: "mystery-treat",
        productId: "110009999",
        status: "ACTIVE",
      })
    ).toBe(false);
  });

  it("allows only explicitly approved ordinary products", () => {
    expect(
      isWhatsAppProductEligible({
        name: "Premium Dog Food 15kg",
        slug: "premium-dog-food",
        productId: "110005860",
        status: "ACTIVE",
        whatsappCommerceStatus: "APPROVED",
      })
    ).toBe(true);
  });
});

describe("WhatsApp navigation ids", () => {
  it("parses deterministic ids and rejects arbitrary values", () => {
    expect(parseNavId("explore_catalogues")).toEqual({ kind: "explore" });
    expect(parseNavId(navCatalogue("env_pets"))).toEqual({
      kind: "catalogue",
      environmentId: "env_pets",
    });
    expect(parseNavId(navCategory("env_pets", "food"))).toEqual({
      kind: "category",
      environmentId: "env_pets",
      shopSlug: "food",
    });
    expect(parseNavId("c:../../etc/passwd")).toBeNull();
    expect(parseNavId("not-a-real-id")).toBeNull();
  });
});

describe("WhatsApp discovery conversation", () => {
  const sessions = new MemoryWhatsAppSessionStore();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists storefront catalogues from the seed database", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "button", id: "explore_catalogues" },
      discovery: discovery(),
      sessions,
    });
    expect(result.messages[0]?.type).toBe("interactive_list");
    if (result.messages[0]?.type !== "interactive_list") return;
    const ids = result.messages[0].sections[0]?.rows.map((row) => row.id) ?? [];
    expect(ids).toContain(navCatalogue("env_pets"));
    expect(ids).toContain(navCatalogue("env_tools"));
    const body = buildCloudApiBody(RECIPIENT, result.messages[0]);
    expect(body.interactive).toMatchObject({ type: "list" });
  });

  it("lists categories for a selected catalogue", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navCatalogue("env_pets") },
      discovery: discovery(),
      sessions,
    });
    expect(result.messages[0]?.type).toBe("interactive_list");
    if (result.messages[0]?.type !== "interactive_list") return;
    const titles = result.messages[0].sections[0]?.rows.map((row) => row.title) ?? [];
    expect(titles).toContain("Pet Food");
    expect(titles).toContain("Toys");
  });

  it("lists eligible products and omits restricted ones", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navCategory("env_pets", "food") },
      discovery: discovery(),
      sessions,
    });
    expect(result.messages[0]?.type).toBe("interactive_list");
    if (result.messages[0]?.type !== "interactive_list") return;
    const titles = result.messages[0].sections[0]?.rows.map((row) => row.title) ?? [];
    expect(titles).toContain("Premium Dog Food 15kg");
    expect(titles.some((title) => /rifle/i.test(title))).toBe(false);
  });

  it("returns product details with a direct product URL", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navProduct("env_pets", "prod_food_1") },
      discovery: discovery(),
      sessions,
    });
    expect(result.messages[0]?.type).toBe("interactive_buttons");
    if (result.messages[0]?.type !== "interactive_buttons") return;
    expect(result.messages[0].body).toContain("110005860");
    expect(result.messages[0].body).toContain("QAR 120.00");
    expect(result.messages[0].body).toContain(
      "https://tfrcwholesale.com/pawmart/product/premium-dog-food-110005860"
    );
  });

  it("supports quick order search by item code", async () => {
    const prompt = await handleWhatsAppConversation({
      customerKey: "97450000001",
      inbound: { type: "button", id: "quick_order" },
      discovery: discovery(),
      sessions,
    });
    expect(prompt.messages[0]).toMatchObject({ type: "text" });
    const results = await handleWhatsAppConversation({
      customerKey: "97450000001",
      inbound: { type: "text", body: "110005860" },
      discovery: discovery(),
      sessions,
    });
    expect(results.messages[0]?.type).toBe("interactive_list");
    if (results.messages[0]?.type !== "interactive_list") return;
    expect(results.messages[0].body).toMatch(/110005860|Premium Dog Food/i);
  });

  it("paginates catalogues when more than one page exists", async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      id: `env_${index}`,
      slug: `cat-${index}`,
      name: `Catalogue ${index + 1}`,
      description: null,
      tagline: null,
    }));
    const result = await handleWhatsAppConversation({
      customerKey: "97450000002",
      inbound: { type: "button", id: "explore_catalogues" },
      discovery: createSeedDiscovery({
        catalogues: many,
        categories: {},
        products: [],
      }),
      sessions,
    });
    expect(result.messages[0]?.type).toBe("interactive_list");
    if (result.messages[0]?.type !== "interactive_list") return;
    const ids = result.messages[0].sections[0]?.rows.map((row) => row.id) ?? [];
    expect(ids.some((id) => id.startsWith("pg:cat:"))).toBe(true);
    expect(ids.length).toBeLessThanOrEqual(10);
  });

  it("handles back navigation from products to categories", async () => {
    const key = "97450000003";
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: navCatalogue("env_pets") },
      discovery: discovery(),
      sessions,
    });
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: navCategory("env_pets", "food") },
      discovery: discovery(),
      sessions,
    });
    const back = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "list", id: "m:back" },
      discovery: discovery(),
      sessions,
    });
    expect(back.messages[0]?.type).toBe("interactive_list");
    if (back.messages[0]?.type !== "interactive_list") return;
    expect(back.messages[0].header).toMatch(/Categor/i);
  });

  it("rejects invalid selection ids", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: "totally-invalid" },
      discovery: discovery(),
      sessions,
    });
    expect(result.messages[0]).toMatchObject({ type: "text" });
    if (result.messages[0]?.type === "text") {
      expect(result.messages[0].text.toLowerCase()).toMatch(/valid|menu/);
    }
  });

  it("handles missing catalogue and product gracefully", async () => {
    const missingCat = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navCatalogue("missing_env") },
      discovery: discovery(),
      sessions,
    });
    expect(missingCat.messages[0]).toMatchObject({ type: "text" });
    const missingProduct = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navProduct("env_pets", "missing_prod") },
      discovery: discovery(),
      sessions,
    });
    expect(missingProduct.messages[0]).toMatchObject({ type: "text" });
  });

  it("switches language to Arabic for navigation labels", async () => {
    const key = "97450000004";
    await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: "m:lang:ar" },
      discovery: discovery(),
      sessions,
    });
    const explore = await handleWhatsAppConversation({
      customerKey: key,
      inbound: { type: "button", id: "explore_catalogues" },
      discovery: discovery(),
      sessions,
    });
    expect(explore.messages[0]?.type).toBe("interactive_list");
    if (explore.messages[0]?.type !== "interactive_list") return;
    expect(explore.messages[0].header).toContain("الكتالوجات");
  });

  it("does not send when automation is disabled", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-disc-"));
    const fetchImpl = vi.fn();
    const result = await processWhatsAppAutomation(buttonPayload("explore_catalogues"), {
      config: config({ enabled: false }),
      store: new FileMessageReceiptStore(dir),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: discovery(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });

  it("skips unauthorized recipients", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-disc-"));
    const fetchImpl = vi.fn();
    const payload = buttonPayload("explore_catalogues");
    payload.entry[0].changes[0].value.messages[0].from = "97459999999";
    const result = await processWhatsAppAutomation(payload, {
      config: config(),
      store: new FileMessageReceiptStore(dir),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: discovery(),
      fetchImpl,
    });
    expect(result.skipped).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });

  it("deduplicates message ids", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-disc-"));
    const store = new FileMessageReceiptStore(dir);
    const sessions = new MemoryWhatsAppSessionStore();
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const payload = buttonPayload("explore_catalogues", "wamid.dup.1");
    const first = await processWhatsAppAutomation(payload, {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl,
    });
    const second = await processWhatsAppAutomation(payload, {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl,
    });
    expect(first.sent).toBe(1);
    expect(second.skipped).toBe(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    rmSync(dir, { recursive: true, force: true });
  });
});
