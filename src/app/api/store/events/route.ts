import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recordStoreEvent } from "@/lib/store-event.server";

const eventSchema = z.object({
  eventType: z.string().min(1).max(80),
  environmentSlug: z.string().max(64).optional(),
  path: z.string().max(500).optional(),
  productId: z.string().max(128).optional(),
  sessionId: z.string().max(128).optional(),
  metadata: z.record(z.unknown()).optional(),
});

/** Bound public beacon bodies before Zod parse (GHSA-mrhx-c7xc-m3w5 mitigation). */
const MAX_EVENT_BODY_BYTES = 16 * 1024;

/** Lightweight storefront beacon — never blocks UX on failure. */
export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_EVENT_BODY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }
    const text = await req.text();
    if (Buffer.byteLength(text, "utf8") > MAX_EVENT_BODY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }
    const raw = JSON.parse(text);
    const parsed = eventSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    await recordStoreEvent(parsed.data);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
