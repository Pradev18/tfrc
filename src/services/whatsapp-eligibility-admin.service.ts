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
import {
  decideBulkWhatsAppApprove,
  WHATSAPP_BULK_APPROVE_BATCH,
} from "@/lib/whatsapp-eligibility-bulk";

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
  const [environments, totals, approvedRows, restrictedRows] = await Promise.all([
    prisma.environment.findMany({
      select: { id: true, name: true, slug: true, status: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.product.groupBy({
      by: ["environmentId"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    prisma.product.groupBy({
      by: ["environmentId"],
      where: { deletedAt: null, whatsappEligibility: { status: "APPROVED" } },
      _count: { _all: true },
    }),
    prisma.product.groupBy({
      by: ["environmentId"],
      where: { deletedAt: null, whatsappEligibility: { status: "RESTRICTED" } },
      _count: { _all: true },
    }),
  ]);

  const totalByEnv = new Map(totals.map((row) => [row.environmentId, row._count._all]));
  const approvedByEnv = new Map(
    approvedRows.map((row) => [row.environmentId, row._count._all])
  );
  const restrictedByEnv = new Map(
    restrictedRows.map((row) => [row.environmentId, row._count._all])
  );

  return environments.flatMap((env) => {
    const total = totalByEnv.get(env.id) ?? 0;
    if (env.status !== "ACTIVE" && total === 0) return [];
    const approved = approvedByEnv.get(env.id) ?? 0;
    const restricted = restrictedByEnv.get(env.id) ?? 0;
    return [
      {
        id: env.id,
        name: env.name,
        slug: env.slug,
        total,
        approved,
        restricted,
        unreviewed: Math.max(0, total - approved - restricted),
      },
    ];
  });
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

const bulkApproveInclude = {
  brand: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  whatsappEligibility: true,
} satisfies Prisma.ProductInclude;

export async function approveWhatsAppEligibilityScope(input: {
  environmentId?: string | null;
  cursor?: string | null;
  notes?: string | null;
  reviewerId: string;
  reviewerEmail?: string | null;
  limit?: number;
}) {
  const environmentId = input.environmentId?.trim() || null;
  if (environmentId) {
    const catalogue = await prisma.environment.findUnique({
      where: { id: environmentId },
      select: { id: true, name: true },
    });
    if (!catalogue) {
      return { ok: false as const, error: "catalogue_not_found" };
    }
  }

  const take = Math.min(
    WHATSAPP_BULK_APPROVE_BATCH,
    Math.max(1, input.limit ?? WHATSAPP_BULK_APPROVE_BATCH)
  );
  const scopeWhere: Prisma.ProductWhereInput = {
    deletedAt: null,
    ...(environmentId ? { environmentId } : {}),
  };
  const scopeTotal = await prisma.product.count({ where: scopeWhere });
  const rows = await prisma.product.findMany({
    where: {
      ...scopeWhere,
      ...(input.cursor ? { id: { gt: input.cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take,
    include: bulkApproveInclude,
  });

  const reviewer = input.reviewerEmail || input.reviewerId;
  const now = new Date();
  const notes = input.notes?.trim() || null;
  let approved = 0;
  let alreadyApproved = 0;
  let skipped = 0;
  const writes: Prisma.PrismaPromise<unknown>[] = [];

  for (const product of rows) {
    const fields = productEligibilityFields(product);
    const review = normalizeWhatsAppCommerceStatus(product.whatsappEligibility?.status);
    const currentHash = computeWhatsAppContentHash(fields);
    const storedHash = product.whatsappEligibility?.contentHash ?? null;
    const decision = decideBulkWhatsAppApprove({
      status: product.status,
      deletedAt: product.deletedAt,
      name: product.name,
      slug: product.slug,
      policyBlocked: matchesRestrictedCommercePolicy(collectEligibilityText(fields)),
      reviewStatus: review,
      needsReReview: needsWhatsAppReReview({
        status: review,
        storedHash,
        currentHash,
      }),
    });

    if (decision === "already_approved") {
      alreadyApproved += 1;
      continue;
    }
    if (decision !== "approve") {
      skipped += 1;
      continue;
    }

    writes.push(
      prisma.whatsAppProductEligibility.upsert({
        where: { productId: product.id },
        create: {
          productId: product.id,
          status: "APPROVED",
          notes,
          reviewedAt: now,
          reviewedBy: reviewer,
          contentHash: currentHash,
        },
        update: {
          status: "APPROVED",
          notes,
          reviewedAt: now,
          reviewedBy: reviewer,
          contentHash: currentHash,
        },
      })
    );
    approved += 1;
  }

  if (writes.length > 0) {
    await prisma.$transaction(writes);
  }

  const nextCursor = rows.length > 0 ? rows[rows.length - 1]!.id : input.cursor ?? null;
  const done = rows.length < take;

  if (approved > 0 || skipped > 0) {
    await prisma.auditLog.create({
      data: {
        userId: input.reviewerId,
        action: "WHATSAPP_ELIGIBILITY_BULK_APPROVE",
        resource: "WhatsAppProductEligibility",
        resourceId: environmentId ?? "all-catalogues",
        newValue: JSON.stringify({
          environmentId,
          approved,
          alreadyApproved,
          skipped,
          processed: rows.length,
          done,
        }),
      },
    });
  }

  return {
    ok: true as const,
    approved,
    alreadyApproved,
    skipped,
    processed: rows.length,
    scopeTotal,
    nextCursor,
    done,
  };
}
