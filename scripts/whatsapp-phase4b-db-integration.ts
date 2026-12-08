/**
 * Phase 4B DB integration against disposable Postgres (spawned by parent validator).
 * Run via: npx tsx scripts/whatsapp-phase4b-db-integration.ts
 */
import { PrismaClient } from "@prisma/client";
import { processWhatsAppAutomation } from "../src/lib/whatsapp-cloud/automation";
import { createSeedDiscovery } from "../src/lib/whatsapp-cloud/discovery";
import {
  PrismaWhatsAppSessionStore,
  recoverAbandonedWhatsAppReceipts,
  softDeleteWhatsAppCustomer,
} from "../src/lib/whatsapp-cloud/db-store";
import {
  navCatalogue,
  navCategory,
  navExplore,
  navProduct,
  navSearch,
  navSetLanguage,
} from "../src/lib/whatsapp-cloud/nav-ids";
import { hashCustomerKey } from "../src/lib/whatsapp-cloud/processing";

function record(step: string, status: string, detail = "") {
  console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  const pepper = process.env.WA_BOT_CUSTOMER_PEPPER || "phase4b-isolated-pepper-32chars!!";
  process.env.WA_BOT_CUSTOMER_PEPPER = pepper;
  process.env.WA_BOT_SESSION_BACKEND = "database";
  process.env.WA_BOT_ENABLED = "true";

  const prisma = new PrismaClient();

  const PHONE_NUMBER_ID = "100000000000001";
  const BUSINESS_ID = "200000000000002";
  const RECIPIENT = "97450000001";
  const RECIPIENT_B = "97450000002";

  const config = {
    verifyToken: "v",
    appSecret: "s",
    accessToken: "token",
    phoneNumberId: PHONE_NUMBER_ID,
    businessAccountId: BUSINESS_ID,
    graphApiVersion: "v25.0",
    enabled: true,
    testRecipients: new Set([RECIPIENT, RECIPIENT_B]),
  };

  const discovery = createSeedDiscovery({
    catalogues: [
      {
        id: "env_pets",
        slug: "pawmart",
        name: "PawMart",
        description: null,
        tagline: null,
      },
    ],
    categories: {
      // listCategories looks up by catalogue.slug
      pawmart: [{ slug: "food", name: "Food", productCount: 1 }],
    },
    products: [
      {
        id: "prod_1",
        environmentId: "env_pets",
        environmentSlug: "pawmart",
        shopCategorySlug: "food",
        productId: "110000001",
        sku: "SKU-1",
        slug: "iso-dog-food",
        name: "Iso Dog Food",
        displayPrice: 25.5,
        currency: "QAR",
        isInStock: true,
        url: "https://tfrcwholesale.com/pawmart/product/iso-dog-food",
        whatsappCommerceStatus: "APPROVED",
      },
    ],
  });

  function textPayload(id: string, body: string, from = RECIPIENT) {
    return {
      object: "whatsapp_business_account",
      entry: [
        {
          id: BUSINESS_ID,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: PHONE_NUMBER_ID },
                messages: [
                  {
                    from,
                    id,
                    timestamp: String(Math.floor(Date.now() / 1000)),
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

  function interactivePayload(
    id: string,
    buttonOrListId: string,
    kind: "button" | "list" = "button",
    from = RECIPIENT
  ) {
    const interactive =
      kind === "button"
        ? { type: "button_reply", button_reply: { id: buttonOrListId, title: "t" } }
        : { type: "list_reply", list_reply: { id: buttonOrListId, title: "t" } };
    return {
      object: "whatsapp_business_account",
      entry: [
        {
          id: BUSINESS_ID,
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: PHONE_NUMBER_ID },
                messages: [
                  {
                    from,
                    id,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: "interactive",
                    interactive,
                  },
                ],
              },
            },
          ],
        },
      ],
    };
  }

  let graphCalls = 0;
  const fetchImpl = async () => {
    graphCalls += 1;
    return new Response(JSON.stringify({ messages: [{ id: `wamid.g.${graphCalls}` }] }), {
      status: 200,
    });
  };

  const sessions = new PrismaWhatsAppSessionStore();
  const run = (payload: unknown, fetchOverride?: typeof fetch) =>
    processWhatsAppAutomation(payload, {
      config,
      discovery,
      sessions,
      fetchImpl: fetchOverride || fetchImpl,
      useDatabaseRuntime: true,
      pepper,
    });

  const welcome = await run(textPayload("wamid.4b.hi", "hi"));
  record(
    "integration_welcome",
    welcome.sent >= 1 && welcome.durationMs != null ? "PASS" : "FAIL",
    `sent=${welcome.sent} durationMs=${welcome.durationMs}`
  );

  const explore = await run(interactivePayload("wamid.4b.explore", navExplore()));
  record("integration_catalogue_nav", explore.sent >= 1 ? "PASS" : "FAIL", `sent=${explore.sent}`);

  const cat = await run(interactivePayload("wamid.4b.cat", navCatalogue("env_pets"), "list"));
  record("integration_category_nav", cat.sent >= 1 ? "PASS" : "FAIL", `sent=${cat.sent}`);

  const food = await run(interactivePayload("wamid.4b.food", navCategory("env_pets", "food"), "list"));
  record("integration_product_list", food.sent >= 1 ? "PASS" : "FAIL", `sent=${food.sent}`);

  const product = await run(interactivePayload("wamid.4b.prod", navProduct("env_pets", "prod_1"), "list"));
  record("integration_product_select", product.sent >= 1 ? "PASS" : "FAIL", `sent=${product.sent}`);

  await run(interactivePayload("wamid.4b.searchbtn", navSearch()));
  const search = await run(textPayload("wamid.4b.searchq", "dog"));
  record("integration_search", search.sent >= 1 ? "PASS" : "FAIL", `sent=${search.sent}`);

  const ar = await run(interactivePayload("wamid.4b.ar", navSetLanguage("ar-QA")));
  const hashed = hashCustomerKey(RECIPIENT, pepper);
  const session = await sessions.get(hashed);
  record(
    "integration_language_ar",
    ar.sent >= 1 && session.locale === "ar-QA" ? "PASS" : "FAIL",
    `locale=${session.locale}`
  );

  const sessions2 = new PrismaWhatsAppSessionStore();
  const again = await sessions2.get(hashed);
  record(
    "integration_session_across_restart",
    again.locale === "ar-QA" && again.screen ? "PASS" : "FAIL",
    `screen=${again.screen}`
  );

  const dup = await run(textPayload("wamid.4b.hi", "hi"));
  record(
    "integration_duplicate_event",
    dup.sent === 0 && dup.skipped >= 1 ? "PASS" : "FAIL",
    `sent=${dup.sent} skipped=${dup.skipped}`
  );

  const mid = "wamid.4b.concurrent";
  const payload = textPayload(mid, "menu");
  const [c1, c2] = await Promise.all([run(payload), run(payload)]);
  record(
    "integration_same_message_concurrency",
    c1.sent + c2.sent <= 1 ? "PASS" : "FAIL",
    `sentTotal=${c1.sent + c2.sent}`
  );

  const [a, b] = await Promise.all([
    run(textPayload("wamid.4b.custA", "hi", RECIPIENT)),
    run(textPayload("wamid.4b.custB", "hi", RECIPIENT_B)),
  ]);
  record(
    "integration_different_customers",
    a.sent + b.sent >= 1 ? "PASS" : "FAIL",
    `a=${a.sent} b=${b.sent}`
  );

  const timeoutFetch = async () => {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  };
  const uncertain = await run(textPayload("wamid.4b.timeout", "hello"), timeoutFetch);
  const receipt = await prisma.whatsAppMessageReceipt.findUnique({
    where: { messageId: "wamid.4b.timeout" },
  });
  record(
    "integration_uncertain_graph",
    uncertain.sent === 0 && receipt?.status === "UNCERTAIN" ? "PASS" : "FAIL",
    `status=${receipt?.status}`
  );

  await prisma.whatsAppMessageReceipt.create({
    data: {
      messageId: "wamid.4b.abandoned",
      customerKey: hashed,
      status: "SENDING",
      attemptCount: 1,
      maxAttempts: 5,
      leaseOwner: "dead",
      leaseExpiresAt: new Date(Date.now() - 1000),
      fenceToken: "dead-fence",
      expiresAt: new Date(Date.now() + 8 * 864e5),
      updatedAt: new Date(),
    },
  });
  const recovered = await recoverAbandonedWhatsAppReceipts();
  const abandoned = await prisma.whatsAppMessageReceipt.findUnique({
    where: { messageId: "wamid.4b.abandoned" },
  });
  record(
    "integration_crash_recovery_sending",
    recovered.uncertain >= 1 && abandoned?.status === "UNCERTAIN" ? "PASS" : "FAIL",
    abandoned?.status ?? ""
  );

  await softDeleteWhatsAppCustomer(hashed);
  const afterDelete = await run(textPayload("wamid.4b.afterdel", "hi"));
  record(
    "integration_deleted_customer_replay",
    afterDelete.sent === 0 ? "PASS" : "FAIL",
    `sent=${afterDelete.sent}`
  );

  const disabled = await processWhatsAppAutomation(textPayload("wamid.4b.off", "hi"), {
    config: { ...config, enabled: false },
    discovery,
    sessions,
    fetchImpl,
    useDatabaseRuntime: true,
    pepper,
  });
  record("integration_disabled_automation", disabled.sent === 0 ? "PASS" : "FAIL");

  const unauth = await run(textPayload("wamid.4b.unauth", "hi", "97459999999"));
  record(
    "integration_unauthorized_recipient",
    unauth.sent === 0 && unauth.skipped >= 1 ? "PASS" : "FAIL"
  );

  const m1 = await run(textPayload("wamid.4b.seq1", "menu", RECIPIENT_B));
  const m2 = await run(interactivePayload("wamid.4b.seq2", navExplore(), "button", RECIPIENT_B));
  record(
    "integration_same_customer_sequential",
    m1.sent + m2.sent >= 1 ? "PASS" : "FAIL",
    `m1=${m1.sent} m2=${m2.sent}`
  );

  let n = 0;
  const flaky = async () => {
    n += 1;
    if (n === 1) {
      return new Response(JSON.stringify({ messages: [{ id: "wamid.ok1" }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { code: 4 } }), { status: 429 });
  };
  const multi = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: BUSINESS_ID,
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              messages: [
                {
                  from: RECIPIENT_B,
                  id: "wamid.4b.multi1",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "text",
                  text: { body: "hi" },
                },
                {
                  from: RECIPIENT_B,
                  id: "wamid.4b.multi2",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  type: "text",
                  text: { body: "hi" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const multiResult = await run(multi, flaky);
  const r1 = await prisma.whatsAppMessageReceipt.findUnique({
    where: { messageId: "wamid.4b.multi1" },
  });
  record(
    "integration_multi_message_partial",
    multiResult.sent >= 1 && r1?.status === "SENT" ? "PASS" : "FAIL",
    `sent=${multiResult.sent} r1=${r1?.status}`
  );

  await prisma.$disconnect();
}

main().catch((error) => {
  record("integration_runner", "FAIL", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
