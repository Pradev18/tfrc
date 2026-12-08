import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/admin-auth";
import {
  draftOrSendStaffReply,
  getWhatsAppAnalyticsSummary,
  getWhatsAppAutomationReadiness,
  getWhatsAppCustomerContext,
  listMarketingConsent,
  listWhatsAppCustomerSessions,
  listWhatsAppSupportRequests,
  setHumanTakeover,
  setSupportStatus,
} from "@/services/whatsapp-admin-ops.service";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export async function GET(req: NextRequest) {
  const { error } = await requireAdminSession();
  if (error) return error;

  const view = req.nextUrl.searchParams.get("view") || "customers";
  try {
    if (view === "readiness") {
      return NextResponse.json(
        { readiness: getWhatsAppAutomationReadiness() },
        { headers: NO_STORE }
      );
    }
    if (view === "analytics") {
      const days = Math.min(90, Math.max(1, parseInt(req.nextUrl.searchParams.get("days") || "30", 10) || 30));
      const to = new Date();
      const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const summary = await getWhatsAppAnalyticsSummary(from, to);
      return NextResponse.json({ summary, from, to }, { headers: NO_STORE });
    }
    if (view === "support") {
      const requests = await listWhatsAppSupportRequests();
      return NextResponse.json({ requests }, { headers: NO_STORE });
    }
    if (view === "consent") {
      const consents = await listMarketingConsent();
      return NextResponse.json(
        {
          consents: consents.map((row) => ({
            customerKeyPrefix: `${row.customerKey.slice(0, 10)}…`,
            optedIn: row.optedIn,
            scope: row.scope,
            source: row.source,
            consentedAt: row.consentedAt,
            optedOutAt: row.optedOutAt,
            updatedAt: row.updatedAt,
          })),
        },
        { headers: NO_STORE }
      );
    }
    if (view === "context") {
      const customerKey = req.nextUrl.searchParams.get("customerKey")?.trim();
      if (!customerKey) {
        return NextResponse.json({ error: "customerKey required" }, { status: 400, headers: NO_STORE });
      }
      const context = await getWhatsAppCustomerContext(customerKey);
      return NextResponse.json({ context }, { headers: NO_STORE });
    }
    const customers = await listWhatsAppCustomerSessions();
    return NextResponse.json({ customers }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "Unavailable" }, { status: 503, headers: NO_STORE });
  }
}

export async function PATCH(req: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error) return error;
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE });
  }

  try {
    if (body.action === "support_status" && typeof body.id === "string") {
      const status = body.status;
      if (status !== "PENDING" && status !== "ACTIVE" && status !== "RESOLVED") {
        return NextResponse.json({ error: "Invalid status" }, { status: 400, headers: NO_STORE });
      }
      await setSupportStatus({
        id: body.id,
        status,
        assignedTo: session.user.email ?? session.user.id,
        notes: typeof body.notes === "string" ? body.notes : undefined,
        actorUserId: session.user.id,
      });
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    if (
      body.action === "human_takeover" &&
      typeof body.customerKey === "string" &&
      typeof body.active === "boolean"
    ) {
      await setHumanTakeover(body.customerKey, body.active, session.user.id);
      return NextResponse.json({ ok: true }, { headers: NO_STORE });
    }
    if (body.action === "staff_reply_draft" && typeof body.text === "string") {
      const result = await draftOrSendStaffReply({
        text: body.text,
        recipientDigits: typeof body.recipientDigits === "string" ? body.recipientDigits : undefined,
        actorUserId: session.user.id,
      });
      return NextResponse.json({ result }, { headers: NO_STORE });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400, headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "Update failed" }, { status: 503, headers: NO_STORE });
  }
}
