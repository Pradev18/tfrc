import prisma from "@/lib/db";
import { getShopCategoryDefsForEnvironment } from "@/services/shop-category.service";
import type {
  KapsoCommerceStore,
  KapsoEnvironmentRecord,
  KapsoProductQuery,
  KapsoProductRecord,
} from "@/lib/kapso/types";
import type { Prisma } from "@prisma/client";

const productInclude = {
  environment: {
    select: {
      id: true,
      slug: true,
      name: true,
      description: true,
      tagline: true,
      status: true,
      settings: true,
    },
  },
  brand: { select: { name: true, isActive: true } },
  category: { select: { name: true, slug: true, isActive: true } },
  subcategory: { select: { name: true, slug: true, isActive: true } },
  prices: {
    select: {
      type: true,
      amount: true,
      currency: true,
      saleStart: true,
      saleEnd: true,
    },
  },
  inventory: { select: { isInStock: true } },
  images: {
    orderBy: { sortOrder: "asc" as const },
    select: { url: true, sortOrder: true, isPrimary: true },
  },
  tags: { select: { tag: { select: { name: true } } } },
  whatsappEligibility: { select: { status: true, contentHash: true } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

function mapEnvironment(row: {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  tagline: string | null;
  status: string;
  settings: string | null;
}): KapsoEnvironmentRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    tagline: row.tagline,
    status: row.status,
    settings: row.settings,
  };
}

async function loadShopCategoryMap(
  rows: ProductRow[]
): Promise<Map<string, { name: string; active: boolean }>> {
  const environmentIds = [
    ...new Set(rows.map((row) => row.environmentId).filter((id): id is string => Boolean(id))),
  ];
  if (environmentIds.length === 0) return new Map();
  const shopRows = await prisma.shopCategory.findMany({
    where: { environmentId: { in: environmentIds } },
    select: { environmentId: true, slug: true, name: true, isActive: true },
  });
  return new Map(
    shopRows.map((row) => [
      `${row.environmentId}:${row.slug}`,
      { name: row.name, active: row.isActive },
    ])
  );
}

function shopStateFor(
  row: ProductRow,
  shopMap: Map<string, { name: string; active: boolean }>
): { name: string | null; active: boolean | null } {
  if (!row.shopCategorySlug || !row.environmentId) {
    return { name: row.shopCategorySlug, active: null };
  }
  const found = shopMap.get(`${row.environmentId}:${row.shopCategorySlug}`);
  if (!found) return { name: row.shopCategorySlug, active: null };
  return found;
}

function mapProduct(
  row: ProductRow,
  shopMap: Map<string, { name: string; active: boolean }>
): KapsoProductRecord {
  const shop = shopStateFor(row, shopMap);
  return {
    id: row.id,
    productId: row.productId,
    sku: row.sku,
    slug: row.slug,
    name: row.name,
    shortDescription: row.shortDescription,
    description: row.description,
    status: row.status,
    deletedAt: row.deletedAt,
    shopCategorySlug: row.shopCategorySlug,
    variantGroupKey: row.variantGroupKey,
    variantLabel: row.variantLabel,
    isVariantPrimary: row.isVariantPrimary,
    googleCategory: row.googleCategory,
    fbCategory: row.fbCategory,
    updatedAt: row.updatedAt,
    environment: row.environment ? mapEnvironment(row.environment) : null,
    brand: row.brand,
    category: row.category,
    subcategory: row.subcategory,
    shopCategoryName: shop.name,
    shopCategoryActive: shop.active,
    prices: row.prices,
    inventory: row.inventory,
    images: row.images,
    tags: row.tags.map((item) => item.tag.name),
    whatsappEligibility: row.whatsappEligibility,
  };
}

function approvedWhere(query: KapsoProductQuery): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = [
    { deletedAt: null },
    { status: "ACTIVE" },
    { whatsappEligibility: { status: "APPROVED" } },
    { environment: { status: "ACTIVE" } },
  ];
  if (query.environmentId) and.push({ environmentId: query.environmentId });
  if (query.shopCategorySlug) and.push({ shopCategorySlug: query.shopCategorySlug });
  if (query.inStock === true) and.push({ inventory: { isInStock: true } });
  if (query.inStock === false) and.push({ inventory: { isInStock: false } });
  if (query.brand) {
    and.push({ brand: { name: { contains: query.brand, mode: "insensitive" } } });
  }
  if (query.size) {
    and.push({
      OR: [
        { variantLabel: { contains: query.size, mode: "insensitive" } },
        { name: { contains: query.size, mode: "insensitive" } },
      ],
    });
  }
  if (query.colour) {
    and.push({
      OR: [
        { name: { contains: query.colour, mode: "insensitive" } },
        { description: { contains: query.colour, mode: "insensitive" } },
        { shortDescription: { contains: query.colour, mode: "insensitive" } },
        { variantLabel: { contains: query.colour, mode: "insensitive" } },
      ],
    });
  }
  if (query.itemCodeOrSku) {
    and.push({
      OR: [
        { id: query.itemCodeOrSku },
        { productId: query.itemCodeOrSku },
        { sku: query.itemCodeOrSku },
      ],
    });
  }
  if (query.searchTokens && query.searchTokens.length > 0) {
    and.push({
      OR: query.searchTokens.flatMap((token) => [
        { name: { contains: token, mode: "insensitive" as const } },
        { description: { contains: token, mode: "insensitive" as const } },
        { shortDescription: { contains: token, mode: "insensitive" as const } },
        { productId: { contains: token, mode: "insensitive" as const } },
        { sku: { contains: token, mode: "insensitive" as const } },
        { variantLabel: { contains: token, mode: "insensitive" as const } },
        { shopCategorySlug: { contains: token, mode: "insensitive" as const } },
        { brand: { name: { contains: token, mode: "insensitive" as const } } },
        { category: { name: { contains: token, mode: "insensitive" as const } } },
        { subcategory: { name: { contains: token, mode: "insensitive" as const } } },
        { tags: { some: { tag: { name: { contains: token, mode: "insensitive" as const } } } } },
      ]),
    });
  }
  return { AND: and };
}

export const prismaKapsoStore: KapsoCommerceStore = {
  async ping() {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  },

  async listActiveEnvironments() {
    const rows = await prisma.environment.findMany({
      where: { status: "ACTIVE" },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        tagline: true,
        status: true,
        settings: true,
      },
    });
    return rows
      .filter((row) => !row.slug.startsWith("replace-persist-"))
      .map(mapEnvironment);
  },

  async getEnvironmentBySlug(slug) {
    const row = await prisma.environment.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        tagline: true,
        status: true,
        settings: true,
      },
    });
    return row ? mapEnvironment(row) : null;
  },

  async listActiveShopCategories(environmentId, environmentSlug) {
    const defs = await getShopCategoryDefsForEnvironment(environmentId, environmentSlug);
    return defs.map((def) => ({ slug: def.slug, name: def.name }));
  },

  async findApprovedProducts(query) {
    const rows = await prisma.product.findMany({
      where: approvedWhere(query),
      include: productInclude,
      orderBy: [{ productId: "asc" }],
      skip: query.skip ?? 0,
      take: query.take,
    });
    const shopMap = await loadShopCategoryMap(rows);
    const mapped = rows.map((row) => mapProduct(row, shopMap));
    if (query.minPrice == null && query.maxPrice == null) return mapped;
    const { mapProductPrices } = await import("@/lib/pricing");
    return mapped.filter((product) => {
      const { pricing } = mapProductPrices({ prices: product.prices });
      if (query.minPrice != null && pricing.displayPrice < query.minPrice) return false;
      if (query.maxPrice != null && pricing.displayPrice > query.maxPrice) return false;
      return true;
    });
  },

  async findProductByIdOrCode({ id, catalogueSlug }) {
    const row = await prisma.product.findFirst({
      where: {
        OR: [{ id }, { productId: id }, { sku: id }],
        ...(catalogueSlug ? { environment: { slug: catalogueSlug } } : {}),
      },
      include: productInclude,
    });
    if (!row) return null;
    const shopMap = await loadShopCategoryMap([row]);
    return mapProduct(row, shopMap);
  },

  async findVariantFamily({ environmentId, variantGroupKey }) {
    const rows = await prisma.product.findMany({
      where: { environmentId, variantGroupKey },
      include: productInclude,
      orderBy: [{ variantLabel: "asc" }, { productId: "asc" }],
      take: 40,
    });
    const shopMap = await loadShopCategoryMap(rows);
    return rows.map((row) => mapProduct(row, shopMap));
  },
};
