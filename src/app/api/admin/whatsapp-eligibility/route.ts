import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import {
  approveWhatsAppEligibilityScope,
  bulkSetWhatsAppEligibility,
  getCatalogueEligibilityProgress,
  getWhatsAppEligibilitySummary,
  listWhatsAppEligibilityProducts,
  type EligibilityFilterStatus,
} from "@/services/whatsapp-eligibility-admin.service";
import { normalizeWhatsAppCommerceStatus } from "@/lib/whatsapp-cloud/eligibility";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET(req: NextRequest) {
  const { error } = await requireAdminSession();
  if (error) return error;

  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("summary") === "1") {
      const [summary, catalogues] = await Promise.all([
        getWhatsAppEligibilitySummary(),
        getCatalogueEligibilityProgress().catch(() => []),
      ]);
      return NextResponse.json({ summary, catalogues }, { headers: NO_STORE });
    }

    const status = (sp.get("status")?.trim().toUpperCase() || "ALL") as EligibilityFilterStatus;
    const result = await listWhatsAppEligibilityProducts({
      q: sp.get("q") ?? undefined,
      environmentId: sp.get("environmentId") ?? undefined,
      status: ["ALL", "APPROVED", "UNREVIEWED", "RESTRICTED", "NEEDS_REREVIEW"].includes(status)
        ? status
        : "ALL",
      page: parseInt(sp.get("page") ?? "1", 10) || 1,
      limit: parseInt(sp.get("limit") ?? "20", 10) || 20,
    });
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (err) {
    console.error("[admin-whatsapp-eligibility] list failed", {
      name: err instanceof Error ? err.name : "Error",
    });
    return NextResponse.json(
      { error: "WhatsApp eligibility data is unavailable", products: [], total: 0, page: 1, limit: 20 },
      { status: 503, headers: NO_STORE }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error) return error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body" }, { status: 400, headers: NO_STORE });
  }

  const record = body as Record<string, unknown>;
  const status = normalizeWhatsAppCommerceStatus(
    typeof record.status === "string" ? record.status : undefined
  );
  const notes = typeof record.notes === "string" ? record.notes : null;
  const reviewerId = session?.user?.id;
  if (!reviewerId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  const action = typeof record.action === "string" ? record.action.trim() : "";
  if (action === "approve-catalogue" || action === "approve-all") {
    const requestedStatus =
      typeof record.status === "string" ? record.status : "APPROVED";
    if (normalizeWhatsAppCommerceStatus(requestedStatus) !== "APPROVED") {
      return NextResponse.json(
        { error: "Bulk catalogue approve only supports APPROVED." },
        { status: 400, headers: NO_STORE }
      );
    }
    const environmentId =
      typeof record.environmentId === "string" ? record.environmentId.trim() : "";
    if (action === "approve-catalogue" && !environmentId) {
      return NextResponse.json(
        { error: "Select a catalogue first." },
        { status: 400, headers: NO_STORE }
      );
    }
    try {
      const result = await approveWhatsAppEligibilityScope({
        environmentId: action === "approve-catalogue" ? environmentId : null,
        cursor: typeof record.cursor === "string" ? record.cursor : null,
        notes,
        reviewerId,
        reviewerEmail: session.user?.email,
        scopeTotal: typeof record.scopeTotal === "number" ? record.scopeTotal : undefined,
      });
      if (!result.ok) {
        return NextResponse.json({ error: "Catalogue not found." }, { status: 404, headers: NO_STORE });
      }
      return NextResponse.json(result, { headers: NO_STORE });
    } catch (err) {
      console.error("[admin-whatsapp-eligibility] bulk approve failed", {
        name: err instanceof Error ? err.name : "Error",
      });
      return NextResponse.json({ error: "Bulk approve failed" }, { status: 503, headers: NO_STORE });
    }
  }

  const productIds = Array.isArray(record.productIds)
    ? record.productIds.filter((id): id is string => typeof id === "string" && id.length > 0)
    : typeof record.productId === "string"
      ? [record.productId]
      : [];

  if (productIds.length === 0) {
    return NextResponse.json({ error: "productId required" }, { status: 400, headers: NO_STORE });
  }

  try {
    if (productIds.length === 1) {
      const { setWhatsAppEligibility } = await import(
        "@/services/whatsapp-eligibility-admin.service"
      );
      const outcome = await setWhatsAppEligibility({
        productId: productIds[0]!,
        status,
        notes,
        reviewerId,
        reviewerEmail: session.user?.email,
      });
      if (!outcome.ok) {
        return NextResponse.json({ error: outcome.error }, { status: 400, headers: NO_STORE });
      }
      return NextResponse.json({ ok: true, status }, { headers: NO_STORE });
    }

    const results = await bulkSetWhatsAppEligibility({
      productIds,
      status,
      notes,
      reviewerId,
      reviewerEmail: session.user?.email,
    });
    return NextResponse.json({ ok: true, results }, { headers: NO_STORE });
  } catch (err) {
    console.error("[admin-whatsapp-eligibility] update failed", {
      name: err instanceof Error ? err.name : "Error",
    });
    return NextResponse.json({ error: "Update failed" }, { status: 503, headers: NO_STORE });
  }
}
