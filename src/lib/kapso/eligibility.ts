import { isCatalogueLockedFromSettings } from "@/lib/catalogue-lock";
import {
  computeWhatsAppContentHash,
  isWhatsAppCategoryLabelEligible,
  isWhatsAppProductEligible,
} from "@/lib/whatsapp-cloud/eligibility";
import type { KapsoProductRecord } from "@/lib/kapso/types";

export function kapsoEligibilityFields(product: KapsoProductRecord) {
  return {
    name: product.name,
    shortDescription: product.shortDescription,
    description: product.description,
    productId: product.productId,
    sku: product.sku,
    slug: product.slug,
    googleCategory: product.googleCategory,
    fbCategory: product.fbCategory,
    shopCategorySlug: product.shopCategorySlug,
    categoryName: product.category?.name ?? null,
    subcategoryName: product.subcategory?.name ?? null,
    brandName: product.brand?.name ?? null,
    status: product.status,
    deletedAt: product.deletedAt,
    whatsappCommerceStatus: product.whatsappEligibility?.status ?? "UNREVIEWED",
    storedContentHash: product.whatsappEligibility?.contentHash ?? null,
    enforceContentHash: true as const,
  };
}

export function isKapsoCatalogueVisible(environment: {
  id: string;
  name: string;
  slug: string;
  status: string;
  settings: string | null;
}): boolean {
  if (environment.status !== "ACTIVE") return false;
  if (environment.id.startsWith("static-")) return false;
  if (isCatalogueLockedFromSettings(environment.settings)) return false;
  return isWhatsAppCategoryLabelEligible(environment.name, environment.slug);
}

export function isKapsoProductEligible(product: KapsoProductRecord): boolean {
  const environment = product.environment;
  if (!environment || !isKapsoCatalogueVisible(environment)) return false;
  if (product.category && product.category.isActive === false) return false;
  if (product.subcategory && product.subcategory.isActive === false) return false;
  if (product.shopCategorySlug && product.shopCategoryActive === false) return false;
  if (
    product.shopCategoryName &&
    !isWhatsAppCategoryLabelEligible(product.shopCategoryName, product.shopCategorySlug)
  ) {
    return false;
  }
  if (
    product.category?.name &&
    !isWhatsAppCategoryLabelEligible(product.category.name, product.category.slug)
  ) {
    return false;
  }

  const fields = kapsoEligibilityFields(product);
  if (!isWhatsAppProductEligible(fields)) return false;
  const currentHash = computeWhatsAppContentHash(fields);
  return product.whatsappEligibility?.contentHash === currentHash;
}
