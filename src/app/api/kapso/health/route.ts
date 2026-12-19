import { guardKapsoRequest, kapsoError, kapsoJson } from "@/lib/kapso/http";
import { getKapsoCommerce } from "@/lib/kapso/runtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const denied = guardKapsoRequest(request);
  if (denied) return denied;

  try {
    const ok = await getKapsoCommerce().ping();
    return kapsoJson({
      ok: true,
      data: {
        status: ok ? "healthy" : "unhealthy",
        database: ok ? "up" : "down",
      },
    });
  } catch {
    return kapsoError("unavailable", "Commerce database is unavailable.", 503);
  }
}
