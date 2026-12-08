import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/whatsapp/webhook/route";
import { summarizeWhatsAppWebhook } from "@/lib/whatsapp-cloud/webhook";

const ENV_KEYS = [
  "WA_BOT_VERIFY_TOKEN",
  "WA_BOT_APP_SECRET",
  "WA_BOT_ENABLED",
  "WHATSAPP_VERIFY_TOKEN",
  "META_APP_SECRET",
  "WHATSAPP_CLOUD_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
] as const;

const APP_SECRET = "test-app-secret";
const VERIFY_TOKEN = "test-verify-token";

const ORIGINAL_ENV = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]])
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

function restoreEnv() {
  for (const key of ENV_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

function sign(body: string, secret = APP_SECRET) {
  return `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

function postRequest(body: string, signature?: string) {
  const headers = new Headers({ "content-type": "application/json" });
  if (signature !== undefined) headers.set("x-hub-signature-256", signature);
  return new NextRequest("https://tfrcwholesale.com/api/whatsapp/webhook", {
    method: "POST",
    headers,
    body,
  });
}

const incomingText = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "waba",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            messages: [
              {
                from: "15551230000",
                id: "wamid.incoming",
                type: "text",
                text: { body: "Need a price for item 12" },
              },
            ],
          },
        },
      ],
    },
  ],
});

const statusEvent = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "waba",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            statuses: [
              {
                id: "wamid.status",
                status: "read",
                recipient_id: "15551230000",
              },
            ],
          },
        },
      ],
    },
  ],
});

describe("WhatsApp webhook verification", () => {
  beforeEach(() => {
    delete process.env.WA_BOT_VERIFY_TOKEN;
    delete process.env.WA_BOT_APP_SECRET;
    delete process.env.WHATSAPP_VERIFY_TOKEN;
    delete process.env.META_APP_SECRET;
    delete process.env.WHATSAPP_CLOUD_TOKEN;
  });

  afterEach(() => {
    restoreEnv();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns the exact challenge when the verify token matches", async () => {
    process.env.WA_BOT_VERIFY_TOKEN = VERIFY_TOKEN;
    const request = new NextRequest(
      "https://tfrcwholesale.com/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=987654321"
    );

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("987654321");
  });

  it("rejects an incorrect verification token", async () => {
    process.env.WA_BOT_VERIFY_TOKEN = VERIFY_TOKEN;
    const request = new NextRequest(
      "https://tfrcwholesale.com/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong-token&hub.challenge=987654321"
    );

    const response = await GET(request);
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("987654321");
  });

  it("ignores the report sender token and fails closed without WA_BOT_VERIFY_TOKEN", async () => {
    delete process.env.WA_BOT_VERIFY_TOKEN;
    process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
    process.env.WHATSAPP_CLOUD_TOKEN = "report-sender-token";
    const request = new NextRequest(
      "https://tfrcwholesale.com/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=987654321"
    );

    const response = await GET(request);
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("987654321");
  });
});

describe("WhatsApp webhook events", () => {
  beforeEach(() => {
    delete process.env.WA_BOT_VERIFY_TOKEN;
    delete process.env.WA_BOT_APP_SECRET;
    delete process.env.WA_BOT_ENABLED;
    delete process.env.META_APP_SECRET;
    delete process.env.WHATSAPP_CLOUD_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  });

  afterEach(() => {
    restoreEnv();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("accepts a valid webhook signature", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const response = await POST(postRequest(body, sign(body)));
    expect(response.status).toBe(200);
  });

  it("rejects an invalid webhook signature", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const body = incomingText;
    const response = await POST(postRequest(body, sign(body, "other-secret")));
    expect(response.status).toBe(403);
  });

  it("rejects a missing webhook signature", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const response = await POST(postRequest(incomingText));
    expect(response.status).toBe(403);
  });

  it("rejects requests when the chatbot app secret is not configured", async () => {
    delete process.env.WA_BOT_APP_SECRET;
    process.env.META_APP_SECRET = APP_SECRET;
    process.env.WHATSAPP_CLOUD_TOKEN = APP_SECRET;
    const response = await POST(postRequest(incomingText, sign(incomingText)));
    expect(response.status).toBe(403);
  });

  it("rejects malformed JSON after a valid signature", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const body = "{not-json";
    const response = await POST(postRequest(body, sign(body)));
    expect(response.status).toBe(400);
  });

  it("acknowledges an incoming text event without logging the message", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    process.env.WA_BOT_ENABLED = "true";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "report-phone-number-id";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    const response = await POST(postRequest(incomingText, sign(incomingText)));
    expect(response.status).toBe(200);
    expect(summarizeWhatsAppWebhook(JSON.parse(incomingText)).kind).toBe(
      "incoming_message"
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain("incoming_message");
    expect(logged).not.toContain("15551230000");
    expect(logged).not.toContain("Need a price");
  });

  it("acknowledges a message status event separately from an incoming message", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    const response = await POST(postRequest(statusEvent, sign(statusEvent)));
    expect(response.status).toBe(200);
    expect(summarizeWhatsAppWebhook(JSON.parse(statusEvent)).kind).toBe(
      "status_update"
    );

    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain("status_update");
    expect(logged).not.toContain("15551230000");
    expect(logged).not.toContain("recipient_id");
  });

  it("acknowledges unexpected payloads without copying their fields into the summary", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const body = JSON.stringify({
      unexpected: true,
      phone: "15551230000",
      entry: "not-an-array",
    });

    const response = await POST(postRequest(body, sign(body)));
    const summary = summarizeWhatsAppWebhook(JSON.parse(body));

    expect(response.status).toBe(200);
    expect(summary).toEqual({
      kind: "other",
      incomingCount: 0,
      textCount: 0,
      statusCount: 0,
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain("15551230000");
  });
});

describe("WhatsApp configuration isolation", () => {
  it("keeps chatbot files off the office-report sender variables", () => {
    const chatbot = [
      "src/app/api/whatsapp/webhook/route.ts",
      "src/lib/whatsapp-cloud/config.ts",
      "src/lib/whatsapp-cloud/webhook.ts",
      "src/lib/whatsapp-cloud/client.ts",
      "src/lib/whatsapp-cloud/automation.ts",
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const reportSender = readFileSync("src/lib/report/owner-whatsapp.ts", "utf8");

    expect(chatbot).not.toMatch(/process\.env\.WHATSAPP_/);
    expect(chatbot).not.toMatch(/process\.env\.META_APP_SECRET/);
    expect(chatbot).toContain("WA_BOT_VERIFY_TOKEN");
    expect(chatbot).toContain("WA_BOT_APP_SECRET");
    expect(reportSender).toContain("process.env.WHATSAPP_CLOUD_TOKEN");
    expect(reportSender).toContain("process.env.WHATSAPP_PHONE_NUMBER_ID");
  });
});
