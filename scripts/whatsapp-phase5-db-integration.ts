/**
 * Phase 5+ isolated PostgreSQL integration: cart, checkout, repeat, analytics.
 * Expects DATABASE_URL + WA_BOT_CUSTOMER_PEPPER against disposable loopback DB.
 */
import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaWhatsAppCartStore } from "../src/lib/whatsapp-cloud/cart";
import {
  buildCheckoutIdempotencyKey,
  submitWhatsAppCheckout,
} from "../src/lib/whatsapp-cloud/checkout";
import { computeWhatsAppContentHash } from "../src/lib/whatsapp-cloud/eligibility";
import { handleWhatsAppConversation } from "../src/lib/whatsapp-cloud/handlers";
import { PrismaWhatsAppSessionStore } from "../src/lib/whatsapp-cloud/db-store";
import { rebuildCartFromInquiry } from "../src/lib/whatsapp-cloud/repeat-order";
import { navAddCart, navCheckout, navCheckoutConfirm, navFulfillment, navQty } from "../src/lib/whatsapp-cloud/nav-ids";

const prisma = new PrismaClient();
const results: Array<{ step: string; status: string; detail?: string }> = [];

function record(step: string, status: "PASS" | "FAIL" | "BLOCKED" | "NOT TESTED", detail = "") {
  results.push({ step, status, detail });
  console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ""}`);
}

function customerKey(label: string): string {
  return createHash("sha256").update(`iso:${label}`).digest("hex");
}

async function ensureApprovedProduct(input: {
  id: string;
  environmentId: string;
  productId: string;
  sku: string;
  name: string;
  slug: string;
  shopCategorySlug: string;
  amount: number;
}) {
  await prisma.product.upsert({
    where: { id: input.id },
    create: {
      id: input.id,
      environmentId: input.environmentId,
      productId: input.productId,
      sku: input.sku,
      name: input.name,
      slug: input.slug,
      status: "ACTIVE",
      isVariantPrimary: true,
      shopCategorySlug: input.shopCategorySlug,
    },
    update: {
      name: input.name,
      status: "ACTIVE",
      deletedAt: null,
      shopCategorySlug: input.shopCategorySlug,
    },
  });
  await prisma.price.deleteMany({ where: { productId: input.id } });
  await prisma.price.create({
    data: {
      id: randomUUID(),
      productId: input.id,
      amount: input.amount,
      currency: "QAR",
      type: "REGULAR",
    },
  });
  const hash = computeWhatsAppContentHash({
    name: input.name,
    productId: input.productId,
    sku: input.sku,
    slug: input.slug,
    shopCategorySlug: input.shopCategorySlug,
  });
  await prisma.whatsAppProductEligibility.upsert({
    where: { productId: input.id },
    create: {
      id: randomUUID(),
      productId: input.id,
      status: "APPROVED",
      contentHash: hash,
      reviewedAt: new Date(),
      reviewedBy: "iso-test",
    },
    update: {
      status: "APPROVED",
      contentHash: hash,
      reviewedAt: new Date(),
      reviewedBy: "iso-test",
    },
  });
}

async function main() {
  const identity = await prisma.$queryRawUnsafe<Array<{ addr: string; db: string; usr: string }>>(
    `SELECT inet_server_addr()::text AS addr, current_database() AS db, current_user AS usr`
  );
  const row = identity[0];
  if (!row?.addr?.startsWith("127.0.0.1")) {
    record("iso_identity", "FAIL", JSON.stringify(row));
    process.exit(1);
  }
  record("iso_identity", "PASS", `${row.addr}/${row.db}/${row.usr}`);

  // Ensure environments from phase4b seed or create.
  await prisma.environment.upsert({
    where: { id: "env_paw" },
    create: {
      id: "env_paw",
      name: "PawMart",
      slug: "pawmart",
      status: "ACTIVE",
      sortOrder: 1,
    },
    update: { status: "ACTIVE" },
  });

  await ensureApprovedProduct({
    id: "prod_paw_1",
    environmentId: "env_paw",
    productId: "PM001",
    sku: "PM-SKU-1",
    name: "Iso Dog Food",
    slug: "iso-dog-food",
    shopCategorySlug: "food",
    amount: 25.5,
  });
  await ensureApprovedProduct({
    id: "prod_paw_2",
    environmentId: "env_paw",
    productId: "PM002",
    sku: "PM-SKU-2",
    name: "Iso Cat Treat",
    slug: "iso-cat-treat",
    shopCategorySlug: "food",
    amount: 12.25,
  });

  const carts = new PrismaWhatsAppCartStore();
  const sessions = new PrismaWhatsAppSessionStore();
  const key = customerKey("cart-flow-1");

  await carts.clear(key);

  // Conversation-level cart via handlers
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navAddCart("env_paw", "prod_paw_1") },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navQty(2) },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navAddCart("env_paw", "prod_paw_2") },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navQty(1) },
    sessions,
    carts,
  });

  let snap = await carts.getSnapshot(key);
  record(
    "cart_multi_add",
    snap.itemCount === 3 && snap.lines.length === 2 ? "PASS" : "FAIL",
    `items=${snap.itemCount} lines=${snap.lines.length} subtotal=${snap.subtotalMinor}`
  );

  await carts.setQuantity({ customerKey: key, productId: "prod_paw_2", quantity: 0 });
  snap = await carts.getSnapshot(key);
  record("cart_remove_product", snap.lines.length === 1 ? "PASS" : "FAIL", `lines=${snap.lines.length}`);

  // Checkout
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navCheckout() },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "text", body: "Iso Tester" },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "text", body: "Doha" },
    sessions,
    carts,
  });
  await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navFulfillment("delivery") },
    sessions,
    carts,
  });
  const confirmed = await handleWhatsAppConversation({
    customerKey: key,
    inbound: { type: "button", id: navCheckoutConfirm() },
    sessions,
    carts,
  });
  const inquiryText =
    confirmed.messages[0] && confirmed.messages[0].type === "text"
      ? confirmed.messages[0].text
      : "";
  const inquiries = await prisma.customerInquiry.findMany({
    where: { eventType: "WHATSAPP_CHECKOUT_INQUIRY", sessionId: key.slice(0, 32) },
  });
  record(
    "checkout_creates_inquiry",
    inquiries.length >= 1 && /inquiry|استفسار|reference|المرجع/i.test(inquiryText) ? "PASS" : "FAIL",
    `count=${inquiries.length}`
  );
  record(
    "checkout_not_order_confirmed",
    !/order confirmed|payment received/i.test(inquiryText) ? "PASS" : "FAIL"
  );

  // Duplicate confirmation idempotency
  const idem = buildCheckoutIdempotencyKey(key, "fixed-salt-iso");
  await carts.addProduct({
    customerKey: key,
    product: {
      id: "prod_paw_1",
      environmentId: "env_paw",
      environmentSlug: "pawmart",
      productId: "PM001",
      sku: "PM-SKU-1",
      slug: "iso-dog-food",
      name: "Iso Dog Food",
      displayPrice: 25.5,
      currency: "QAR",
      isInStock: true,
      url: "https://example.test/p",
      whatsappCommerceStatus: "APPROVED",
    },
    quantity: 1,
  });
  const snap2 = await carts.getSnapshot(key);
  const first = await submitWhatsAppCheckout({
    customerKey: key,
    idempotencyKey: idem,
    snapshot: snap2,
    details: { customerName: "Dup Test", fulfillment: "collection" },
    locale: "en",
  });
  const second = await submitWhatsAppCheckout({
    customerKey: key,
    idempotencyKey: idem,
    snapshot: snap2,
    details: { customerName: "Dup Test", fulfillment: "collection" },
    locale: "en",
  });
  record(
    "checkout_idempotent",
    first.ok && second.ok && second.duplicate && first.ok && second.ok && first.inquiryId === second.inquiryId
      ? "PASS"
      : "FAIL",
    JSON.stringify({ first, second })
  );

  // Concurrent confirmations
  const idem2 = buildCheckoutIdempotencyKey(key, "concurrent-salt");
  const snap3 = await carts.getSnapshot(key);
  const [a, b] = await Promise.all([
    submitWhatsAppCheckout({
      customerKey: key,
      idempotencyKey: idem2,
      snapshot: snap3,
      details: { customerName: "Concurrent", fulfillment: "delivery" },
      locale: "en",
    }),
    submitWhatsAppCheckout({
      customerKey: key,
      idempotencyKey: idem2,
      snapshot: snap3,
      details: { customerName: "Concurrent", fulfillment: "delivery" },
      locale: "en",
    }),
  ]);
  const ids = [a, b].filter((r) => r.ok).map((r) => (r.ok ? r.inquiryId : ""));
  record(
    "checkout_concurrent_idempotent",
    ids.length === 2 && ids[0] === ids[1] ? "PASS" : "FAIL",
    JSON.stringify({ a, b })
  );

  // Price change before confirm
  await carts.clear(key);
  await carts.addProduct({
    customerKey: key,
    product: {
      id: "prod_paw_1",
      environmentId: "env_paw",
      environmentSlug: "pawmart",
      productId: "PM001",
      sku: "PM-SKU-1",
      slug: "iso-dog-food",
      name: "Iso Dog Food",
      displayPrice: 25.5,
      currency: "QAR",
      isInStock: true,
      url: "https://example.test/p",
      whatsappCommerceStatus: "APPROVED",
    },
    quantity: 1,
  });
  await prisma.price.updateMany({ where: { productId: "prod_paw_1" }, data: { amount: 30 } });
  const changed = await carts.getSnapshot(key);
  record("cart_price_change_detected", changed.hasPriceChanges ? "PASS" : "FAIL");

  // Restrict product
  await prisma.whatsAppProductEligibility.update({
    where: { productId: "prod_paw_1" },
    data: { status: "RESTRICTED" },
  });
  const restricted = await carts.getSnapshot(key);
  record(
    "cart_restricted_ineligible",
    restricted.hasIneligible || restricted.lines.some((l) => !l.eligible) ? "PASS" : "FAIL"
  );
  // Restore
  await prisma.whatsAppProductEligibility.update({
    where: { productId: "prod_paw_1" },
    data: { status: "APPROVED" },
  });
  await prisma.price.updateMany({ where: { productId: "prod_paw_1" }, data: { amount: 25.5 } });

  // Repeat order rebuild
  const latest = await prisma.customerInquiry.findFirst({
    where: { eventType: "WHATSAPP_CHECKOUT_INQUIRY", sessionId: key.slice(0, 32) },
    orderBy: { createdAt: "desc" },
  });
  if (latest) {
    await ensureApprovedProduct({
      id: "prod_paw_1",
      environmentId: "env_paw",
      productId: "PM001",
      sku: "PM-SKU-1",
      name: "Iso Dog Food",
      slug: "iso-dog-food",
      shopCategorySlug: "food",
      amount: 25.5,
    });
    const rebuilt = await rebuildCartFromInquiry({
      customerKey: key,
      inquiryId: latest.id,
      carts,
    });
    record(
      "repeat_order_rebuild",
      rebuilt.ok && rebuilt.snapshot.itemCount > 0 ? "PASS" : "FAIL",
      JSON.stringify(rebuilt)
    );
  } else {
    record("repeat_order_rebuild", "FAIL", "no inquiry");
  }

  // Customer isolation
  const other = customerKey("other-customer");
  const stolen = latest
    ? await rebuildCartFromInquiry({ customerKey: other, inquiryId: latest.id, carts })
    : { ok: false as const, error: "missing" };
  record("repeat_order_isolation", !stolen.ok ? "PASS" : "FAIL");

  // Cart ownership unique
  const cartCount = await prisma.whatsAppCart.count({ where: { customerKey: key } });
  record("cart_unique_per_customer", cartCount <= 1 ? "PASS" : "FAIL", `count=${cartCount}`);

  // Schema constraints present
  const uniq = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
    `SELECT indexname FROM pg_indexes WHERE schemaname='activity' AND indexname LIKE '%CheckoutAttempt%'`
  );
  record(
    "checkout_unique_index_present",
    uniq.some((i) => /idempotency/i.test(i.indexname)) ? "PASS" : "FAIL",
    uniq.map((i) => i.indexname).join(",")
  );

  record("graph_api", "NOT TESTED", "mocked / not called in this suite");
}

main()
  .catch((error) => {
    record("integration_runner", "FAIL", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    if (results.some((r) => r.status === "FAIL")) process.exitCode = 1;
  });
