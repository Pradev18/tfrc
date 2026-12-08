import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";

function sign(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

describe("WhatsApp webhook request limits", () => {
  const secret = "test-app-secret-for-limits";
  const prevSecret = process.env.WA_BOT_APP_SECRET;
  const prevVerify = process.env.WA_BOT_VERIFY_TOKEN;

  beforeEach(() => {
    process.env.WA_BOT_APP_SECRET = secret;
    process.env.WA_BOT_VERIFY_TOKEN = "verify-token";
    vi.resetModules();
  });

  afterEach(() => {
    process.env.WA_BOT_APP_SECRET = prevSecret;
    process.env.WA_BOT_VERIFY_TOKEN = prevVerify;
  });

  it("rejects oversized webhook bodies with 413", async () => {
    const { POST } = await import("@/app/api/whatsapp/webhook/route");
    const huge = "x".repeat(512 * 1024 + 10);
    const req = new Request("http://127.0.0.1/api/whatsapp/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sign(huge, secret),
      },
      body: huge,
    });
    const res = await POST(req as never);
    expect(res.status).toBe(413);
  });
});
