/**
 * Admin WhatsApp commerce eligibility review.
 * Missing eligibility rows ⇒ UNREVIEWED until an admin approves them.
 * After catalogue or all-catalogue approve, later imports keep that selection.
 */
import { randomBytes } from "node:crypto";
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
  catalogueHasWhatsAppAutoApprove,
  WHATSAPP_AUTO_APPROVE_ALL_ACTION,
  withWhatsAppAutoApprove,
} from "@/lib/whatsapp-eligibility-bulk";

const ELIGIBILITY_TRIM_CHARS = "E' \\t\\n\\r\\f\\v'";
const ELIGIBILITY_CONTENT_HASH_SQL = `
  encode(sha256(convert_to(concat(
    btrim(coalesce(p.name, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p."shortDescription", ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p.description, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p."productId", ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p.sku, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p.slug, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p."googleCategory", ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p."fbCategory", ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(p."shopCategorySlug", ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    '', chr(1),
    btrim(coalesce(c.name, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(s.name, ''), ${ELIGIBILITY_TRIM_CHARS}), chr(1),
    btrim(coalesce(b.name, ''), ${ELIGIBILITY_TRIM_CHARS})
  ), 'UTF8')), 'hex')
`;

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

function asCount(value: unknown): number {
  const n = typeof value === "bigint" ? Number(value) : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function likeContains(value: string): string {
  return `%${value.replace(/[%_\\]/g, "\\$&")}%`;
}

type EligibilityListRow = {
  id: string;
  productId: string;
  sku: string;
  name: string;
  slug: string;
  status: string;
  deletedAt: Date | null;
  shortDescription: string | null;
  description: string | null;
  googleCategory: string | null;
  fbCategory: string | null;
  shopCategorySlug: string | null;
  brandName: string | null;
  categoryName: string | null;
  subcategoryName: string | null;
  environmentId: string | null;
  environmentName: string | null;
  environmentSlug: string | null;
  imageUrl: string | null;
  eligibilityStatus: string | null;
  reviewedAt: Date | string | null;
  reviewedBy: string | null;
  notes: string | null;
  contentHash: string | null;
};

function mapEligibilityListRow(product: EligibilityListRow) {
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
    brandName: product.brandName,
    categoryName: product.categoryName,
    subcategoryName: product.subcategoryName,
    status: product.status,
    deletedAt: product.deletedAt,
  };
  const review = normalizeWhatsAppCommerceStatus(product.eligibilityStatus);
  const currentHash = computeWhatsAppContentHash(fields);
  const storedHash = product.contentHash ?? null;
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
    environment: product.environmentId
      ? {
          id: product.environmentId,
          name: product.environmentName ?? "",
          slug: product.environmentSlug ?? "",
        }
      : null,
    shopCategorySlug: product.shopCategorySlug,
    imageUrl: product.imageUrl,
    eligibilityStatus: review,
    reviewedAt: product.reviewedAt,
    reviewedBy: product.reviewedBy,
    notes: product.notes,
    contentHash: storedHash,
    currentContentHash: currentHash,
    needsReReview: reReview,
    policyBlocked,
    eligibleForWhatsApp: evaluation.eligible,
    eligibilityReason: evaluation.reason,
  };
}

export async function getWhatsAppEligibilitySummary() {
  try {
    const rows = await prisma.$queryRawUnsafe<
      Array<{
        total: unknown;
        approved: unknown;
        restricted: unknown;
        with_row: unknown;
      }>
    >(
      `
      SELECT
        COUNT(*) FILTER (WHERE p."deletedAt" IS NULL) AS total,
        COUNT(*) FILTER (WHERE p."deletedAt" IS NULL AND e.status = 'APPROVED') AS approved,
        COUNT(*) FILTER (WHERE p."deletedAt" IS NULL AND e.status = 'RESTRICTED') AS restricted,
        COUNT(e.id) AS with_row
      FROM catalog."Product" p
      LEFT JOIN catalog."WhatsAppProductEligibility" e ON e."productId" = p.id
      `
    );
    const row = rows[0];
    const total = asCount(row?.total);
    const approved = asCount(row?.approved);
    const restricted = asCount(row?.restricted);
    return {
      available: true,
      total,
      approved,
      restricted,
      unreviewed: Math.max(0, total - approved - restricted),
      withEligibilityRow: asCount(row?.with_row),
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

  const environmentId = input.environmentId?.trim() || null;
  const search = q ? likeContains(q) : null;
  const statusFilter =
    filter === "NEEDS_REREVIEW" ? "APPROVED" : filter === "ALL" ? null : filter;
  const fetchTake = filter === "NEEDS_REREVIEW" ? Math.min(500, limit * 25) : limit;
  const fetchSkip = filter === "NEEDS_REREVIEW" ? 0 : skip;

  const whereSql = `
    p."deletedAt" IS NULL
    AND ($1::text IS NULL OR p."environmentId" = $1)
    AND (
      $2::text IS NULL
      OR p.name ILIKE $2 ESCAPE '\\'
      OR p."productId" ILIKE $2 ESCAPE '\\'
      OR p.sku ILIKE $2 ESCAPE '\\'
    )
    AND (
      $3::text IS NULL
      OR ($3 = 'APPROVED' AND e.status = 'APPROVED')
      OR ($3 = 'RESTRICTED' AND e.status = 'RESTRICTED')
      OR ($3 = 'UNREVIEWED' AND (e.id IS NULL OR e.status = 'UNREVIEWED'))
    )
  `;

  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe<EligibilityListRow[]>(
      `
      SELECT
        p.id,
        p."productId",
        p.sku,
        p.name,
        p.slug,
        p.status::text AS status,
        p."deletedAt",
        p."shortDescription",
        p.description,
        p."googleCategory",
        p."fbCategory",
        p."shopCategorySlug",
        b.name AS "brandName",
        c.name AS "categoryName",
        s.name AS "subcategoryName",
        env.id AS "environmentId",
        env.name AS "environmentName",
        env.slug AS "environmentSlug",
        (
          SELECT i.url
          FROM catalog."ProductImage" i
          WHERE i."productId" = p.id
          ORDER BY i."sortOrder" ASC
          LIMIT 1
        ) AS "imageUrl",
        e.status::text AS "eligibilityStatus",
        e."reviewedAt",
        e."reviewedBy",
        e.notes,
        e."contentHash"
      FROM catalog."Product" p
      LEFT JOIN catalog."WhatsAppProductEligibility" e ON e."productId" = p.id
      LEFT JOIN catalog."Brand" b ON b.id = p."brandId"
      LEFT JOIN catalog."Category" c ON c.id = p."categoryId"
      LEFT JOIN catalog."Category" s ON s.id = p."subcategoryId"
      LEFT JOIN catalog."Environment" env ON env.id = p."environmentId"
      WHERE ${whereSql}
      ORDER BY p."updatedAt" DESC
      LIMIT $4 OFFSET $5
      `,
      environmentId,
      search,
      statusFilter,
      fetchTake,
      fetchSkip
    ),
    prisma.$queryRawUnsafe<Array<{ total: unknown }>>(
      `
      SELECT COUNT(*) AS total
      FROM catalog."Product" p
      LEFT JOIN catalog."WhatsAppProductEligibility" e ON e."productId" = p.id
      WHERE ${whereSql}
      `,
      environmentId,
      search,
      statusFilter
    ),
  ]);

  const mapped = rows.map(mapEligibilityListRow);
  const filtered =
    filter === "NEEDS_REREVIEW" ? mapped.filter((row) => row.needsReReview) : mapped;
  const pageRows =
    filter === "NEEDS_REREVIEW" ? filtered.slice(skip, skip + limit) : filtered;
  const total =
    filter === "NEEDS_REREVIEW" ? filtered.length : asCount(countRows[0]?.total);

  return { products: pageRows, total, page, limit };
}

export async function getCatalogueEligibilityProgress() {
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      id: string;
      name: string;
      slug: string;
      status: string;
      total: unknown;
      approved: unknown;
      restricted: unknown;
    }>
  >(
    `
    SELECT
      env.id,
      env.name,
      env.slug,
      env.status::text AS status,
      COUNT(p.id) FILTER (WHERE p."deletedAt" IS NULL) AS total,
      COUNT(p.id) FILTER (WHERE p."deletedAt" IS NULL AND e.status = 'APPROVED') AS approved,
      COUNT(p.id) FILTER (WHERE p."deletedAt" IS NULL AND e.status = 'RESTRICTED') AS restricted
    FROM catalog."Environment" env
    LEFT JOIN catalog."Product" p ON p."environmentId" = env.id
    LEFT JOIN catalog."WhatsAppProductEligibility" e ON e."productId" = p.id
    GROUP BY env.id, env.name, env.slug, env.status, env."sortOrder"
    ORDER BY env."sortOrder" ASC
    `
  );

  return rows.flatMap((env) => {
    const total = asCount(env.total);
    if (env.status !== "ACTIVE" && total === 0) return [];
    const approved = asCount(env.approved);
    const restricted = asCount(env.restricted);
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

const bulkApproveInclude = {
  brand: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  whatsappEligibility: true,
} satisfies Prisma.ProductInclude;

function newEligibilityId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
}

function auditUserId(reviewerId: string | null | undefined): string | null {
  const value = reviewerId?.trim() ?? "";
  if (!value || value === "catalogue-import") return null;
  return value;
}

async function bulkUpsertEligibilityRows(
  rows: Array<{
    productId: string;
    status: WhatsAppCommerceStatus;
    notes: string | null;
    reviewedBy: string;
    contentHash: string;
  }>
) {
  if (rows.length === 0) return;
  const size = 250;
  for (let i = 0; i < rows.length; i += size) {
    const chunk = rows.slice(i, i + size);
    await prisma.$executeRawUnsafe(
      `
      INSERT INTO "catalog"."WhatsAppProductEligibility"
        ("id", "productId", "status", "notes", "reviewedAt", "reviewedBy", "contentHash", "createdAt", "updatedAt")
      SELECT
        v.id,
        v.product_id,
        v.status::"catalog"."WhatsAppCommerceStatus",
        NULLIF(v.notes, ''),
        NOW(),
        v.reviewed_by,
        v.content_hash,
        NOW(),
        NOW()
      FROM unnest(
        $1::text[],
        $2::text[],
        $3::text[],
        $4::text[],
        $5::text[],
        $6::text[]
      ) AS v(id, product_id, status, notes, reviewed_by, content_hash)
      ON CONFLICT ("productId") DO UPDATE SET
        "status" = EXCLUDED."status",
        "notes" = EXCLUDED."notes",
        "reviewedAt" = EXCLUDED."reviewedAt",
        "reviewedBy" = EXCLUDED."reviewedBy",
        "contentHash" = EXCLUDED."contentHash",
        "updatedAt" = NOW()
      `,
      chunk.map(() => newEligibilityId()),
      chunk.map((row) => row.productId),
      chunk.map((row) => row.status),
      chunk.map((row) => row.notes ?? ""),
      chunk.map((row) => row.reviewedBy),
      chunk.map((row) => row.contentHash)
    );
  }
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

  const products = await prisma.product.findMany({
    where: { id: { in: ids }, deletedAt: null },
    include: bulkApproveInclude,
  });
  const found = new Map(products.map((product) => [product.id, product]));
  const reviewer = input.reviewerEmail || input.reviewerId;
  const notes = input.notes?.trim() || null;
  const writes: Array<{
    productId: string;
    status: WhatsAppCommerceStatus;
    notes: string | null;
    reviewedBy: string;
    contentHash: string;
  }> = [];

  for (const productId of ids) {
    const product = found.get(productId);
    if (!product) {
      results.skipped += 1;
      results.failed.push({ productId, error: "not_found" });
      continue;
    }
    const fields = productEligibilityFields(product);
    if (input.status === "APPROVED") {
      const policyBlocked = matchesRestrictedCommercePolicy(collectEligibilityText(fields));
      if (policyBlocked) {
        results.skipped += 1;
        results.failed.push({ productId, error: "policy_blocked" });
        continue;
      }
      if (product.status !== "ACTIVE") {
        results.skipped += 1;
        results.failed.push({ productId, error: "inactive_product" });
        continue;
      }
    }
    writes.push({
      productId: product.id,
      status: input.status,
      notes,
      reviewedBy: reviewer,
      contentHash: computeWhatsAppContentHash(fields),
    });
    if (input.status === "APPROVED") results.approved += 1;
    else if (input.status === "RESTRICTED") results.restricted += 1;
    else results.reset += 1;
  }

  await bulkUpsertEligibilityRows(writes);
  if (writes.length > 0) {
    await prisma.auditLog.create({
      data: {
        userId: auditUserId(input.reviewerId),
        action: "WHATSAPP_ELIGIBILITY_BULK_UPDATE",
        resource: "WhatsAppProductEligibility",
        resourceId: writes[0]!.productId,
        newValue: JSON.stringify({
          status: input.status,
          productIds: writes.map((row) => row.productId),
          skipped: results.skipped,
        }),
      },
    });
  }

  return results;
}

async function enableWhatsAppAutoApprove(environmentId?: string | null) {
  const catalogues = await prisma.environment.findMany({
    where: environmentId ? { id: environmentId } : undefined,
    select: { id: true, settings: true },
  });
  await Promise.all(
    catalogues.map((catalogue) => {
      if (catalogueHasWhatsAppAutoApprove(catalogue.settings)) return Promise.resolve();
      return prisma.environment.update({
        where: { id: catalogue.id },
        data: { settings: withWhatsAppAutoApprove(catalogue.settings, true) },
      });
    })
  );
}

export async function isWhatsAppAutoApproveAllEnabled(): Promise<boolean> {
  const row = await prisma.auditLog.findFirst({
    where: { action: WHATSAPP_AUTO_APPROVE_ALL_ACTION },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  return Boolean(row);
}

async function shouldAutoApproveImportedCatalogue(environmentId: string): Promise<boolean> {
  if (await isWhatsAppAutoApproveAllEnabled()) return true;
  const catalogue = await prisma.environment.findUnique({
    where: { id: environmentId },
    select: { settings: true },
  });
  return catalogueHasWhatsAppAutoApprove(catalogue?.settings);
}

async function markWhatsAppAutoApproveComplete(input: {
  environmentId: string | null;
  reviewerId: string;
}) {
  await enableWhatsAppAutoApprove(input.environmentId);
  if (!input.environmentId) {
    const existing = await isWhatsAppAutoApproveAllEnabled();
    if (!existing) {
      await prisma.auditLog.create({
        data: {
          userId: auditUserId(input.reviewerId),
          action: WHATSAPP_AUTO_APPROVE_ALL_ACTION,
          resource: "WhatsAppProductEligibility",
          resourceId: "all-catalogues",
          newValue: JSON.stringify({ enabled: true }),
        },
      });
    }
  }
}

export async function approveWhatsAppEligibilityScope(input: {
  environmentId?: string | null;
  cursor?: string | null;
  notes?: string | null;
  reviewerId: string;
  reviewerEmail?: string | null;
  limit?: number;
  budgetMs?: number;
  scopeTotal?: number;
}) {
  const environmentId = input.environmentId?.trim() || null;
  if (environmentId) {
    const catalogue = await prisma.environment.findUnique({
      where: { id: environmentId },
      select: { id: true },
    });
    if (!catalogue) {
      return { ok: false as const, error: "catalogue_not_found" };
    }
  }

  const reviewer = input.reviewerEmail || input.reviewerId || "catalogue-import";
  const notes = input.notes?.trim() || null;
  const fromSql = `
    FROM catalog."Product" p
    LEFT JOIN catalog."WhatsAppProductEligibility" e ON e."productId" = p.id
    LEFT JOIN catalog."Brand" b ON b.id = p."brandId"
    LEFT JOIN catalog."Category" c ON c.id = p."categoryId"
    LEFT JOIN catalog."Category" s ON s.id = p."subcategoryId"
    WHERE p."deletedAt" IS NULL
      AND ($1::text IS NULL OR p."environmentId" = $1)
  `;

  const beforeRows = await prisma.$queryRawUnsafe<
    Array<{ scope_total: unknown; already_approved: unknown }>
  >(
    `
    SELECT
      COUNT(*) AS scope_total,
      COUNT(*) FILTER (WHERE e.status = 'APPROVED') AS already_approved
    ${fromSql}
    `,
    environmentId
  );

  const scopeTotal = asCount(beforeRows[0]?.scope_total);
  const alreadyApproved = asCount(beforeRows[0]?.already_approved);

  await prisma.$executeRawUnsafe(
    `
    INSERT INTO catalog."WhatsAppProductEligibility"
      ("id", "productId", "status", "notes", "reviewedAt", "reviewedBy", "contentHash", "createdAt", "updatedAt")
    SELECT
      'c' || replace(gen_random_uuid()::text, '-', ''),
      p.id,
      'APPROVED'::catalog."WhatsAppCommerceStatus",
      NULLIF($2, ''),
      NOW(),
      $3,
      ${ELIGIBILITY_CONTENT_HASH_SQL},
      NOW(),
      NOW()
    ${fromSql}
    ON CONFLICT ("productId") DO UPDATE SET
      "status" = EXCLUDED."status",
      "notes" = EXCLUDED."notes",
      "reviewedAt" = EXCLUDED."reviewedAt",
      "reviewedBy" = EXCLUDED."reviewedBy",
      "contentHash" = EXCLUDED."contentHash",
      "updatedAt" = NOW()
    WHERE catalog."WhatsAppProductEligibility"."status" IS DISTINCT FROM 'APPROVED'
       OR catalog."WhatsAppProductEligibility"."contentHash" IS DISTINCT FROM EXCLUDED."contentHash"
    `,
    environmentId,
    notes ?? "",
    reviewer
  );

  const approved = Math.max(0, scopeTotal - alreadyApproved);
  const skipped = 0;
  const processed = scopeTotal;
  const done = true;

  await markWhatsAppAutoApproveComplete({
    environmentId,
    reviewerId: input.reviewerId,
  });

  await prisma.auditLog.create({
    data: {
      userId: auditUserId(input.reviewerId),
      action: "WHATSAPP_ELIGIBILITY_BULK_APPROVE",
      resource: "WhatsAppProductEligibility",
      resourceId: environmentId ?? "all-catalogues",
      newValue: JSON.stringify({
        environmentId,
        approved,
        alreadyApproved,
        skipped,
        processed,
        done,
      }),
    },
  });

  return {
    ok: true as const,
    approved,
    alreadyApproved,
    skipped,
    processed,
    scopeTotal,
    nextCursor: null,
    done,
  };
}

export async function approveEntireWhatsAppScope(input: {
  environmentId?: string | null;
  notes?: string | null;
  reviewerId: string;
  reviewerEmail?: string | null;
}) {
  let cursor: string | null = null;
  let scopeTotal: number | undefined;
  let approved = 0;
  let alreadyApproved = 0;
  let skipped = 0;
  let processed = 0;

  for (let pass = 0; pass < 3; pass += 1) {
    const result = await approveWhatsAppEligibilityScope({
      ...input,
      cursor,
      scopeTotal,
    });
    if (!result.ok) return result;
    approved += result.approved;
    alreadyApproved += result.alreadyApproved;
    skipped += result.skipped;
    processed += result.processed;
    scopeTotal = result.scopeTotal;
    if (result.done) {
      return {
        ok: true as const,
        approved,
        alreadyApproved,
        skipped,
        processed,
        scopeTotal,
        nextCursor: result.nextCursor,
        done: true as const,
      };
    }
    cursor = result.nextCursor;
  }

  return {
    ok: true as const,
    approved,
    alreadyApproved,
    skipped,
    processed,
    scopeTotal: scopeTotal ?? 0,
    nextCursor: cursor,
    done: false as const,
  };
}

export async function autoApproveImportedCatalogueWhatsAppProducts(input: {
  environmentId: string;
  reviewerId?: string | null;
}) {
  try {
    if (!(await shouldAutoApproveImportedCatalogue(input.environmentId))) return;
    await approveEntireWhatsAppScope({
      environmentId: input.environmentId,
      reviewerId: input.reviewerId || "",
      reviewerEmail: "catalogue-import",
      notes: "Approved with the catalogue after import",
    });
  } catch (error) {
    console.error("[whatsapp-eligibility] import auto-approve failed", {
      name: error instanceof Error ? error.name : "Error",
    });
  }
}
