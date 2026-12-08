import { NextRequest, NextResponse } from "next/server";
import { processWhatsAppAutomation } from "@/lib/whatsapp-cloud/automation";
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
 * Replies are sent only when WA_BOT_ENABLED=true and the sender is allowlisted.
 */
/** Reject oversized webhook bodies before JSON parse / automation work. */
const MAX_WEBHOOK_BODY_BYTES = 512 * 1024;

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BODY_BYTES) {
    return new NextResponse("Payload Too Large", {
      status: 413,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  }

  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return new NextResponse("Payload Too Large", {
      status: 413,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  }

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

  // Hostinger on-demand Node may exit after the response — await all work here.
  const started = Date.now();
  try {
    const automation = await processWhatsAppAutomation(payload);
    console.info("[whatsapp-webhook] processed", {
      durationMs: automation.durationMs ?? Date.now() - started,
      sent: automation.sent,
      skipped: automation.skipped,
      retry: automation.retry,
    });
    if (automation.retry) {
      return new NextResponse("Retry", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
      });
    }
  } catch (error) {
    console.error("[whatsapp-bot] processing failed", {
      name: error instanceof Error ? error.name : "Error",
      durationMs: Date.now() - started,
    });
    return new NextResponse("Retry", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE },
    });
  }

  return new NextResponse(null, { status: 200, headers: NO_STORE });
}
