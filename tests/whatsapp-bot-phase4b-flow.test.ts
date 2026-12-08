import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/whatsapp/webhook/route";
import { processWhatsAppAutomation } from "@/lib/whatsapp-cloud/automation";
import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";
import { createSeedDiscovery, type SeedDiscoveryProduct } from "@/lib/whatsapp-cloud/discovery";
import { FileMessageReceiptStore } from "@/lib/whatsapp-cloud/idempotency";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";
import { navExplore, navSetLanguage } from "@/lib/whatsapp-cloud/nav-ids";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PHONE_NUMBER_ID = "100000000000001";
const BUSINESS_ID = "200000000000002";
const RECIPIENT = "97450000000";
const APP_SECRET = "phase4b-app-secret";
const PEPPER = "phase4b-test-pepper-32b!!!!";

function config(overrides: Partial<WhatsAppBotConfig> = {}): WhatsAppBotConfig {
  return {
    verifyToken: "verify",
    appSecret: APP_SECRET,
    accessToken: "access-token",
    phoneNumberId: PHONE_NUMBER_ID,
    businessAccountId: BUSINESS_ID,
    graphApiVersion: "v25.0",
    enabled: true,
    testRecipients: new Set([RECIPIENT]),
    ...overrides,
  };
}

function approvedProduct(index: number): SeedDiscoveryProduct {
  const code = String(110000000 + index);
  return {
    id: `prod_${index}`,
    environmentId: "env_pets",
    environmentSlug: "pawmart",
    shopCategorySlug: "food",
    productId: code,
    sku: `SKU-${index}`,
    slug: `item-${code}`,
    name: `Product ${index}`,
    displayPrice: 10 + index,
    currency: "QAR",
    isInStock: true,
    url: `https://tfrcwholesale.com/pawmart/product/item-${code}`,
    whatsappCommerceStatus: "APPROVED",
  };
}

function discovery() {
  return createSeedDiscovery({
    catalogues: [{ id: "env_pets", slug: "pawmart", name: "PawMart", productCount: 1 }],
    categories: {
      env_pets: [{ environmentId: "env_pets", slug: "food", name: "Food", productCount: 1 }],
    },
    products: [approvedProduct(1)],
  });
}

function textPayload(messageId: string, body: string, from = RECIPIENT, ts = Math.floor(Date.now() / 1000)) {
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
                  from,
                  id: messageId,
                  timestamp: String(ts),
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

function buttonPayload(messageId: string, buttonId: string) {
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
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "interactive",
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: buttonId, title: "x" },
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

function multiMessagePayload() {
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
                  id: "wamid.multi.1",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "text",
                  text: { body: "hi" },
                },
                {
                  from: RECIPIENT,
                  id: "wamid.multi.2",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "interactive",
                  interactive: {
                    type: "button_reply",
                    button_reply: { id: navExplore(), title: "Explore" },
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

function mockGraphOk() {
  return vi.fn(async () =>
    new Response(JSON.stringify({ messages: [{ id: "wamid.graph.ok" }] }), { status: 200 })
  );
}

describe("Phase 4B file-backend flow (production config path)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("handles welcome and explore with session persistence across calls", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa4b-"));
    dirs.push(dir);
    const sessions = new MemoryWhatsAppSessionStore();
    const store = new FileMessageReceiptStore(dir);
    const fetchImpl = mockGraphOk();

    const welcome = await processWhatsAppAutomation(textPayload("wamid.hi", "hi"), {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl,
      useDatabaseRuntime: false,
    });
    expect(welcome.sent).toBeGreaterThanOrEqual(1);
    expect(welcome.durationMs).toBeDefined();

    const explore = await processWhatsAppAutomation(buttonPayload("wamid.explore", navExplore()), {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl,
      useDatabaseRuntime: false,
    });
    expect(explore.sent).toBeGreaterThanOrEqual(1);

    const language = await processWhatsAppAutomation(
      buttonPayload("wamid.lang", navSetLanguage("ar-QA")),
      {
        config: config(),
        store,
        sessions,
        discovery: discovery(),
        fetchImpl,
        useDatabaseRuntime: false,
      }
    );
    expect(language.sent).toBeGreaterThanOrEqual(1);
    const session = await sessions.get(RECIPIENT);
    expect(session.locale).toBe("ar-QA");
  });

  it("does not resend an already completed message when a later payload message fails", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa4b-"));
    dirs.push(dir);
    const sessions = new MemoryWhatsAppSessionStore();
    const store = new FileMessageReceiptStore(dir);
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls <= 1) {
        return new Response(JSON.stringify({ messages: [{ id: "wamid.g1" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: 4, message: "rate" } }), { status: 429 });
    });

    const first = await processWhatsAppAutomation(multiMessagePayload(), {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl,
      useDatabaseRuntime: false,
    });
    expect(first.sent).toBeGreaterThanOrEqual(1);
    expect(first.retry).toBe(true);

    // Replay first message alone — must be duplicate / not resent.
    const replay = await processWhatsAppAutomation(textPayload("wamid.multi.1", "hi"), {
      config: config(),
      store,
      sessions,
      discovery: discovery(),
      fetchImpl: mockGraphOk(),
      useDatabaseRuntime: false,
    });
    expect(replay.skipped).toBeGreaterThanOrEqual(1);
    expect(replay.sent).toBe(0);
  });

  it("skips when automation is disabled", async () => {
    const result = await processWhatsAppAutomation(textPayload("wamid.off", "hi"), {
      config: config({ enabled: false }),
      useDatabaseRuntime: false,
    });
    expect(result.sent).toBe(0);
    expect(result.retry).toBe(false);
  });

  it("excludes unauthorized recipients", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wa4b-"));
    dirs.push(dir);
    const result = await processWhatsAppAutomation(textPayload("wamid.unauth", "hi", "97459999999"), {
      config: config(),
      store: new FileMessageReceiptStore(dir),
      sessions: new MemoryWhatsAppSessionStore(),
      discovery: discovery(),
      fetchImpl: mockGraphOk(),
      useDatabaseRuntime: false,
    });
    expect(result.skipped).toBe(1);
    expect(result.sent).toBe(0);
  });

  it("awaits signed webhook POST without background work (disabled bot)", async () => {
    process.env.WA_BOT_APP_SECRET = APP_SECRET;
    process.env.WA_BOT_ENABLED = "false";
    const body = JSON.stringify(textPayload("wamid.signed", "hi"));
    const signature = `sha256=${createHmac("sha256", APP_SECRET).update(body, "utf8").digest("hex")}`;
    const req = new NextRequest("https://tfrcwholesale.com/api/whatsapp/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": signature,
      },
      body,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });
});

describe("Phase 4B database runtime gates", () => {
  it("does not send when pepper is missing in database runtime", async () => {
    const previous = process.env.WA_BOT_CUSTOMER_PEPPER;
    delete process.env.WA_BOT_CUSTOMER_PEPPER;
    const fetchImpl = mockGraphOk();
    const result = await processWhatsAppAutomation(textPayload("wamid.pep", "hi"), {
      config: config(),
      discovery: discovery(),
      fetchImpl,
      useDatabaseRuntime: true,
      pepper: "",
    });
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    if (previous === undefined) delete process.env.WA_BOT_CUSTOMER_PEPPER;
    else process.env.WA_BOT_CUSTOMER_PEPPER = previous;
  });

  it("rejects stale timestamps without calling Graph", async () => {
    const fetchImpl = mockGraphOk();
    const stale = Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60;
    const result = await processWhatsAppAutomation(textPayload("wamid.stale", "hi", RECIPIENT, stale), {
      config: config(),
      discovery: discovery(),
      fetchImpl,
      useDatabaseRuntime: true,
      pepper: PEPPER,
    });
    // May skip before DB or fail on DB — must not send.
    expect(result.sent).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
