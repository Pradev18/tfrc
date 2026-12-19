import { guardKapsoRequest, kapsoError, kapsoJson, parseSearchParams } from "@/lib/kapso/http";
import { getKapsoCommerce } from "@/lib/kapso/runtime";
import { searchQuerySchema } from "@/lib/kapso/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  const parsed = searchQuerySchema.safeParse(parseSearchParams(request));
  if (!parsed.success) {
    return kapsoError("invalid_request", "Invalid search query.", 400);
  }

  try {
    const result = await getKapsoCommerce().search({
      ...parsed.data,
      colour: parsed.data.colour ?? parsed.data.color,
    });
    return kapsoJson({ ok: true, data: result.items, pagination: result.pagination });
  } catch {
    return kapsoError("internal_error", "Unable to search products.", 500);
  }
}
