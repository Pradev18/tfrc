/**
 * Admin WhatsApp commerce eligibility review.
 * Missing eligibility rows ⇒ UNREVIEWED. Never auto-approves inventory.
 */
import prisma from "@/lib/db";
import {
  computeWhatsAppContentHash,
  evaluateWhatsAppProductEligibility,
  matchesRestrictedCommercePolicy,
  collectEligibilityText,
  needsWhatsAppReReview,
  normalizeWhatsAppCommerceStatus,
  type WhatsAppCommerceStatus,
} from "@/lib/whatsapp-cloud/eligibility";
import type { Prisma } from "@prisma/client";

export type EligibilityFilterStatus =
  | "ALL"
  | "APPROVED"
  | "UNREVIEWED"
  | "RESTRICTED"
  | "NEEDS_REREVIEW";

function productEligibilityFields(product: {
  name: string;
  shortDescription: string | null;
  description: string | null;
  productId: string;
  sku: string;
  slug: string;
  googleCategory: string | null;
  fbCategory: string | null;
  shopCategorySlug: string | null;
  status: string;
  deletedAt: Date | null;
  brand: { name: string } | null;
  category: { name: string } | null;
  subcategory: { name: string } | null;
}) {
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
    brandName: product.brand?.name ?? null,
    categoryName: product.category?.name ?? null,
    subcategoryName: product.subcategory?.name ?? null,
    status: product.status,
    deletedAt: product.deletedAt,
  };
}

const productInclude = {
  brand: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  images: { orderBy: { sortOrder: "asc" as const }, take: 1 },
  environment: { select: { id: true, name: true, slug: true } },
  whatsappEligibility: true,
} satisfies Prisma.ProductInclude;

export async function getWhatsAppEligibilitySummary() {
  try {
    const [total, approved, restricted, withRow] = await Promise.all([
      prisma.product.count({ where: { deletedAt: null } }),
      prisma.whatsAppProductEligibility.count({ where: { status: "APPROVED" } }),
      prisma.whatsAppProductEligibility.count({ where: { status: "RESTRICTED" } }),
      prisma.whatsAppProductEligibility.count(),
    ]);
    const unreviewed = Math.max(0, total - approved - restricted);
    return {
      available: true,
      total,
      approved,
      restricted,
      unreviewed,
      withEligibilityRow: withRow,
    };
  } catch {
    // Missing WhatsApp tables must not break admin shell.
    return {
      available: false,
      total: 0,
      approved: 0,
      restricted: 0,
      unreviewed: 0,
      withEligibilityRow: 0,
    };
  }
}

export async function listWhatsAppEligibilityProducts(input: {
  q?: string;
  environmentId?: string;
  status?: EligibilityFilterStatus;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, input.page ?? 1);
  const limit = Math.min(50, Math.max(1, input.limit ?? 20));
  const skip = (page - 1) * limit;
  const q = input.q?.trim() ?? "";
  const filter = input.status ?? "ALL";

  const searchClause: Prisma.ProductWhereInput | undefined = q
    ? {
        OR: [
          { name: { contains: q } },
          { productId: { contains: q } },
          { sku: { contains: q } },
        ],
      }
    : undefined;

  const statusClause: Prisma.ProductWhereInput | undefined =
    filter === "APPROVED" || filter === "RESTRICTED"
      ? { whatsappEligibility: { status: filter } }
      : filter === "UNREVIEWED"
        ? {
            OR: [
              { whatsappEligibility: null },
              { whatsappEligibility: { status: "UNREVIEWED" } },
            ],
          }
        : filter === "NEEDS_REREVIEW"
          ? { whatsappEligibility: { status: "APPROVED" } }
          : undefined;

  const baseWhere: Prisma.ProductWhereInput = {
    deletedAt: null,
    ...(input.environmentId ? { environmentId: input.environmentId } : {}),
    AND: [searchClause, statusClause].filter(Boolean) as Prisma.ProductWhereInput[],
  };

  // NEEDS_REREVIEW: fetch approved candidates then filter in memory (bounded page scan).
  // For large inventories use a wider take then page; keep limit*3 window for correctness on current page.
  const fetchTake = filter === "NEEDS_REREVIEW" ? Math.min(500, limit * 25) : limit;
  const fetchSkip = filter === "NEEDS_REREVIEW" ? 0 : skip;

  if (filter === "NEEDS_REREVIEW") {
    baseWhere.whatsappEligibility = { status: "APPROVED" };
  }

  const [rows, totalEstimate] = await Promise.all([
    prisma.product.findMany({
      where: baseWhere,
      orderBy: { updatedAt: "desc" },
      skip: fetchSkip,
      take: fetchTake,
      include: productInclude,
    }),
    prisma.product.count({ where: baseWhere }),
  ]);

  const mapped = rows.map((product) => {
    const fields = productEligibilityFields(product);
    const review = normalizeWhatsAppCommerceStatus(product.whatsappEligibility?.status);
    const currentHash = computeWhatsAppContentHash(fields);
    const storedHash = product.whatsappEligibility?.contentHash ?? null;
    const reReview = needsWhatsAppReReview({
      status: review,
      storedHash,
      currentHash,
    });
    const policyBlocked = matchesRestrictedCommercePolicy(collectEligibilityText(fields));
    const evaluation = evaluateWhatsAppProductEligibility({
      ...fields,
      whatsappCommerceStatus: review,
      storedContentHash: storedHash,
      enforceContentHash: true,
    });
    return {
      id: product.id,
      productId: product.productId,
      sku: product.sku,
      name: product.name,
      slug: product.slug,
      status: product.status,
      environment: product.environment,
      shopCategorySlug: product.shopCategorySlug,
      imageUrl: product.images[0]?.url ?? null,
      eligibilityStatus: review,
      reviewedAt: product.whatsappEligibility?.reviewedAt ?? null,
      reviewedBy: product.whatsappEligibility?.reviewedBy ?? null,
      notes: product.whatsappEligibility?.notes ?? null,
      contentHash: storedHash,
      currentContentHash: currentHash,
      needsReReview: reReview,
      policyBlocked,
      eligibleForWhatsApp: evaluation.eligible,
      eligibilityReason: evaluation.reason,
    };
  });

  const filtered =
    filter === "NEEDS_REREVIEW" ? mapped.filter((row) => row.needsReReview) : mapped;
  const pageRows =
    filter === "NEEDS_REREVIEW" ? filtered.slice(skip, skip + limit) : filtered;
  const total = filter === "NEEDS_REREVIEW" ? filtered.length : totalEstimate;

  return { products: pageRows, total, page, limit };
}

export async function getCatalogueEligibilityProgress() {
  const environments = await prisma.environment.findMany({
    where: { status: "ACTIVE" },
    select: { id: true, name: true, slug: true },
    orderBy: { sortOrder: "asc" },
  });
  const progress = [];
  for (const env of environments) {
    const total = await prisma.product.count({
      where: { environmentId: env.id, deletedAt: null },
    });
    const approved = await prisma.whatsAppProductEligibility.count({
      where: { status: "APPROVED", product: { environmentId: env.id, deletedAt: null } },
    });
    const restricted = await prisma.whatsAppProductEligibility.count({
      where: { status: "RESTRICTED", product: { environmentId: env.id, deletedAt: null } },
    });
    progress.push({
      ...env,
      total,
      approved,
      restricted,
      unreviewed: Math.max(0, total - approved - restricted),
    });
  }
  return progress;
}

export async function setWhatsAppEligibility(input: {
  productId: string;
  status: WhatsAppCommerceStatus;
  notes?: string | null;
  reviewerId: string;
  reviewerEmail?: string | null;
}) {
  const product = await prisma.product.findFirst({
    where: { id: input.productId, deletedAt: null },
    include: productInclude,
  });
  if (!product) return { ok: false as const, error: "not_found" };

  const fields = productEligibilityFields(product);
  const policyBlocked = matchesRestrictedCommercePolicy(collectEligibilityText(fields));
  if (input.status === "APPROVED" && policyBlocked) {
    return { ok: false as const, error: "policy_blocked" };
  }
  if (input.status === "APPROVED" && product.status !== "ACTIVE") {
    return { ok: false as const, error: "inactive_product" };
  }

  const contentHash = computeWhatsAppContentHash(fields);
  const reviewer = input.reviewerEmail || input.reviewerId;
  const now = new Date();

  const row = await prisma.whatsAppProductEligibility.upsert({
    where: { productId: product.id },
    create: {
      productId: product.id,
      status: input.status,
      notes: input.notes?.trim() || null,
      reviewedAt: now,
      reviewedBy: reviewer,
      contentHash: input.status === "APPROVED" ? contentHash : contentHash,
    },
    update: {
      status: input.status,
      notes: input.notes?.trim() || null,
      reviewedAt: now,
      reviewedBy: reviewer,
      contentHash,
    },
  });

  await prisma.auditLog.create({
    data: {
      userId: input.reviewerId,
      action: "WHATSAPP_ELIGIBILITY_UPDATE",
      resource: "WhatsAppProductEligibility",
      resourceId: row.id,
      newValue: JSON.stringify({
        productId: product.id,
        productCode: product.productId,
        status: input.status,
        notes: input.notes?.trim() || null,
        contentHash,
      }),
    },
  });

  return { ok: true as const, row, contentHash };
}

export async function bulkSetWhatsAppEligibility(input: {
  productIds: string[];
  status: WhatsAppCommerceStatus;
  notes?: string | null;
  reviewerId: string;
  reviewerEmail?: string | null;
}) {
  const ids = [...new Set(input.productIds)].slice(0, 100);
  const results = {
    approved: 0,
    restricted: 0,
    reset: 0,
    skipped: 0,
    failed: [] as Array<{ productId: string; error: string }>,
  };

  for (const productId of ids) {
    const outcome = await setWhatsAppEligibility({
      productId,
      status: input.status,
      notes: input.notes,
      reviewerId: input.reviewerId,
      reviewerEmail: input.reviewerEmail,
    });
    if (!outcome.ok) {
      results.skipped += 1;
      results.failed.push({ productId, error: outcome.error });
      continue;
    }
    if (input.status === "APPROVED") results.approved += 1;
    else if (input.status === "RESTRICTED") results.restricted += 1;
    else results.reset += 1;
  }

  return results;
}
