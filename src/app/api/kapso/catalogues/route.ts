import { guardKapsoRequest, kapsoError, kapsoJson, parseSearchParams } from "@/lib/kapso/http";
import { getKapsoCommerce } from "@/lib/kapso/runtime";
import { cataloguesQuerySchema } from "@/lib/kapso/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  const parsed = cataloguesQuerySchema.safeParse(parseSearchParams(request));
  if (!parsed.success) {
    return kapsoError("invalid_request", "Invalid catalogue query.", 400);
  }

  try {
    const result = await getKapsoCommerce().listCatalogues(
      parsed.data.page,
      parsed.data.pageSize
    );
    return kapsoJson({ ok: true, data: result.items, pagination: result.pagination });
  } catch {
    return kapsoError("internal_error", "Unable to load catalogues.", 500);
  }
}
