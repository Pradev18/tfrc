import { guardKapsoRequest, kapsoError, kapsoJson, parseSearchParams } from "@/lib/kapso/http";
import { getKapsoCommerce } from "@/lib/kapso/runtime";
import { categoriesQuerySchema } from "@/lib/kapso/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  const parsed = categoriesQuerySchema.safeParse(parseSearchParams(request));
  if (!parsed.success) {
    return kapsoError("invalid_request", "A valid catalogue slug is required.", 400);
  }

  try {
    const data = await getKapsoCommerce().listCategories(parsed.data.catalogue);
    return kapsoJson({ ok: true, data });
  } catch {
    return kapsoError("internal_error", "Unable to load categories.", 500);
  }
}
