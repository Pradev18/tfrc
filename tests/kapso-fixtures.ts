import { computeWhatsAppContentHash } from "@/lib/whatsapp-cloud/eligibility";
import type {
  KapsoEnvironmentRecord,
  KapsoProductRecord,
} from "@/lib/kapso/types";

export const TEST_SECRET = "kapso-tool-secret-test";

export function lockedSettings(): string {
  return JSON.stringify({ lock: { enabled: true, passwordHash: "hashed" } });
}

export function makeEnvironment(
  overrides: Partial<KapsoEnvironmentRecord> = {}
): KapsoEnvironmentRecord {
  return {
    id: "env_pets",
    slug: "pets",
    name: "Pet Supplies",
    description: "Pet catalogue",
    tagline: "Pets",
    status: "ACTIVE",
    settings: "{}",
    ...overrides,
  };
}

export function makeProduct(
  overrides: Partial<KapsoProductRecord> & {
    approve?: boolean;
    staleHash?: boolean;
  } = {}
): KapsoProductRecord {
  const { approve, staleHash, ...productOverrides } = overrides;
  const environment = productOverrides.environment ?? makeEnvironment();
  const base: KapsoProductRecord = {
    id: "prod_hat_blue",
    productId: "HAT-100",
    sku: "HAT-100",
    slug: "blue-pet-hat-hat-100",
    name: "Blue Pet Hat",
    shortDescription: "Soft cotton pet hat",
    description: "A blue cotton hat for pets. Size Large.",
    status: "ACTIVE",
    deletedAt: null,
    shopCategorySlug: "hats",
    variantGroupKey: null,
    variantLabel: "L",
    isVariantPrimary: true,
    googleCategory: null,
    fbCategory: null,
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    environment,
    brand: { name: "PawBrand", isActive: true },
    category: { name: "Hats", slug: "hats", isActive: true },
    subcategory: null,
    shopCategoryName: "Hats",
    shopCategoryActive: true,
    prices: [
      { type: "REGULAR", amount: 40, currency: "QAR" },
      {
        type: "SALE",
        amount: 30,
        currency: "QAR",
        saleStart: new Date("2026-01-01T00:00:00.000Z"),
        saleEnd: new Date("2026-12-31T00:00:00.000Z"),
      },
    ],
    inventory: { isInStock: true },
    images: [
      {
        url: "https://cdn.example.com/hat-blue.jpg",
        sortOrder: 0,
        isPrimary: true,
      },
      {
        url: "/api/media/hat-blue-2.jpg",
        sortOrder: 1,
        isPrimary: false,
      },
    ],
    tags: ["hat", "pet"],
    whatsappEligibility: { status: "APPROVED", contentHash: null },
    ...productOverrides,
  };

  const fields = {
    name: base.name,
    shortDescription: base.shortDescription,
    description: base.description,
    productId: base.productId,
    sku: base.sku,
    slug: base.slug,
    googleCategory: base.googleCategory,
    fbCategory: base.fbCategory,
    shopCategorySlug: base.shopCategorySlug,
    categoryName: base.category?.name ?? null,
    subcategoryName: base.subcategory?.name ?? null,
    brandName: base.brand?.name ?? null,
  };

  if (approve === false) {
    base.whatsappEligibility = productOverrides.whatsappEligibility ?? null;
    return base;
  }

  const hash = computeWhatsAppContentHash(fields);
  base.whatsappEligibility = {
    status: productOverrides.whatsappEligibility?.status ?? "APPROVED",
    contentHash: staleHash ? "stale-hash" : hash,
  };
  return base;
}
