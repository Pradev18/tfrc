import { guardKapsoRequest, kapsoError, kapsoJson, parseSearchParams } from "@/lib/kapso/http";
import { loadKapsoPolicySource } from "@/lib/kapso/policy-source";
import { buildKapsoPolicies } from "@/lib/kapso/policies";
import { policiesQuerySchema } from "@/lib/kapso/schemas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  const parsed = policiesQuerySchema.safeParse(parseSearchParams(request));
  if (!parsed.success) {
    return kapsoError("invalid_request", "Invalid policy query.", 400);
  }

  try {
    const source = await loadKapsoPolicySource(parsed.data.locale);
    return kapsoJson({ ok: true, data: buildKapsoPolicies(source) });
  } catch {
    return kapsoError("internal_error", "Unable to load policies.", 500);
  }
}
