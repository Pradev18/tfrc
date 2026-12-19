import prisma from "@/lib/db";
// Avoid querying empty and unreviewed catalogues individually.
export async function approvedCatalogueIds() {
  const rows = await prisma.product.groupBy({
    by: ["environmentId"],
    where: {
      status: "ACTIVE",
      deletedAt: null,
      environmentId: { not: null },
      whatsappEligibility: { status: "APPROVED" },
    },
    _count: { _all: true },
  });
  return new Set(
    rows.flatMap((r) => (r.environmentId ? [r.environmentId] : [])),
  );
}
