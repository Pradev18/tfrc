import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, lookupGeoFromRequest } from "@/lib/geo";
import { createCustomerInquiry } from "@/services/inquiry.service";

const inquiryItemSchema = z.object({
  productId: z.string().min(1).max(128),
  productName: z.string().min(1).max(500),
  slug: z.string().min(1).max(200),
  price: z.number(),
  currency: z.string().max(16).optional(),
  environmentSlug: z.string().max(64).optional(),
  environmentName: z.string().max(120).optional(),
  quantity: z.number().int().min(1).max(9999).optional(),
  size: z.string().max(64).optional(),
});

const inquirySchema = z.object({
  eventType: z.enum([
    "PAGE_VIEW",
    "ADD_TO_CART",
    "REMOVE_FROM_CART",
    "CART_CHECKOUT",
    "PRODUCT_WHATSAPP",
    "CATALOG_PRODUCT",
    "MOBILE_ORDER_BAR",
    "STICKY_BAR",
  ]),
  sessionId: z.string().max(128).optional(),
  customerName: z.string().max(200).optional(),
  customerPhone: z.string().max(40).optional(),
  environmentSlug: z.string().max(64).optional(),
  environmentName: z.string().max(120).optional(),
  pagePath: z.string().max(500).optional(),
  referrer: z.string().max(1000).optional(),
  itemCount: z.number().optional(),
  estimatedTotal: z.number().optional(),
  currency: z.string().max(16).optional(),
  whatsappMessage: z.string().max(4000).optional(),
  whatsappUrl: z.string().max(2000).optional(),
  items: z.array(inquiryItemSchema).max(100).optional(),
  metadata: z.record(z.unknown()).optional(),
});

/** Bound public inquiry bodies before Zod parse (GHSA-mrhx-c7xc-m3w5 mitigation). */
const MAX_INQUIRY_BODY_BYTES = 64 * 1024;

export async function POST(req: NextRequest) {
  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_INQUIRY_BODY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }

    const text = await req.text();
    if (Buffer.byteLength(text, "utf8") > MAX_INQUIRY_BODY_BYTES) {
      return NextResponse.json({ ok: false }, { status: 413 });
    }

    const raw = JSON.parse(text);

    const parsed = inquirySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const [geo] = await Promise.all([lookupGeoFromRequest(req)]);

    await createCustomerInquiry(
      {
        ...parsed.data,
        items: parsed.data.items?.map((item) => ({
          ...item,
          currency: item.currency ?? "QAR",
        })),
      },
      {
      ipAddress: getClientIp(req),
      userAgent: req.headers.get("user-agent"),
      geo,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
