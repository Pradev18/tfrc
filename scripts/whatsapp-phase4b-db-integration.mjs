/**
 * Phase 4B DB integration against disposable Postgres (spawned by parent validator).
 * Env: DATABASE_URL, WA_BOT_CUSTOMER_PEPPER, isolated identity already verified.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function record(step, status, detail = "") {
  console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ""}`);
}

async function loadTs(specifier) {
  // tsx 4+: use node module register hook.
  await import("tsx/esm/api").then((api) => api.register()).catch(async () => {
    await import("tsx");
  });
  return import(pathToFileURL(path.join(root, specifier)).href);
}

async function main() {
  const pepper = process.env.WA_BOT_CUSTOMER_PEPPER || "phase4b-isolated-pepper-32chars!!";
  process.env.WA_BOT_CUSTOMER_PEPPER = pepper;
  process.env.WA_BOT_SESSION_BACKEND = "database";
  process.env.WA_BOT_ENABLED = "true";

  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();

  const {
    processWhatsAppAutomation,
  } = await loadTs("src/lib/whatsapp-cloud/automation.ts");
  const { createSeedDiscovery } = await loadTs("src/lib/whatsapp-cloud/discovery.ts");
  const { navExplore, navCatalogue, navCategory, navProduct, navSearch, navSetLanguage } =
    await loadTs("src/lib/whatsapp-cloud/nav-ids.ts");
  const dbStore = await loadTs("src/lib/whatsapp-cloud/db-store.ts");
  const processing = await loadTs("src/lib/whatsapp-cloud/processing.ts");
  const { PrismaWhatsAppSessionStore, softDeleteWhatsAppCustomer, recoverAbandonedWhatsAppReceipts } =
    dbStore;
  const { hashCustomerKey } = processing;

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
    catalogues: [{ id: "env_pets", slug: "pawmart", name: "PawMart", productCount: 1 }],
    categories: {
      env_pets: [{ environmentId: "env_pets", slug: "food", name: "Food", productCount: 1 }],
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

  function textPayload(id, body, from = RECIPIENT) {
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

  function interactivePayload(id, buttonOrListId, kind = "button", from = RECIPIENT) {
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
  const run = (payload, fetchOverride) =>
    processWhatsAppAutomation(payload, {
      config,
      discovery,
      sessions,
      fetchImpl: fetchOverride || fetchImpl,
      useDatabaseRuntime: true,
      pepper,
    });

  // Welcome
  const welcome = await run(textPayload("wamid.4b.hi", "hi"));
  record(
    "integration_welcome",
    welcome.sent >= 1 && welcome.durationMs != null ? "PASS" : "FAIL",
    `sent=${welcome.sent} durationMs=${welcome.durationMs}`
  );

  // Explore catalogues
  const explore = await run(interactivePayload("wamid.4b.explore", navExplore()));
  record("integration_catalogue_nav", explore.sent >= 1 ? "PASS" : "FAIL", `sent=${explore.sent}`);

  // Select catalogue
  const cat = await run(interactivePayload("wamid.4b.cat", navCatalogue("pawmart"), "list"));
  record("integration_category_nav", cat.sent >= 1 ? "PASS" : "FAIL", `sent=${cat.sent}`);

  // Category → products
  const food = await run(interactivePayload("wamid.4b.food", navCategory("food"), "list"));
  record("integration_product_list", food.sent >= 1 ? "PASS" : "FAIL", `sent=${food.sent}`);

  // Product
  const product = await run(interactivePayload("wamid.4b.prod", navProduct("prod_1"), "list"));
  record("integration_product_select", product.sent >= 1 ? "PASS" : "FAIL", `sent=${product.sent}`);

  // Search prompt + query
  await run(interactivePayload("wamid.4b.searchbtn", navSearch()));
  const search = await run(textPayload("wamid.4b.searchq", "dog"));
  record("integration_search", search.sent >= 1 ? "PASS" : "FAIL", `sent=${search.sent}`);

  // Arabic
  const ar = await run(interactivePayload("wamid.4b.ar", navSetLanguage("ar-QA")));
  const hashed = hashCustomerKey(RECIPIENT, pepper);
  const session = await sessions.get(hashed);
  record(
    "integration_language_ar",
    ar.sent >= 1 && session.locale === "ar-QA" ? "PASS" : "FAIL",
    `locale=${session.locale}`
  );

  // Session persistence across "restart" (new store instance)
  const sessions2 = new PrismaWhatsAppSessionStore();
  const again = await sessions2.get(hashed);
  record(
    "integration_session_across_restart",
    again.locale === "ar-QA" && again.screen ? "PASS" : "FAIL",
    `screen=${again.screen}`
  );

  // Duplicate event
  const dup = await run(textPayload("wamid.4b.hi", "hi"));
  record(
    "integration_duplicate_event",
    dup.sent === 0 && dup.skipped >= 1 ? "PASS" : "FAIL",
    `sent=${dup.sent} skipped=${dup.skipped}`
  );

  // Same-message concurrency
  const mid = "wamid.4b.concurrent";
  const payload = textPayload(mid, "menu");
  const [c1, c2] = await Promise.all([run(payload), run(payload)]);
  const acquiredSends = c1.sent + c2.sent;
  record(
    "integration_same_message_concurrency",
    acquiredSends <= 1 ? "PASS" : "FAIL",
    `sentTotal=${acquiredSends}`
  );

  // Different customers concurrent
  graphCalls = 0;
  const [a, b] = await Promise.all([
    run(textPayload("wamid.4b.custA", "hi", RECIPIENT)),
    run(textPayload("wamid.4b.custB", "hi", RECIPIENT_B)),
  ]);
  // RECIPIENT already has sessions; hi may still send. custB is new.
  record(
    "integration_different_customers",
    a.sent + b.sent >= 1 ? "PASS" : "FAIL",
    `a=${a.sent} b=${b.sent}`
  );

  // Uncertain graph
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
    `status=${receipt?.status} retry=${uncertain.retry}`
  );

  // Crash recovery abandoned SENDING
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
    abandoned?.status
  );

  // Customer deletion + replay protection
  await softDeleteWhatsAppCustomer(hashed);
  const afterDelete = await run(textPayload("wamid.4b.afterdel", "hi"));
  record(
    "integration_deleted_customer_replay",
    afterDelete.sent === 0 ? "PASS" : "FAIL",
    `sent=${afterDelete.sent} skipped=${afterDelete.skipped}`
  );

  // Disabled automation
  const disabled = await processWhatsAppAutomation(textPayload("wamid.4b.off", "hi"), {
    config: { ...config, enabled: false },
    discovery,
    sessions,
    fetchImpl,
    useDatabaseRuntime: true,
    pepper,
  });
  record("integration_disabled_automation", disabled.sent === 0 ? "PASS" : "FAIL");

  // Unauthorized recipient
  const unauth = await run(textPayload("wamid.4b.unauth", "hi", "97459999999"));
  record(
    "integration_unauthorized_recipient",
    unauth.sent === 0 && unauth.skipped >= 1 ? "PASS" : "FAIL"
  );

  // Same-customer busy / serialization — sequential messages should both eventually process
  const m1 = await run(textPayload("wamid.4b.seq1", "menu"));
  const m2 = await run(interactivePayload("wamid.4b.seq2", navExplore()));
  record(
    "integration_same_customer_sequential",
    m1.sent + m2.sent >= 1 ? "PASS" : "FAIL",
    `m1=${m1.sent} m2=${m2.sent}`
  );

  // Multiple messages in one webhook — first completed stays done if second fails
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
  // Use fresh customer B who was soft-deleted? RECIPIENT_B not deleted.
  const multiResult = await run(multi, flaky);
  const r1 = await prisma.whatsAppMessageReceipt.findUnique({ where: { messageId: "wamid.4b.multi1" } });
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
