import { describe, expect, it, vi } from "vitest";
import { processWhatsAppAutomation } from "@/lib/whatsapp-cloud/automation";
import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import {
  createSeedDiscovery,
  paginateEligible,
  type SeedDiscoveryProduct,
} from "@/lib/whatsapp-cloud/discovery";
import { handleWhatsAppConversation } from "@/lib/whatsapp-cloud/handlers";
import { FileMessageReceiptStore } from "@/lib/whatsapp-cloud/idempotency";
import {
  assertValidOutbound,
  contentRowBudget,
  validateOutboundMessage,
  WA_LIMITS,
} from "@/lib/whatsapp-cloud/limits";
import { navCategory, navProduct } from "@/lib/whatsapp-cloud/nav-ids";
import {
  DatabaseRequiredWhatsAppSessionStore,
  MemoryWhatsAppSessionStore,
} from "@/lib/whatsapp-cloud/session";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PHONE_NUMBER_ID = "100000000000001";
const BUSINESS_ID = "200000000000002";
const RECIPIENT = "97450000000";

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

function approvedProduct(
  index: number,
  overrides: Partial<SeedDiscoveryProduct> = {}
): SeedDiscoveryProduct {
  const code = String(110000000 + index);
  return {
    id: `prod_${index}`,
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: code,
    sku: `SKU-${index}`,
    slug: `item-${code}`,
    name: `Product ${index}`,
    displayPrice: 10 + index,
    currency: "QAR",
    isInStock: true,
    url: `https://tfrcwholesale.com/pawmart/product/item-${code}`,
    whatsappCommerceStatus: "APPROVED",
    ...overrides,
  };
}

describe("WhatsApp Meta payload limits", () => {
  it("reserves navigation rows before computing content capacity", () => {
    expect(
      contentRowBudget({ hasPrev: false, hasNext: false, includeBack: false, includeMenu: true })
    ).toBe(9);
    expect(
      contentRowBudget({ hasPrev: true, hasNext: true, includeBack: true, includeMenu: true })
    ).toBe(6);
  });

  it("rejects list payloads with more than 10 rows", () => {
    const issues = validateOutboundMessage({
      type: "interactive_list",
      body: "body",
      button: "Open",
      sections: [
        {
          rows: Array.from({ length: 11 }, (_, index) => ({
            id: `r${index}`,
            title: `Row ${index}`,
          })),
        },
      ],
    });
    expect(issues.some((issue) => issue.path === "rows")).toBe(true);
  });

  it("truncates long English and Arabic labels to Meta limits", () => {
    const longEn =
      "Premium Super Extra Long Wholesale Dog Food Chicken Rice Vegetable Mix Family Pack";
    const longAr = "طعام كلاب فاخر بالجملة مع الأرز والخضار والدجاج للعائلة الكبيرة جداً جداً";
    const normalized = assertValidOutbound({
      type: "interactive_list",
      header: longEn,
      body: "body",
      button: "Open catalogue now please",
      sections: [
        {
          title: longAr,
          rows: [
            {
              id: "c:env_pets",
              title: longEn,
              description: longAr,
            },
            { id: "m:main", title: "Main Menu" },
          ],
        },
      ],
    });
    expect(normalized.type).toBe("interactive_list");
    if (normalized.type !== "interactive_list") return;
    expect(normalized.button.length).toBeLessThanOrEqual(WA_LIMITS.listButton);
    expect(normalized.sections[0]?.rows[0]?.title.length).toBeLessThanOrEqual(WA_LIMITS.rowTitle);
    expect(normalized.sections[0]?.rows[0]?.description?.length ?? 0).toBeLessThanOrEqual(
      WA_LIMITS.rowDescription
    );
    expect(validateOutboundMessage(normalized)).toEqual([]);
  });
});

describe("WhatsApp pagination and eligibility", () => {
  it("paginates only after eligibility filtering with stable boundaries", async () => {
    const products = [
      ...Array.from({ length: 10 }, (_, index) => approvedProduct(index + 1)),
      approvedProduct(50, {
        id: "restricted",
        productId: "999000001",
        name: "Tactical Rifle Cleaning Kit",
        slug: "tactical-rifle",
      }),
      approvedProduct(51, {
        id: "unreviewed",
        productId: "110009999",
        name: "Mystery Treat Pack",
        slug: "mystery-treat",
        whatsappCommerceStatus: "UNREVIEWED",
      }),
    ];
    const discovery = createSeedDiscovery({
      catalogues: [
        {
          id: "env_pets",
          slug: "pawmart",
          name: "PawMart",
          description: null,
          tagline: null,
        },
      ],
      categories: { pawmart: [{ slug: "food", name: "Pet Food", productCount: 10 }] },
      products,
    });

    const pageSize = 4;
    const first = await discovery.listProducts({
      environmentSlug: "pawmart",
      shopCategorySlug: "food",
      page: 1,
      pageSize,
    });
    const middle = await discovery.listProducts({
      environmentSlug: "pawmart",
      shopCategorySlug: "food",
      page: 2,
      pageSize,
    });
    const last = await discovery.listProducts({
      environmentSlug: "pawmart",
      shopCategorySlug: "food",
      page: 3,
      pageSize,
    });

    expect(first.total).toBe(10);
    expect(first.items).toHaveLength(4);
    expect(first.hasPrev).toBe(false);
    expect(first.hasNext).toBe(true);
    expect(middle.hasPrev).toBe(true);
    expect(middle.hasNext).toBe(true);
    expect(last.items).toHaveLength(2);
    expect(last.hasNext).toBe(false);
    expect(last.hasPrev).toBe(true);

    const ids = [...first.items, ...middle.items, ...last.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.some((id) => id === "restricted" || id === "unreviewed")).toBe(false);
  });

  it("keeps interactive lists at or under 10 total rows including navigation", async () => {
    const catalogues = Array.from({ length: 20 }, (_, index) => ({
      id: `env_${index}`,
      slug: `cat-${index}`,
      name: `Catalogue ${index + 1}`,
      description: null,
      tagline: null,
    }));
    const sessions = new MemoryWhatsAppSessionStore();
    const first = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "button", id: "explore_catalogues" },
      discovery: createSeedDiscovery({ catalogues, categories: {}, products: [] }),
      sessions,
    });
    expect(first.messages[0]?.type).toBe("interactive_list");
    if (first.messages[0]?.type !== "interactive_list") return;
    const rowCount = first.messages[0].sections.reduce((sum, section) => sum + section.rows.length, 0);
    expect(rowCount).toBeLessThanOrEqual(10);
    expect(validateOutboundMessage(first.messages[0])).toEqual([]);

    const next = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: "m:next" },
      discovery: createSeedDiscovery({ catalogues, categories: {}, products: [] }),
      sessions,
    });
    expect(next.messages[0]?.type).toBe("interactive_list");
    if (next.messages[0]?.type !== "interactive_list") return;
    const nextCount = next.messages[0].sections.reduce((sum, section) => sum + section.rows.length, 0);
    expect(nextCount).toBeLessThanOrEqual(10);
  });

  it("hides locked catalogues and rejects stale product ids", async () => {
    const discovery = createSeedDiscovery({
      catalogues: [
        {
          id: "env_pets",
          slug: "pawmart",
          name: "PawMart",
          description: null,
          tagline: null,
        },
        {
          id: "env_locked",
          slug: "secret",
          name: "Secret Catalogue",
          description: null,
          tagline: null,
        },
      ],
      categories: {
        pawmart: [{ slug: "food", name: "Pet Food", productCount: 1 }],
        secret: [{ slug: "hidden", name: "Hidden", productCount: 1 }],
      },
      products: [
        approvedProduct(1),
        approvedProduct(2, {
          id: "locked_prod",
          environmentId: "env_locked",
          environmentSlug: "secret",
          shopCategorySlug: "hidden",
          productId: "440001000",
          slug: "secret-item",
          name: "Secret Item",
        }),
      ],
      lockedCatalogueIds: new Set(["env_locked"]),
    });

    const listed = await discovery.listCatalogues();
    expect(listed.map((item) => item.id)).toEqual(["env_pets"]);
    expect(await discovery.getCatalogueById("env_locked")).toBeNull();
    expect(await discovery.getProduct({ environmentId: "env_locked", productId: "locked_prod" })).toBeNull();

    const stale = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navProduct("env_pets", "missing") },
      discovery,
      sessions: new MemoryWhatsAppSessionStore(),
    });
    expect(stale.messages[0]?.type).toBe("text");
  });

  it("limits search results and excludes unreviewed matches", async () => {
    const discovery = createSeedDiscovery({
      catalogues: [
        { id: "env_pets", slug: "pawmart", name: "PawMart", description: null, tagline: null },
      ],
      categories: { pawmart: [{ slug: "food", name: "Pet Food", productCount: 1 }] },
      products: [
        approvedProduct(1, { name: "Alpha Treat", productId: "ALPHA1" }),
        approvedProduct(2, {
          id: "unrev",
          name: "Alpha Mystery",
          productId: "ALPHA2",
          whatsappCommerceStatus: "UNREVIEWED",
        }),
      ],
    });
    const result = await discovery.searchProducts({ query: "Alpha", page: 1, pageSize: 5 });
    expect(result.total).toBe(1);
    expect(result.items[0]?.productId).toBe("ALPHA1");
  });

  it("documents stable in-memory pagination helper boundaries", () => {
    const values = Array.from({ length: 5 }, (_, index) => index + 1);
    expect(paginateEligible(values, 1, 2)).toMatchObject({
      items: [1, 2],
      hasPrev: false,
      hasNext: true,
    });
    expect(paginateEligible(values, 2, 2)).toMatchObject({
      items: [3, 4],
      hasPrev: true,
      hasNext: true,
    });
    expect(paginateEligible(values, 3, 2)).toMatchObject({
      items: [5],
      hasPrev: true,
      hasNext: false,
    });
  });
});

describe("WhatsApp database failure behavior", () => {
  it("retries when the database session backend is required but unavailable", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa-hard-"));
    const fetchImpl = vi.fn();
    const payload = {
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
                    id: "wamid.db-fail",
                    type: "text",
                    text: { body: "Hi" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const result = await processWhatsAppAutomation(payload, {
      config: config(),
      store: new FileMessageReceiptStore(dir),
      sessions: new DatabaseRequiredWhatsAppSessionStore(),
      discovery: createSeedDiscovery({ catalogues: [], categories: {}, products: [] }),
      fetchImpl,
    });
    expect(result.retry).toBe(true);
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true, force: true });
  });

  it("keeps empty categories useful when no approved products exist", async () => {
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: "c:env_pets" },
      discovery: createSeedDiscovery({
        catalogues: [
          { id: "env_pets", slug: "pawmart", name: "PawMart", description: null, tagline: null },
        ],
        categories: { pawmart: [{ slug: "food", name: "Pet Food", productCount: 0 }] },
        products: [
          approvedProduct(1, {
            whatsappCommerceStatus: "UNREVIEWED",
            name: "Not Ready",
          }),
        ],
      }),
      sessions: new MemoryWhatsAppSessionStore(),
    });
    expect(result.messages[0]?.type).toBe("text");
    if (result.messages[0]?.type === "text") {
      expect(result.messages[0].text.toLowerCase()).toMatch(/categor|منتج|eligible|فئات/);
    }
  });

  it("supports direct search from more options without extra shopping steps", async () => {
    const sessions = new MemoryWhatsAppSessionStore();
    const discovery = createSeedDiscovery({
      catalogues: [
        { id: "env_pets", slug: "pawmart", name: "PawMart", description: null, tagline: null },
      ],
      categories: { pawmart: [{ slug: "food", name: "Pet Food", productCount: 1 }] },
      products: [approvedProduct(1, { name: "Premium Dog Food", productId: "110005860" })],
    });
    await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "button", id: "m:search" },
      discovery,
      sessions,
    });
    const results = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "text", body: "110005860" },
      discovery,
      sessions,
    });
    expect(results.messages[0]?.type).toBe("interactive_list");
  });

  it("revalidates category selection against current eligible inventory", async () => {
    const discovery = createSeedDiscovery({
      catalogues: [
        { id: "env_pets", slug: "pawmart", name: "PawMart", description: null, tagline: null },
      ],
      categories: { pawmart: [{ slug: "food", name: "Pet Food", productCount: 0 }] },
      products: [],
    });
    const result = await handleWhatsAppConversation({
      customerKey: RECIPIENT,
      inbound: { type: "list", id: navCategory("env_pets", "food") },
      discovery,
      sessions: new MemoryWhatsAppSessionStore(),
    });
    expect(result.messages[0]?.type).toBe("text");
  });
});
