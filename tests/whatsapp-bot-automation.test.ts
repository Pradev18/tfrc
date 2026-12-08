import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { processWhatsAppAutomation, welcomeMessage } from "@/lib/whatsapp-cloud/automation";
import { buildCloudApiBody, sendWhatsAppCloudMessage } from "@/lib/whatsapp-cloud/client";
import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import { createSeedDiscovery } from "@/lib/whatsapp-cloud/discovery";
import { FileMessageReceiptStore } from "@/lib/whatsapp-cloud/idempotency";
import { isWelcomeGreeting, WELCOME_BODY, WELCOME_BUTTONS } from "@/lib/whatsapp-cloud/replies";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";
import { isSyntheticDashboardSample } from "@/lib/whatsapp-cloud/synthetic";

const seedDiscovery = createSeedDiscovery({
  catalogues: [
    {
      id: "env_pets",
      slug: "pawmart",
      name: "PawMart",
      description: "Pet supplies",
      tagline: "Pets",
    },
  ],
  categories: {
    pawmart: [{ slug: "food", name: "Pet Food", productCount: 1 }],
  },
  products: [
    {
      id: "prod_1",
      environmentId: "env_pets",
      environmentSlug: "pawmart",
      shopCategorySlug: "food",
      productId: "110005860",
      sku: "DOG-1",
      slug: "premium-dog-food-110005860",
      name: "Premium Dog Food",
      displayPrice: 120,
      currency: "QAR",
      isInStock: true,
      url: "https://tfrcwholesale.com/pawmart/product/premium-dog-food-110005860",
      whatsappCommerceStatus: "APPROVED",
    },
  ],
});

const PHONE_NUMBER_ID = "100000000000001";
const BUSINESS_ID = "200000000000002";
const RECIPIENT = "97450000000";

function config(overrides: Partial<WhatsAppBotConfig> = {}): WhatsAppBotConfig {
  return {
    verifyToken: "verify",
    appSecret: "secret",
    accessToken: "access-token",
    phoneNumberId: PHONE_NUMBER_ID,
    businessAccountId: BUSINESS_ID,
    graphApiVersion: "v25.0",
    enabled: true,
    testRecipients: new Set([RECIPIENT]),
    ...overrides,
  };
}

function textPayload(body: string, messageId = "wamid.greeting") {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: RECIPIENT,
                  id: messageId,
                  type: "text",
                  text: { body },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function buttonPayload(buttonId: string, messageId = `wamid.${buttonId}`) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: RECIPIENT,
                  id: messageId,
                  type: "interactive",
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: buttonId, title: "Button" },
                  },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function statusPayload() {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              statuses: [{ id: "wamid.status", status: "read", recipient_id: RECIPIENT }],
            },
          },
        ],
      },
    ],
  };
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("WhatsApp welcome automation", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
    vi.restoreAllMocks();
  });

  function store() {
    const directory = mkdtempSync(path.join(tmpdir(), "tfrc-wa-bot-"));
    directories.push(directory);
    return new FileMessageReceiptStore(directory);
  }

  it("detects the supported greetings and ignores other text", () => {
    expect(isWelcomeGreeting("Hi")).toBe(true);
    expect(isWelcomeGreeting("  hello! ")).toBe(true);
    expect(isWelcomeGreeting("Hey")).toBe(true);
    expect(isWelcomeGreeting("Start")).toBe(true);
    expect(isWelcomeGreeting("menu")).toBe(true);
    expect(isWelcomeGreeting("high")).toBe(false);
    expect(isWelcomeGreeting("Need a price")).toBe(false);
  });

  it("builds a welcome payload with three reply buttons", () => {
    const message = welcomeMessage();
    expect(message).toEqual({
      type: "interactive_buttons",
      body: WELCOME_BODY,
      buttons: WELCOME_BUTTONS.map((button) => ({ ...button })),
    });
    const body = buildCloudApiBody(RECIPIENT, message);
    const interactive = body.interactive as {
      type: string;
      body: { text: string };
      action: { buttons: Array<{ type: string; reply: { id: string; title: string } }> };
    };
    expect(body.type).toBe("interactive");
    expect(interactive.type).toBe("button");
    expect(interactive.body.text).toContain("Welcome to TFRC Wholesale Services");
    expect(interactive.action.buttons.map((button) => button.reply)).toEqual([
      { id: "explore_catalogues", title: "Explore Catalogues" },
      { id: "quick_order", title: "Quick Order" },
      { id: "more_options", title: "More Options" },
    ]);
    for (const button of interactive.action.buttons) {
      expect(button.reply.title.length).toBeLessThanOrEqual(20);
    }
  });

  it("does not send when automation is disabled", async () => {
    const fetchImpl = vi.fn();
    const result = await processWhatsAppAutomation(textPayload("Hi"), {
      config: config({ enabled: false }),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends the welcome message only to an allowlisted greeting", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { messages: [{ id: "wamid.out" }] }));
    const result = await processWhatsAppAutomation(textPayload("Hello"), {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(1);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const request = fetchImpl.mock.calls[0][0] as string;
    expect(request).toBe(
      `https://graph.facebook.com/v25.0/${PHONE_NUMBER_ID}/messages`
    );
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent.type).toBe("interactive");
    expect(sent.to).toBe(RECIPIENT);
  });

  it("replies to explore_catalogues with a dynamic catalogue list", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    const result = await processWhatsAppAutomation(buttonPayload("explore_catalogues"), {
      config: config(),
      store: store(),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: seedDiscovery,
      fetchImpl,
    });
    expect(result.sent).toBe(1);
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent.type).toBe("interactive");
    expect(sent.interactive.type).toBe("list");
    expect(JSON.stringify(sent)).toContain("PawMart");
  });

  it("replies to quick_order with a search prompt", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    const result = await processWhatsAppAutomation(buttonPayload("quick_order"), {
      config: config(),
      store: store(),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: seedDiscovery,
      fetchImpl,
    });
    expect(result.sent).toBe(1);
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent.type).toBe("text");
    expect(sent.text.body.toLowerCase()).toContain("item code");
  });

  it("replies to more_options with language and support choices", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    const result = await processWhatsAppAutomation(buttonPayload("more_options"), {
      config: config(),
      store: store(),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: seedDiscovery,
      fetchImpl,
    });
    expect(result.sent).toBe(1);
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    const sent = JSON.parse(String(init.body));
    expect(sent.type).toBe("interactive");
    // More Options uses a list so Previous Inquiries / cart fit Meta button limits.
    expect(sent.interactive.type).toBe("list");
    const rowIds =
      sent.interactive.action?.sections?.[0]?.rows?.map((row: { id: string }) => row.id) ?? [];
    expect(rowIds.some((id: string) => id.includes("lang") || id === "m:lang")).toBe(true);
    expect(rowIds).toContain("m:support");
    expect(rowIds).toContain("m:orders");
  });

  it("does not reply to a recipient outside the allowlist", async () => {
    const fetchImpl = vi.fn();
    const payload = textPayload("Hi");
    payload.entry[0].changes[0].value.messages[0].from = "97451111111";
    const result = await processWhatsAppAutomation(payload, {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not reply when the phone number id or business account does not match", async () => {
    const fetchImpl = vi.fn();
    const wrongPhone = textPayload("Hi");
    wrongPhone.entry[0].changes[0].value.metadata.phone_number_id = "999";
    const wrongBusiness = textPayload("Hi", "wamid.other-business");
    wrongBusiness.entry[0].id = "999";
    const receiptStore = store();
    expect(
      (await processWhatsAppAutomation(wrongPhone, { config: config(), store: receiptStore, fetchImpl })).sent
    ).toBe(0);
    expect(
      (await processWhatsAppAutomation(wrongBusiness, { config: config(), store: receiptStore, fetchImpl })).sent
    ).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not send a second reply for a duplicate message id", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
    const receiptStore = store();
    const payload = textPayload("Menu", "wamid.duplicate");
    await processWhatsAppAutomation(payload, { config: config(), store: receiptStore, fetchImpl });
    const second = await processWhatsAppAutomation(payload, {
      config: config(),
      store: receiptStore,
      fetchImpl,
    });
    expect(second.sent).toBe(0);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("ignores delivery status events", async () => {
    const fetchImpl = vi.fn();
    const result = await processWhatsAppAutomation(statusPayload(), {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not answer a synthetic dashboard sample", async () => {
    const fetchImpl = vi.fn();
    const sample = textPayload("this is a text message", "ABGGFlA5Fpa");
    expect(isSyntheticDashboardSample(sample)).toBe(true);
    const result = await processWhatsAppAutomation(sample, {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not call Graph when the access token is missing", async () => {
    const fetchImpl = vi.fn();
    const direct = await sendWhatsAppCloudMessage({
      config: config({ accessToken: "" }),
      to: RECIPIENT,
      message: { type: "text", text: "Hi" },
      fetchImpl,
    });
    expect(direct).toEqual({ ok: false, reason: "missing_token" });
    const result = await processWhatsAppAutomation(textPayload("Hi", "wamid.missing-token"), {
      config: config({ accessToken: "" }),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(result.retry).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("classifies an expired access token without retrying the webhook", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(401, { error: { code: 190, message: "expired" } }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await processWhatsAppAutomation(textPayload("Hi", "wamid.expired"), {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.sent).toBe(0);
    expect(result.retry).toBe(false);
    expect(JSON.stringify(error.mock.calls)).not.toContain(RECIPIENT);
    expect(JSON.stringify(error.mock.calls)).toContain("expired_token");
  });

  it("asks Meta to retry when the Graph API fails", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(500, { error: { code: 1, message: "temporary" } }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await processWhatsAppAutomation(textPayload("Hi", "wamid.graph-down"), {
      config: config(),
      store: store(),
      fetchImpl,
    });
    expect(result.retry).toBe(true);
    expect(result.sent).toBe(0);
  });
});
