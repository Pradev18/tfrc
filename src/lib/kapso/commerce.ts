import { isKapsoCatalogueVisible, isKapsoProductEligible } from "@/lib/kapso/eligibility";
import { mapKapsoProduct, toVariantOption } from "@/lib/kapso/map-product";
import { paginateKapsoItems } from "@/lib/kapso/paginate";
import {
  expandKapsoSearchTokens,
  kapsoHaystackMatchesQuery,
  normalizeKapsoSearchQuery,
  sortKapsoSearchHits,
  textContainsGroundedTerm,
} from "@/lib/kapso/search";
import type {
  KapsoCatalogue,
  KapsoCategory,
  KapsoCommerceStore,
  KapsoPagination,
  KapsoProduct,
  KapsoProductQuery,
  KapsoProductRecord,
} from "@/lib/kapso/types";
import {
  KAPSO_DEFAULT_PAGE_SIZE,
  KAPSO_SEARCH_CANDIDATE_CAP,
} from "@/lib/kapso/types";
import { isWhatsAppCategoryLabelEligible } from "@/lib/whatsapp-cloud/eligibility";

function productHaystack(product: KapsoProductRecord): string {
  return [
    product.name,
    product.shortDescription ?? "",
    product.description ?? "",
    product.productId,
    product.sku ?? "",
    product.brand?.name ?? "",
    product.category?.name ?? "",
    product.subcategory?.name ?? "",
    product.shopCategoryName ?? "",
    product.shopCategorySlug ?? "",
    product.variantLabel ?? "",
    product.environment?.name ?? "",
    product.environment?.slug ?? "",
    product.tags.join(" "),
  ].join(" ");
}

function matchesSearchText(product: KapsoProductRecord, query: string): boolean {
  return kapsoHaystackMatchesQuery(productHaystack(product), query);
}

const SCAN_BATCH = 80;
const SCAN_CAP = 10000;

async function scanApprovedProducts(
  store: KapsoCommerceStore,
  query: Omit<KapsoProductQuery, "skip" | "take">
): Promise<KapsoProductRecord[]> {
  const collected: KapsoProductRecord[] = [];
  let skip = 0;
  while (skip < SCAN_CAP) {
    const batch = await store.findApprovedProducts({
      ...query,
      skip,
      take: SCAN_BATCH,
    });
    collected.push(...batch);
    if (batch.length < SCAN_BATCH) break;
    skip += SCAN_BATCH;
  }
  return collected;
}

async function eligibleSiblings(
  store: KapsoCommerceStore,
  product: KapsoProductRecord
): Promise<KapsoProductRecord[]> {
  if (!product.environment || !product.variantGroupKey) {
    return isKapsoProductEligible(product) ? [product] : [];
  }
  const family = await store.findVariantFamily({
    environmentId: product.environment.id,
    variantGroupKey: product.variantGroupKey,
  });
  return family.filter(isKapsoProductEligible);
}

async function toPublicProduct(
  store: KapsoCommerceStore,
  product: KapsoProductRecord
): Promise<KapsoProduct | null> {
  if (!isKapsoProductEligible(product)) return null;
  const siblings = await eligibleSiblings(store, product);
  return mapKapsoProduct(
    product,
    siblings.map(toVariantOption)
  );
}

function groupEligibleFamilies(products: KapsoProductRecord[]): KapsoProductRecord[] {
  const groups = new Map<string, KapsoProductRecord[]>();
  const ungrouped: KapsoProductRecord[] = [];
  for (const product of products) {
    if (!product.variantGroupKey || !product.environment) {
      ungrouped.push(product);
      continue;
    }
    const key = `${product.environment.id}:${product.variantGroupKey}`;
    const list = groups.get(key) ?? [];
    list.push(product);
    groups.set(key, list);
  }

  const representatives: KapsoProductRecord[] = [...ungrouped];
  for (const family of groups.values()) {
    const primary = family.find((item) => item.isVariantPrimary);
    representatives.push(primary ?? family[0]!);
  }
  return representatives.sort((a, b) => a.productId.localeCompare(b.productId));
}

export function createKapsoCommerce(store: KapsoCommerceStore) {
  async function listVisibleCatalogues(): Promise<KapsoCatalogue[]> {
    const environments = (await store.listActiveEnvironments()).filter(isKapsoCatalogueVisible);
    const approved = await scanApprovedProducts(store, {});
    const eligibleCountByEnvironment = new Map<string, number>();
    for (const product of approved) {
      if (!isKapsoProductEligible(product) || !product.environment) continue;
      eligibleCountByEnvironment.set(
        product.environment.id,
        (eligibleCountByEnvironment.get(product.environment.id) ?? 0) + 1
      );
    }

    const catalogues: KapsoCatalogue[] = [];
    for (const environment of environments) {
      const eligibleCount = eligibleCountByEnvironment.get(environment.id) ?? 0;
      if (eligibleCount <= 0) continue;
      catalogues.push({
        id: environment.id,
        slug: environment.slug,
        name: environment.name,
        description: environment.description,
        tagline: environment.tagline,
        eligibleProductCount: eligibleCount,
      });
    }
    return catalogues;
  }

  return {
    ping: () => store.ping(),

    async listCatalogues(page: number, pageSize: number) {
      const catalogues = await listVisibleCatalogues();
      return paginateKapsoItems(catalogues, page, pageSize);
    },

    async listCategories(catalogueSlug: string): Promise<KapsoCategory[]> {
      const environment = await store.getEnvironmentBySlug(catalogueSlug);
      if (!environment || !isKapsoCatalogueVisible(environment)) return [];

      const [defs, approved] = await Promise.all([
        store.listActiveShopCategories(environment.id, environment.slug),
        scanApprovedProducts(store, { environmentId: environment.id }),
      ]);
      const eligible = approved.filter(isKapsoProductEligible);
      const nameBySlug = new Map(defs.map((def) => [def.slug, def.name]));
      const counts = new Map<string, number>();
      for (const product of eligible) {
        const slug = product.shopCategorySlug;
        if (!slug) continue;
        counts.set(slug, (counts.get(slug) ?? 0) + 1);
      }

      const categories: KapsoCategory[] = [];
      for (const [slug, productCount] of counts) {
        if (productCount <= 0) continue;
        const name = nameBySlug.get(slug) ?? slug;
        if (!isWhatsAppCategoryLabelEligible(name, slug)) continue;
        categories.push({ slug, name, productCount });
      }
      const order = new Map(defs.map((def, index) => [def.slug, index]));
      return categories.sort((a, b) => {
        const ai = order.get(a.slug);
        const bi = order.get(b.slug);
        if (ai != null && bi != null) return ai - bi;
        if (ai != null) return -1;
        if (bi != null) return 1;
        return a.name.localeCompare(b.name);
      });
    },

    async listProducts(input: {
      catalogue: string;
      category?: string;
      page: number;
      pageSize: number;
      inStock?: boolean;
      grouped: boolean;
    }): Promise<{ items: KapsoProduct[]; pagination: KapsoPagination }> {
      const environment = await store.getEnvironmentBySlug(input.catalogue);
      if (!environment || !isKapsoCatalogueVisible(environment)) {
        return paginateKapsoItems([], input.page, input.pageSize);
      }
      if (
        input.category &&
        !isWhatsAppCategoryLabelEligible(input.category, input.category)
      ) {
        return paginateKapsoItems([], input.page, input.pageSize);
      }

      const approved = await scanApprovedProducts(store, {
        environmentId: environment.id,
        shopCategorySlug: input.category,
        inStock: input.inStock,
      });
      const eligible = approved.filter(isKapsoProductEligible);
      const selected = input.grouped ? groupEligibleFamilies(eligible) : eligible;
      const page = paginateKapsoItems(selected, input.page, input.pageSize);
      const items: KapsoProduct[] = [];
      for (const row of page.items) {
        const mapped = await toPublicProduct(store, row);
        if (mapped) items.push(mapped);
      }
      return { items, pagination: page.pagination };
    },

    async getProduct(input: {
      id: string;
      catalogue?: string;
    }): Promise<KapsoProduct | null> {
      const row = await store.findProductByIdOrCode({
        id: input.id,
        catalogueSlug: input.catalogue,
      });
      if (!row) return null;
      return toPublicProduct(store, row);
    },

    async search(input: {
      q?: string;
      catalogue?: string;
      category?: string;
      subcategory?: string;
      brand?: string;
      size?: string;
      colour?: string;
      minPrice?: number;
      maxPrice?: number;
      inStock?: boolean;
      page: number;
      pageSize?: number;
    }): Promise<{ items: KapsoProduct[]; pagination: KapsoPagination }> {
      const pageSize = input.pageSize ?? KAPSO_DEFAULT_PAGE_SIZE;
      let environmentId: string | undefined;
      if (input.catalogue) {
        const environment = await store.getEnvironmentBySlug(input.catalogue);
        if (!environment || !isKapsoCatalogueVisible(environment)) {
          return paginateKapsoItems([], input.page, pageSize);
        }
        environmentId = environment.id;
      }

      const query = input.q ? normalizeKapsoSearchQuery(input.q) : "";
      const approved = await store.findApprovedProducts({
        environmentId,
        shopCategorySlug: input.category,
        searchTokens: query ? expandKapsoSearchTokens(query) : undefined,
        inStock: input.inStock,
        size: input.size,
        colour: input.colour,
        brand: input.brand,
        minPrice: input.minPrice,
        maxPrice: input.maxPrice,
        take: KAPSO_SEARCH_CANDIDATE_CAP,
      });

      let eligible = approved.filter(isKapsoProductEligible);
      if (query) {
        eligible = eligible.filter((product) => matchesSearchText(product, query));
      }
      if (input.subcategory) {
        eligible = eligible.filter((product) =>
          textContainsGroundedTerm(
            `${product.subcategory?.name ?? ""} ${product.subcategory?.slug ?? ""}`,
            input.subcategory!
          )
        );
      }
      if (input.brand) {
        eligible = eligible.filter((product) =>
          textContainsGroundedTerm(product.brand?.name ?? "", input.brand!)
        );
      }
      if (input.size) {
        eligible = eligible.filter((product) =>
          textContainsGroundedTerm(
            `${product.variantLabel ?? ""} ${product.name}`,
            input.size!
          )
        );
      }
      if (input.colour) {
        eligible = eligible.filter((product) =>
          textContainsGroundedTerm(productHaystack(product), input.colour!)
        );
      }
      if (input.minPrice != null || input.maxPrice != null) {
        eligible = eligible.filter((product) => {
          const mapped = mapKapsoProduct(product);
          if (!mapped) return false;
          if (input.minPrice != null && mapped.price.display < input.minPrice) return false;
          if (input.maxPrice != null && mapped.price.display > input.maxPrice) return false;
          return true;
        });
      }

      const ranked = query
        ? sortKapsoSearchHits(
            query,
            eligible.map((product) => ({
              ...product,
              brandName: product.brand?.name ?? null,
              categoryName: product.shopCategoryName ?? product.category?.name ?? null,
              size: product.variantLabel,
            }))
          )
        : eligible.sort((a, b) => a.productId.localeCompare(b.productId));

      const page = paginateKapsoItems(ranked, input.page, pageSize);
      const items: KapsoProduct[] = [];
      for (const row of page.items) {
        const mapped = await toPublicProduct(store, row);
        if (mapped) items.push(mapped);
      }
      return { items, pagination: page.pagination };
    },
  };
}

export type KapsoCommerce = ReturnType<typeof createKapsoCommerce>;
