import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as getCatalogues } from "@/app/api/kapso/catalogues/route";
import { GET as getHealth } from "@/app/api/kapso/health/route";
import { GET as getProduct } from "@/app/api/kapso/products/[id]/route";
import { GET as searchProducts } from "@/app/api/kapso/search/route";
import { authorizeKapsoRequest } from "@/lib/kapso/auth";
import { createKapsoCommerce } from "@/lib/kapso/commerce";
import { isKapsoProductEligible } from "@/lib/kapso/eligibility";
import { toKapsoImageUrl } from "@/lib/kapso/images";
import { createMemoryKapsoStore } from "@/lib/kapso/memory-store";
import { buildKapsoPolicies } from "@/lib/kapso/policies";
import { resetKapsoRateLimitForTests } from "@/lib/kapso/rate-limit";
import {
  expandKapsoSearchTokens,
  kapsoHaystackMatchesQuery,
} from "@/lib/kapso/search";
import {
  lockedSettings,
  makeEnvironment,
  makeProduct,
  TEST_SECRET,
} from "./kapso-fixtures";

function request(path: string, token?: string | null): Request {
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return new Request(`http://localhost:3000${path}`, { headers });
}

describe("Kapso tool authentication", () => {
  const original = process.env.TFRC_KAPSO_TOOL_SECRET;

  beforeEach(() => {
    resetKapsoRateLimitForTests();
    process.env.TFRC_KAPSO_TOOL_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    process.env.TFRC_KAPSO_TOOL_SECRET = original;
    resetKapsoRateLimitForTests();
  });

  it("rejects requests when the secret is missing", async () => {
    delete process.env.TFRC_KAPSO_TOOL_SECRET;
    expect(authorizeKapsoRequest("Bearer anything").reason).toBe("missing_secret");
    const response = await getHealth(request("/api/kapso/health", TEST_SECRET));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(JSON.stringify(body)).not.toContain(TEST_SECRET);
  });

  it("rejects missing authentication", async () => {
    const response = await getCatalogues(request("/api/kapso/catalogues"));
    expect(response.status).toBe(401);
  });

  it("rejects invalid authentication", async () => {
    const response = await getCatalogues(
      request("/api/kapso/catalogues", "wrong-secret-value")
    );
    expect(response.status).toBe(401);
  });
});

describe("Kapso commerce eligibility and discovery", () => {
  const pets = makeEnvironment();
  const tools = makeEnvironment({
    id: "env_tools",
    slug: "tools",
    name: "Workshop Tools",
  });
  const locked = makeEnvironment({
    id: "env_locked",
    slug: "locked-shop",
    name: "Locked Shop",
    settings: lockedSettings(),
  });
  const inactive = makeEnvironment({
    id: "env_inactive",
    slug: "inactive-shop",
    name: "Inactive Shop",
    status: "INACTIVE",
  });

  function commerce(products = defaultProducts()) {
    return createKapsoCommerce(
      createMemoryKapsoStore({
        environments: [pets, tools, locked, inactive],
        categories: {
          pets: [{ slug: "hats", name: "Hats" }],
          tools: [{ slug: "hand-tools", name: "Hand Tools" }],
        },
        products,
      })
    );
  }

  function defaultProducts() {
    return [
      makeProduct(),
      makeProduct({
        id: "prod_unreviewed",
        productId: "HAT-UNREV",
        sku: "HAT-UNREV",
        slug: "unreviewed-hat",
        name: "Unreviewed Pet Hat",
        approve: false,
        whatsappEligibility: null,
      }),
      makeProduct({
        id: "prod_restricted",
        productId: "GUN-1",
        sku: "GUN-1",
        slug: "restricted-item",
        name: "Tactical rifle accessory",
        description: "Restricted firearm item",
      }),
      makeProduct({
        id: "prod_archived",
        productId: "HAT-ARCH",
        sku: "HAT-ARCH",
        slug: "archived-hat",
        name: "Archived Pet Hat",
        status: "ARCHIVED",
        deletedAt: new Date("2026-12-02T00:00:00.000Z"),
      }),
      makeProduct({
        id: "prod_locked",
        productId: "LOCK-1",
        sku: "LOCK-1",
        slug: "locked-hat",
        name: "Locked Catalogue Hat",
        environment: locked,
      }),
      makeProduct({
        id: "prod_stale",
        productId: "HAT-STALE",
        sku: "HAT-STALE",
        slug: "stale-hat",
        name: "Stale Hash Hat",
        staleHash: true,
      }),
    ];
  }

  it("discovers approved products and hides unreviewed, restricted, archived, locked, and stale rows", async () => {
    const api = commerce();
    const catalogues = await api.listCatalogues(1, 20);
    expect(catalogues.items.map((item) => item.slug)).toEqual(["pets"]);

    const listed = await api.listProducts({
      catalogue: "pets",
      page: 1,
      pageSize: 20,
      grouped: true,
    });
    expect(listed.items.map((item) => item.itemCode)).toEqual(["HAT-100"]);

    expect(await api.getProduct({ id: "HAT-100" })).not.toBeNull();
    expect(await api.getProduct({ id: "HAT-UNREV" })).toBeNull();
    expect(await api.getProduct({ id: "GUN-1" })).toBeNull();
    expect(await api.getProduct({ id: "HAT-ARCH" })).toBeNull();
    expect(await api.getProduct({ id: "LOCK-1" })).toBeNull();
    expect(await api.getProduct({ id: "HAT-STALE" })).toBeNull();
    expect(await api.getProduct({ id: "NO-SUCH-CODE" })).toBeNull();
  });

  it("hides deleted products and shows newly eligible catalogues automatically", async () => {
    const deleted = makeProduct({
      id: "prod_deleted",
      productId: "HAT-DEL",
      sku: "HAT-DEL",
      slug: "deleted-hat",
      name: "Deleted Pet Hat",
      deletedAt: new Date("2026-12-03T00:00:00.000Z"),
    });
    expect(isKapsoProductEligible(deleted)).toBe(false);

    const first = commerce([makeProduct()]);
    expect((await first.listCatalogues(1, 20)).items).toHaveLength(1);

    const added = makeProduct({
      id: "prod_tool",
      productId: "TOOL-1",
      sku: "TOOL-1",
      slug: "claw-hammer",
      name: "Claw Hammer",
      description: "Steel claw hammer",
      shopCategorySlug: "hand-tools",
      shopCategoryName: "Hand Tools",
      category: { name: "Hand Tools", slug: "hand-tools", isActive: true },
      environment: tools,
      variantLabel: null,
      tags: ["hammer"],
    });
    const second = commerce([makeProduct(), added]);
    const slugs = (await second.listCatalogues(1, 20)).items.map((item) => item.slug);
    expect(slugs).toEqual(["pets", "tools"]);
  });

  it("reflects changed prices and ignores expired discounts", async () => {
    const changed = makeProduct({
      prices: [
        { type: "REGULAR", amount: 55, currency: "QAR" },
        {
          type: "SALE",
          amount: 20,
          currency: "QAR",
          saleStart: new Date("2025-01-01T00:00:00.000Z"),
          saleEnd: new Date("2025-01-31T00:00:00.000Z"),
        },
      ],
    });
    const product = await commerce([changed]).getProduct({ id: "HAT-100" });
    expect(product?.price.regular).toBe(55);
    expect(product?.price.display).toBe(55);
    expect(product?.price.sale).toBeNull();
    expect(product?.price.isOnSale).toBe(false);
  });

  it("returns customer-safe image URLs and eligible sibling sizes only", async () => {
    const primary = makeProduct({
      variantGroupKey: "pet-hat",
      variantLabel: "L",
      isVariantPrimary: true,
    });
    const sibling = makeProduct({
      id: "prod_hat_blue_m",
      productId: "HAT-100-M",
      sku: "HAT-100-M",
      slug: "blue-pet-hat-hat-100-m",
      name: "Blue Pet Hat M",
      variantGroupKey: "pet-hat",
      variantLabel: "M",
      isVariantPrimary: false,
    });
    const hiddenSibling = makeProduct({
      id: "prod_hat_blue_s",
      productId: "HAT-100-S",
      sku: "HAT-100-S",
      slug: "blue-pet-hat-hat-100-s",
      name: "Blue Pet Hat S",
      variantGroupKey: "pet-hat",
      variantLabel: "S",
      isVariantPrimary: false,
      approve: false,
      whatsappEligibility: { status: "UNREVIEWED", contentHash: null },
    });

    const product = await commerce([primary, sibling, hiddenSibling]).getProduct({
      id: "HAT-100-M",
    });
    expect(product?.itemCode).toBe("HAT-100-M");
    expect(product?.variants.map((item) => item.itemCode).sort()).toEqual([
      "HAT-100",
      "HAT-100-M",
    ]);
    expect(product?.images.primary).toBe("https://cdn.example.com/hat-blue.jpg");
    expect(product?.images.additional[0]).toMatch(/^https:\/\//);
    expect(product?.availability.requiresConfirmation).toBe(true);
    expect(product).not.toHaveProperty("quantity");
    expect(toKapsoImageUrl("data:image/png;base64,abc")).toBeNull();
  });
});

describe("Kapso search", () => {
  const pets = makeEnvironment();
  const orange = makeProduct({
    id: "prod_hat_orange",
    productId: "HAT-200",
    sku: "HAT-200",
    slug: "orange-pet-hat",
    name: "Orange Pet Hat",
    description: "An orange hat for pets",
    variantLabel: "M",
    prices: [{ type: "REGULAR", amount: 22, currency: "QAR" }],
  });
  const large = makeProduct({
    id: "prod_hat_large",
    productId: "HAT-300",
    sku: "HAT-300",
    slug: "large-pet-hat",
    name: "Large Pet Hat",
    description: "Large size pet hat",
    variantLabel: "L",
    prices: [{ type: "REGULAR", amount: 48, currency: "QAR" }],
  });

  const api = createKapsoCommerce(
    createMemoryKapsoStore({
      environments: [pets],
      categories: { pets: [{ slug: "hats", name: "Hats" }] },
      products: [makeProduct(), orange, large],
    })
  );

  it("filters by size, colour, price, English, and Arabic queries", async () => {
    const blue = await api.search({ q: "blue pet hat", page: 1, pageSize: 5 });
    expect(blue.items.map((item) => item.itemCode)).toContain("HAT-100");
    expect(blue.items.every((item) => item.colour === "blue" || item.name.toLowerCase().includes("blue"))).toBe(true);

    const orangeHits = await api.search({ q: "orange hat", page: 1, pageSize: 5 });
    expect(orangeHits.items.map((item) => item.itemCode)).toEqual(["HAT-200"]);

    const sized = await api.search({ size: "L", page: 1, pageSize: 5 });
    expect(sized.items.every((item) => `${item.size} ${item.name}`.toLowerCase().includes("l"))).toBe(true);

    const under = await api.search({ q: "hat", maxPrice: 50, page: 1, pageSize: 5 });
    expect(under.items.every((item) => item.price.display <= 50)).toBe(true);
    expect(under.items.map((item) => item.itemCode)).toContain("HAT-200");

    const arabic = await api.search({
      q: "قبعة للحيوانات الأليفة",
      page: 1,
      pageSize: 5,
    });
    expect(arabic.items.length).toBeGreaterThan(0);

    expect(kapsoHaystackMatchesQuery("Blue Pet Hat", "blue pet hat")).toBe(true);
    expect(expandKapsoSearchTokens("hats").some((token) => token.includes("hat"))).toBe(true);
  });

  it("does not fabricate results for unknown item codes", async () => {
    const result = await api.search({ q: "ZZZ-NO-SUCH-ITEM", page: 1, pageSize: 5 });
    expect(result.items).toEqual([]);
  });
});

describe("Kapso policies", () => {
  it("returns staff-confirmation flags and never treats an inquiry as a paid order", () => {
    const policies = buildKapsoPolicies({
      locale: "en",
      delivery: null,
      faqs: [],
      whatsappPhone: "97400000000",
    });
    expect(policies.orderInquiry.requiresStaffConfirmation).toBe(true);
    expect(policies.orderInquiry.details.join(" ")).toMatch(/not a confirmed, paid, or reserved order/i);
    expect(policies.payment.requiresStaffConfirmation).toBe(true);
    expect(policies.returns.requiresStaffConfirmation).toBe(true);
    expect(policies.availabilityConfirmation.requiresStaffConfirmation).toBe(true);
    expect(policies.business.available).toBe(true);
  });
});

describe("Kapso product lookup route", () => {
  const original = process.env.TFRC_KAPSO_TOOL_SECRET;

  beforeEach(() => {
    resetKapsoRateLimitForTests();
    process.env.TFRC_KAPSO_TOOL_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    process.env.TFRC_KAPSO_TOOL_SECRET = original;
    resetKapsoRateLimitForTests();
  });

  it("does not allow unauthenticated direct product lookup", async () => {
    const response = await getProduct(request("/api/kapso/products/HAT-100"), {
      params: Promise.resolve({ id: "HAT-100" }),
    });
    expect(response.status).toBe(401);
  });

  it("rejects invalid search queries after authentication", async () => {
    const response = await searchProducts(
      request("/api/kapso/search", TEST_SECRET)
    );
    expect(response.status).toBe(400);
  });
});
