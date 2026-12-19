import type {
  KapsoCommerceStore,
  KapsoEnvironmentRecord,
  KapsoProductQuery,
  KapsoProductRecord,
} from "@/lib/kapso/types";

export function createMemoryKapsoStore(input: {
  environments: KapsoEnvironmentRecord[];
  categories?: Record<string, Array<{ slug: string; name: string; isActive?: boolean }>>;
  products: KapsoProductRecord[];
  healthy?: boolean;
}): KapsoCommerceStore {
  const categories = input.categories ?? {};

  function matchesQuery(product: KapsoProductRecord, query: KapsoProductQuery): boolean {
    if (query.environmentId && product.environment?.id !== query.environmentId) return false;
    if (query.shopCategorySlug && product.shopCategorySlug !== query.shopCategorySlug) {
      return false;
    }
    if (query.inStock === true && product.inventory?.isInStock !== true) return false;
    if (query.inStock === false && product.inventory?.isInStock !== false) return false;
    if (query.brand && !(product.brand?.name ?? "").toLowerCase().includes(query.brand.toLowerCase())) {
      return false;
    }
    if (query.itemCodeOrSku) {
      const needle = query.itemCodeOrSku.toLowerCase();
      if (
        product.productId.toLowerCase() !== needle &&
        (product.sku ?? "").toLowerCase() !== needle &&
        product.id.toLowerCase() !== needle
      ) {
        return false;
      }
    }
    if (query.searchTokens && query.searchTokens.length > 0) {
      const hay = [
        product.name,
        product.shortDescription ?? "",
        product.description ?? "",
        product.productId,
        product.sku ?? "",
        product.brand?.name ?? "",
        product.category?.name ?? "",
        product.subcategory?.name ?? "",
        product.shopCategoryName ?? "",
        product.variantLabel ?? "",
        product.tags.join(" "),
      ]
        .join(" ")
        .toLowerCase();
      if (!query.searchTokens.some((token) => hay.includes(token.toLowerCase()))) {
        return false;
      }
    }
    return true;
  }

  return {
    async ping() {
      return input.healthy !== false;
    },
    async listActiveEnvironments() {
      return input.environments.filter((env) => env.status === "ACTIVE");
    },
    async getEnvironmentBySlug(slug) {
      return input.environments.find((env) => env.slug === slug) ?? null;
    },
    async listActiveShopCategories(environmentId, environmentSlug) {
      const env = input.environments.find((item) => item.id === environmentId);
      if (!env || env.slug !== environmentSlug) return [];
      return (categories[environmentSlug] ?? [])
        .filter((category) => category.isActive !== false)
        .map((category) => ({ slug: category.slug, name: category.name }));
    },
    async findApprovedProducts(query) {
      const matched = input.products
        .filter((product) => product.whatsappEligibility?.status === "APPROVED")
        .filter((product) => matchesQuery(product, query));
      const skip = query.skip ?? 0;
      return matched.slice(skip, skip + query.take);
    },
    async findProductByIdOrCode({ id, catalogueSlug }) {
      return (
        input.products.find((product) => {
          if (catalogueSlug && product.environment?.slug !== catalogueSlug) return false;
          return product.id === id || product.productId === id || product.sku === id;
        }) ?? null
      );
    },
    async findVariantFamily({ environmentId, variantGroupKey }) {
      return input.products.filter(
        (product) =>
          product.environment?.id === environmentId &&
          product.variantGroupKey === variantGroupKey
      );
    },
  };
}
