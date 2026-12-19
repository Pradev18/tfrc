import { tfrcGet } from "@/lib/kapso/tfrc-bridge";
import { approvedCatalogueIds } from "@/lib/kapso/tfrc-source";
import { prismaKapsoStore } from "@/lib/kapso/prisma-store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return tfrcGet(request, "catalogues", prismaKapsoStore, approvedCatalogueIds);
}
