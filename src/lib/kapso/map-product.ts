import { collectKapsoImages } from "@/lib/kapso/images";
import { groundedColourFromText } from "@/lib/kapso/search";
import type {
  KapsoAvailabilityStatus,
  KapsoProduct,
  KapsoProductRecord,
  KapsoVariantOption,
} from "@/lib/kapso/types";
import { mapProductPrices } from "@/lib/pricing";
import { absoluteProductUrl } from "@/lib/product-url";
import { getPublicCatalogueSiteUrl } from "@/lib/site-config";

const CONFIRMATION_NOTE =
  "Availability shown here must be confirmed by TFRC staff. An inquiry does not reserve stock.";

function availabilityStatus(isInStock: boolean | null | undefined): KapsoAvailabilityStatus {
  if (isInStock === true) return "in_stock";
  if (isInStock === false) return "out_of_stock";
  return "unknown";
}

function toIso(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

export function mapKapsoProduct(
  product: KapsoProductRecord,
  variants: KapsoVariantOption[] = []
): KapsoProduct | null {
  const environment = product.environment;
  if (!environment) return null;

  const { pricing } = mapProductPrices({ prices: product.prices ?? [] });
  const searchable = [
    product.name,
    product.shortDescription ?? "",
    product.description ?? "",
    product.variantLabel ?? "",
    product.tags.join(" "),
  ].join(" ");

  return {
    id: product.id,
    itemCode: product.productId,
    sku: product.sku,
    name: product.name,
    shortDescription: product.shortDescription,
    catalogue: { name: environment.name, slug: environment.slug },
    category: {
      slug: product.shopCategorySlug,
      name: product.shopCategoryName ?? product.category?.name ?? null,
    },
    subcategory: product.subcategory?.name ?? null,
    brand: product.brand?.name ?? null,
    price: {
      display: pricing.displayPrice,
      regular: pricing.regular,
      sale: pricing.sale,
      currency: pricing.currency,
      isOnSale: pricing.isOnSale,
      discountPercent: pricing.discountPercent,
    },
    availability: {
      status: availabilityStatus(product.inventory?.isInStock ?? null),
      requiresConfirmation: true,
      confirmationNote: CONFIRMATION_NOTE,
    },
    size: product.variantLabel,
    colour: groundedColourFromText(searchable),
    variants,
    images: collectKapsoImages(product.images ?? []),
    url: absoluteProductUrl(getPublicCatalogueSiteUrl(), environment.slug, product.slug),
    updatedAt: toIso(product.updatedAt),
  };
}

export function toVariantOption(product: KapsoProductRecord): KapsoVariantOption {
  return {
    id: product.id,
    itemCode: product.productId,
    sku: product.sku,
    size: product.variantLabel,
    name: product.name,
  };
}
