import { NextRequest, NextResponse } from "next/server";
import {
  whatsAppBotAppSecret,
  whatsAppBotVerifyToken,
} from "@/lib/whatsapp-cloud/config";
import {
  readWebhookVerification,
  summarizeWhatsAppWebhook,
  verifyHubSignature256,
  verifySubscriptionChallenge,
} from "@/lib/whatsapp-cloud/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function forbidden() {
  return new NextResponse("Forbidden", {
    status: 403,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
  });
}

/** Meta callback verification. Returns the challenge as plain text. */
export async function GET(request: NextRequest) {
  const verified = verifySubscriptionChallenge({
    ...readWebhookVerification(request.nextUrl.searchParams),
    expectedToken: whatsAppBotVerifyToken(),
  });

  if (!verified.ok) return forbidden();

  return new NextResponse(verified.challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
  });
}

/**
 * Incoming WhatsApp Cloud API events.
 * Phase 1 acknowledges signed events only. It does not reply or write to the database.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyHubSignature256(rawBody, signature, whatsAppBotAppSecret())) {
    return forbidden();
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return new NextResponse("Bad Request", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  }

  const summary = summarizeWhatsAppWebhook(payload);
  console.info("[whatsapp-webhook] accepted", {
    kind: summary.kind,
    incoming: summary.incomingCount,
    text: summary.textCount,
    statuses: summary.statusCount,
  });

  return new NextResponse(null, { status: 200, headers: NO_STORE });
}
