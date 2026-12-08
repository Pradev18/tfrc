import { isCatalogueLockedFromSettings } from "@/lib/catalogue-lock";
import {
  computeWhatsAppContentHash,
  isWhatsAppCategoryLabelEligible,
  isWhatsAppProductEligible,
  type WhatsAppCommerceStatus,
} from "@/lib/whatsapp-cloud/eligibility";
import { contentRowBudget, type ListNavPlan } from "@/lib/whatsapp-cloud/limits";
import {
  normalizeWhatsAppSearchQuery,
  sortWhatsAppSearchHits,
} from "@/lib/whatsapp-cloud/search";
import { mapProductPrices } from "@/lib/pricing";
import { absoluteProductUrl } from "@/lib/product-url";
import { getSiteUrl } from "@/lib/site-config";
import { getActiveEnvironments, getEnvironmentBySlug } from "@/services/environment.service";
import { getShopCategoryDefsForEnvironment } from "@/services/shop-category.service";
import prisma from "@/lib/db";
import type { Prisma } from "@prisma/client";

/**
 * Default content page size before nav reservation.
 * Handlers recompute the live budget from Next/Previous/Back/Menu.
 */
export const WHATSAPP_PAGE_SIZE = 8;

/** Max candidate rows fetched for a search page before ranking (bounded). */
const SEARCH_CANDIDATE_CAP = 120;

export interface DiscoveryCatalogue {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
}

export interface DiscoveryCategory {
  slug: string;
  name: string;
  productCount: number;
}

export interface DiscoveryProduct {
  id: string;
  environmentId: string;
  environmentSlug: string;
  productId: string;
  sku: string | null;
  slug: string;
  name: string;
  displayPrice: number;
  currency: string;
  isInStock: boolean | null;
  url: string;
  whatsappCommerceStatus: WhatsAppCommerceStatus;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface WhatsAppDiscoveryPort {
  listCatalogues(): Promise<DiscoveryCatalogue[]>;
  getCatalogueById(id: string): Promise<DiscoveryCatalogue | null>;
  listCategories(environmentSlug: string): Promise<DiscoveryCategory[]>;
  listProducts(input: {
    environmentSlug: string;
    shopCategorySlug: string;
    page: number;
    pageSize?: number;
  }): Promise<Paginated<DiscoveryProduct>>;
  getProduct(input: {
    environmentId: string;
    productId: string;
  }): Promise<DiscoveryProduct | null>;
  searchProducts(input: {
    query: string;
    page: number;
    pageSize?: number;
    environmentSlug?: string | null;
  }): Promise<Paginated<DiscoveryProduct>>;
}

export function paginateEligible<T>(items: T[], page: number, pageSize: number): Paginated<T> {
  const size = Math.max(1, pageSize);
  const safePage = Math.max(1, page);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / size) || 1);
  const current = Math.min(safePage, totalPages);
  const start = (current - 1) * size;
  const slice = items.slice(start, start + size);
  return {
    items: slice,
    page: current,
    pageSize: size,
    total,
    totalPages: total === 0 ? 1 : totalPages,
    hasNext: current * size < total,
    hasPrev: current > 1,
  };
}

export function pageSizeForNav(plan: ListNavPlan): number {
  return Math.max(1, contentRowBudget(plan));
}

const discoveryInclude = {
  brand: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  prices: true,
  inventory: { select: { isInStock: true } },
  environment: { select: { id: true, slug: true, name: true, status: true, settings: true } },
  whatsappEligibility: true,
} satisfies Prisma.ProductInclude;

type DiscoveryProductRow = Prisma.ProductGetPayload<{ include: typeof discoveryInclude }>;

function approvedEligibilityWhere(
  extra?: Prisma.ProductWhereInput
): Prisma.ProductWhereInput {
  return {
    deletedAt: null,
    status: "ACTIVE",
    isVariantPrimary: true,
    whatsappEligibility: { status: "APPROVED" },
    environment: { status: "ACTIVE" },
    ...extra,
  };
}

function toDiscoveryProduct(product: DiscoveryProductRow): DiscoveryProduct | null {
  if (!product.environment || product.environment.status !== "ACTIVE") return null;
  if (isCatalogueLockedFromSettings(product.environment.settings)) return null;
  if (!isWhatsAppCategoryLabelEligible(product.environment.name, product.environment.slug)) {
    return null;
  }

  const fields = {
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

  if (!isWhatsAppProductEligible(fields)) return null;

  // Defense in depth: recompute hash even if evaluate already checked.
  const currentHash = computeWhatsAppContentHash(fields);
  if (product.whatsappEligibility?.contentHash !== currentHash) return null;

  const { pricing } = mapProductPrices({ prices: product.prices ?? [] });
  return {
    id: product.id,
    environmentId: product.environment.id,
    environmentSlug: product.environment.slug,
    productId: product.productId,
    sku: product.sku,
    slug: product.slug,
    name: product.name,
    displayPrice: pricing.displayPrice,
    currency: pricing.currency,
    isInStock: product.inventory?.isInStock ?? null,
    url: absoluteProductUrl(getSiteUrl(), product.environment.slug, product.slug),
    whatsappCommerceStatus: "APPROVED",
  };
}

function emptyPage(pageSize: number): Paginated<DiscoveryProduct> {
  return paginateEligible([], 1, pageSize);
}

/**
 * Production adapter: only APPROVED rows with matching content hashes are exposed.
 * Missing eligibility rows remain unavailable (fail closed).
 */
export const prismaWhatsAppDiscovery: WhatsAppDiscoveryPort = {
  async listCatalogues() {
    const environments = await getActiveEnvironments();
    return environments
      .filter((env) => !isCatalogueLockedFromSettings(env.settings))
      .filter((env) => !env.id.startsWith("static-"))
      .filter((env) => isWhatsAppCategoryLabelEligible(env.name, env.slug))
      .map((env) => ({
        id: env.id,
        slug: env.slug,
        name: env.name,
        description: env.description,
        tagline: env.tagline,
      }));
  },

  async getCatalogueById(id: string) {
    const catalogues = await this.listCatalogues();
    return catalogues.find((item) => item.id === id) ?? null;
  },

  async listCategories(environmentSlug: string) {
    const env = await getEnvironmentBySlug(environmentSlug);
    if (!env || env.status !== "ACTIVE" || isCatalogueLockedFromSettings(env.settings)) {
      return [];
    }
    if (!isWhatsAppCategoryLabelEligible(env.name, env.slug)) return [];

    const [defs, grouped] = await Promise.all([
      getShopCategoryDefsForEnvironment(env.id, env.slug),
      prisma.product.groupBy({
        by: ["shopCategorySlug"],
        where: approvedEligibilityWhere({
          environmentId: env.id,
          shopCategorySlug: { not: null },
        }),
        _count: { _all: true },
      }),
    ]);

    const countBySlug = new Map<string, number>();
    for (const row of grouped) {
      if (!row.shopCategorySlug) continue;
      countBySlug.set(row.shopCategorySlug, row._count._all);
    }

    const nameBySlug = new Map(defs.map((def) => [def.slug, def.name]));
    const categories: DiscoveryCategory[] = [];
    for (const [slug, productCount] of countBySlug) {
      if (productCount <= 0) continue;
      const name = nameBySlug.get(slug) ?? slug;
      if (!isWhatsAppCategoryLabelEligible(name, slug)) continue;
      categories.push({ slug, name, productCount });
    }

    // Preserve configured shop-category order when available.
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

  async listProducts(input) {
    const pageSize = Math.max(1, input.pageSize ?? WHATSAPP_PAGE_SIZE);
    const page = Math.max(1, input.page);
    const env = await getEnvironmentBySlug(input.environmentSlug);
    if (!env || env.status !== "ACTIVE" || isCatalogueLockedFromSettings(env.settings)) {
      return emptyPage(pageSize);
    }
    if (!isWhatsAppCategoryLabelEligible(env.name, env.slug)) return emptyPage(pageSize);
    if (!isWhatsAppCategoryLabelEligible(input.shopCategorySlug, input.shopCategorySlug)) {
      return emptyPage(pageSize);
    }

    const where = approvedEligibilityWhere({
      environmentId: env.id,
      shopCategorySlug: input.shopCategorySlug,
    });

    // Over-fetch a bounded window so stale-hash rows do not create empty holes mid-page.
    const overFetch = Math.min(80, pageSize * 4);
    const skip = (page - 1) * pageSize;
    const [rows, totalApprox] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: [{ productId: "asc" }],
        skip,
        take: overFetch,
        include: discoveryInclude,
      }),
      prisma.product.count({ where }),
    ]);

    const mapped = rows
      .map((row) => toDiscoveryProduct(row))
      .filter((row): row is DiscoveryProduct => row !== null)
      .slice(0, pageSize);

    const totalPages = Math.max(1, Math.ceil(totalApprox / pageSize) || 1);
    const current = Math.min(page, totalPages);
    return {
      items: mapped,
      page: current,
      pageSize,
      total: totalApprox,
      totalPages: totalApprox === 0 ? 1 : totalPages,
      hasNext: current * pageSize < totalApprox,
      hasPrev: current > 1,
    };
  },

  async getProduct(input) {
    const product = await prisma.product.findFirst({
      where: {
        deletedAt: null,
        environmentId: input.environmentId,
        OR: [{ id: input.productId }, { productId: input.productId }],
      },
      include: discoveryInclude,
    });
    if (!product) return null;
    return toDiscoveryProduct(product);
  },

  async searchProducts(input) {
    const pageSize = Math.max(1, input.pageSize ?? WHATSAPP_PAGE_SIZE);
    const page = Math.max(1, input.page);
    const query = normalizeWhatsAppSearchQuery(input.query);
    if (!query) return emptyPage(pageSize);

    let environmentId: string | undefined;
    if (input.environmentSlug) {
      const env = await getEnvironmentBySlug(input.environmentSlug);
      if (!env || env.status !== "ACTIVE" || isCatalogueLockedFromSettings(env.settings)) {
        return emptyPage(pageSize);
      }
      environmentId = env.id;
    }

    const base = approvedEligibilityWhere(
      environmentId ? { environmentId } : undefined
    );

    // Exact identity matches first (item code / SKU) — single bounded query.
    const exactRows = await prisma.product.findMany({
      where: {
        AND: [
          base,
          {
            OR: [
              { productId: { equals: query } },
              { sku: { equals: query } },
            ],
          },
        ],
      },
      orderBy: [{ productId: "asc" }],
      take: SEARCH_CANDIDATE_CAP,
      include: discoveryInclude,
    });

    let candidates = exactRows;
    if (candidates.length < SEARCH_CANDIDATE_CAP) {
      const remaining = SEARCH_CANDIDATE_CAP - candidates.length;
      const seen = new Set(candidates.map((row) => row.id));
      const fuzzy = await prisma.product.findMany({
        where: {
          AND: [
            base,
            {
              OR: [
                { productId: { contains: query } },
                { sku: { contains: query } },
                { name: { contains: query } },
                { brand: { name: { contains: query } } },
              ],
            },
          ],
        },
        orderBy: [{ productId: "asc" }],
        take: remaining + 20,
        include: discoveryInclude,
      });
      for (const row of fuzzy) {
        if (seen.has(row.id)) continue;
        candidates.push(row);
        seen.add(row.id);
        if (candidates.length >= SEARCH_CANDIDATE_CAP) break;
      }
    }

    const mapped = candidates
      .map((row) => {
        const product = toDiscoveryProduct(row);
        if (!product) return null;
        return {
          ...product,
          brandName: row.brand?.name ?? null,
        };
      })
      .filter((row): row is DiscoveryProduct & { brandName: string | null } => row !== null);

    const ranked = sortWhatsAppSearchHits(query, mapped);
    return paginateEligible(ranked, page, pageSize);
  },
};

/** Test helper with explicit shopCategorySlug + review status on products. */
export type SeedDiscoveryProduct = DiscoveryProduct & {
  shopCategorySlug: string;
  deletedAt?: Date | string | null;
  status?: string;
};

export function createSeedDiscovery(input: {
  catalogues: DiscoveryCatalogue[];
  categories: Record<string, DiscoveryCategory[]>;
  products: SeedDiscoveryProduct[];
  lockedCatalogueIds?: Set<string>;
}): WhatsAppDiscoveryPort {
  const locked = input.lockedCatalogueIds ?? new Set<string>();
  const eligibleProducts = () =>
    input.products
      .filter((product) => !locked.has(product.environmentId))
      .filter((product) =>
        isWhatsAppProductEligible({
          name: product.name,
          slug: product.slug,
          productId: product.productId,
          sku: product.sku,
          shopCategorySlug: product.shopCategorySlug,
          status: product.status ?? "ACTIVE",
          deletedAt: product.deletedAt ?? null,
          whatsappCommerceStatus: product.whatsappCommerceStatus,
        })
      )
      .sort((a, b) => a.productId.localeCompare(b.productId));

  return {
    async listCatalogues() {
      return input.catalogues
        .filter((item) => !locked.has(item.id))
        .filter((item) => isWhatsAppCategoryLabelEligible(item.name, item.slug));
    },
    async getCatalogueById(id) {
      if (locked.has(id)) return null;
      return (await this.listCatalogues()).find((item) => item.id === id) ?? null;
    },
    async listCategories(environmentSlug) {
      const catalogue = input.catalogues.find((item) => item.slug === environmentSlug);
      if (!catalogue || locked.has(catalogue.id)) return [];
      const eligible = eligibleProducts().filter((product) => product.environmentSlug === environmentSlug);
      return (input.categories[environmentSlug] ?? [])
        .map((category) => ({
          ...category,
          productCount: eligible.filter((product) => product.shopCategorySlug === category.slug).length,
        }))
        .filter((category) => category.productCount > 0)
        .filter((category) => isWhatsAppCategoryLabelEligible(category.name, category.slug));
    },
    async listProducts(opts) {
      const filtered = eligibleProducts().filter(
        (product) =>
          product.environmentSlug === opts.environmentSlug &&
          product.shopCategorySlug === opts.shopCategorySlug
      );
      return paginateEligible(filtered, opts.page, opts.pageSize ?? WHATSAPP_PAGE_SIZE);
    },
    async getProduct(opts) {
      const product =
        input.products.find(
          (item) =>
            item.environmentId === opts.environmentId &&
            (item.id === opts.productId || item.productId === opts.productId)
        ) ?? null;
      if (!product || locked.has(product.environmentId)) return null;
      return isWhatsAppProductEligible({
        name: product.name,
        slug: product.slug,
        productId: product.productId,
        sku: product.sku,
        shopCategorySlug: product.shopCategorySlug,
        status: product.status ?? "ACTIVE",
        deletedAt: product.deletedAt ?? null,
        whatsappCommerceStatus: product.whatsappCommerceStatus,
      })
        ? product
        : null;
    },
    async searchProducts(opts) {
      const q = normalizeWhatsAppSearchQuery(opts.query).toLowerCase();
      const matched = eligibleProducts().filter((product) => {
        if (opts.environmentSlug && product.environmentSlug !== opts.environmentSlug) return false;
        const hay = `${product.name} ${product.productId} ${product.sku ?? ""}`.toLowerCase();
        return hay.includes(q);
      });
      return paginateEligible(
        sortWhatsAppSearchHits(opts.query, matched),
        opts.page,
        opts.pageSize ?? WHATSAPP_PAGE_SIZE
      );
    },
  };
}
