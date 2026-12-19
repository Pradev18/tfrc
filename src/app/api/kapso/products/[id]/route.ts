import { guardKapsoRequest, kapsoError, kapsoJson, parseSearchParams } from "@/lib/kapso/http";
import { getKapsoCommerce } from "@/lib/kapso/runtime";
import { productIdParamSchema, productLookupQuerySchema } from "@/lib/kapso/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  const { id: rawId } = await context.params;
  const id = productIdParamSchema.safeParse(rawId);
  const query = productLookupQuerySchema.safeParse(parseSearchParams(request));
  if (!id.success || !query.success) {
    return kapsoError("invalid_request", "Invalid product lookup.", 400);
  }

  try {
    const product = await getKapsoCommerce().getProduct({
      id: id.data,
      catalogue: query.data.catalogue,
    });
    if (!product) {
      return kapsoError("not_found", "Product not found.", 404);
    }
    return kapsoJson({ ok: true, data: product });
  } catch {
    return kapsoError("internal_error", "Unable to load product.", 500);
  }
}
