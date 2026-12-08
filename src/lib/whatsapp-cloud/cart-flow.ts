import type { OutboundMessage } from "@/lib/whatsapp-cloud/client";
import {
  formatCartSummary,
  getDefaultWhatsAppCartStore,
  parseTypedQuantity,
  type WhatsAppCartStore,
} from "@/lib/whatsapp-cloud/cart";
import {
  buildCheckoutIdempotencyKey,
  submitWhatsAppCheckout,
  submitWhatsAppCheckoutMemory,
  type CheckoutDetails,
} from "@/lib/whatsapp-cloud/checkout";
import { botCopy, type BotLocale } from "@/lib/whatsapp-cloud/copy";
import type { DiscoveryProduct, WhatsAppDiscoveryPort } from "@/lib/whatsapp-cloud/discovery";
import { assertValidOutbound } from "@/lib/whatsapp-cloud/limits";
import {
  navAddCart,
  navCheckout,
  navCheckoutCancel,
  navCheckoutConfirm,
  navCheckoutEditCart,
  navCheckoutEditDetails,
  navClearCart,
  navClearCartConfirm,
  navExplore,
  navFulfillment,
  navMain,
  navQty,
  navViewCart,
  truncateTitle,
} from "@/lib/whatsapp-cloud/nav-ids";
import { touchSession, type WhatsAppBotSession } from "@/lib/whatsapp-cloud/session";
import { recordAnalyticsEvent } from "@/lib/whatsapp-cloud/support";
import { randomUUID } from "node:crypto";

export type FlowResult = { message: OutboundMessage; session: WhatsAppBotSession };

const memoryCheckoutKeys = new Map<string, string>();

function pendingKey(productId: string): string {
  return `wa:pending:${productId}`;
}

export function readPendingProductId(session: WhatsAppBotSession): string | null {
  const q = session.searchQuery;
  if (!q?.startsWith("wa:pending:")) return null;
  return q.slice("wa:pending:".length) || null;
}

export function productDetailWithCartActions(
  locale: BotLocale,
  product: DiscoveryProduct
): OutboundMessage {
  const copy = botCopy(locale);
  return assertValidOutbound({
    type: "interactive_buttons",
    body: copy.productDetail({
      name: product.name,
      code: product.productId,
      price: `${product.currency} ${product.displayPrice.toFixed(2)}`,
      availability:
        product.isInStock === true
          ? copy.inStock
          : product.isInStock === false
            ? copy.outOfStock
            : copy.outOfStock,
      url: product.url,
    }),
    buttons: [
      {
        id: navAddCart(product.environmentId, product.id),
        title: truncateTitle(copy.btnAddCart, 20),
      },
      { id: navViewCart(), title: truncateTitle(copy.btnViewCart, 20) },
      { id: navMain(), title: truncateTitle(copy.rowMenu, 20) },
    ],
  });
}

export async function beginAddToCart(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  environmentId: string,
  productId: string
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const product = await discovery.getProduct({ environmentId, productId });
  if (!product) {
    return {
      message: { type: "text", text: copy.productMissing },
      session,
    };
  }
  return {
    message: assertValidOutbound({
      type: "interactive_buttons",
      body: `${product.name}\n\n${copy.qtyPrompt}`,
      buttons: [
        { id: navQty(1), title: truncateTitle(copy.btnQty1, 20) },
        { id: navQty(5), title: truncateTitle(copy.btnQty5, 20) },
        { id: navQty(10), title: truncateTitle(copy.btnQty10, 20) },
      ],
    }),
    session: touchSession(session, {
      screen: "qty_prompt",
      environmentId: product.environmentId,
      environmentSlug: product.environmentSlug,
      searchQuery: pendingKey(product.id),
    }),
  };
}

export async function completeAddQuantity(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  quantity: number,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const productId = readPendingProductId(session);
  if (!productId || !session.environmentId) {
    return { message: { type: "text", text: copy.invalidSelection }, session };
  }
  const product = await discovery.getProduct({
    environmentId: session.environmentId,
    productId,
  });
  if (!product) {
    return {
      message: { type: "text", text: copy.productMissing },
      session: touchSession(session, { screen: "main", searchQuery: null }),
    };
  }
  await carts.addProduct({
    customerKey: session.customerKey,
    product,
    quantity,
  });
  await recordAnalyticsEvent("cart_add", session.customerKey, {
    productId: product.productId,
    quantity,
  });
  return {
    message: assertValidOutbound({
      type: "interactive_buttons",
      body: copy.addedToCart(product.name, quantity),
      buttons: [
        { id: navExplore(), title: truncateTitle(copy.btnExplore, 20) },
        { id: navViewCart(), title: truncateTitle(copy.btnViewCart, 20) },
        { id: navCheckout(), title: truncateTitle(copy.btnCheckout, 20) },
      ],
    }),
    session: touchSession(session, { screen: "cart", searchQuery: null }),
  };
}

export async function showCart(
  session: WhatsAppBotSession,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const snapshot = await carts.getSnapshot(session.customerKey);
  if (snapshot.lines.length === 0) {
    return {
      message: assertValidOutbound({
        type: "interactive_buttons",
        body: copy.cartEmpty,
        buttons: [
          { id: navExplore(), title: truncateTitle(copy.btnExplore, 20) },
          { id: navMain(), title: truncateTitle(copy.rowMenu, 20) },
        ],
      }),
      session: touchSession(session, { screen: "cart" }),
    };
  }
  const body = formatCartSummary(snapshot, session.locale === "ar-QA" ? "ar-QA" : "en");
  return {
    message: assertValidOutbound({
      type: "interactive_buttons",
      body,
      buttons: [
        { id: navCheckout(), title: truncateTitle(copy.btnCheckout, 20) },
        { id: navClearCart(), title: truncateTitle(copy.btnClearCart, 20) },
        { id: navExplore(), title: truncateTitle(copy.btnExplore, 20) },
      ],
    }),
    session: touchSession(session, { screen: "cart" }),
  };
}

export async function confirmClearCartPrompt(session: WhatsAppBotSession): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  return {
    message: assertValidOutbound({
      type: "interactive_buttons",
      body: copy.clearCartConfirm,
      buttons: [
        { id: navClearCartConfirm(), title: truncateTitle(copy.btnConfirmClear, 20) },
        { id: navViewCart(), title: truncateTitle(copy.btnKeepCart, 20) },
        { id: navMain(), title: truncateTitle(copy.rowMenu, 20) },
      ],
    }),
    session,
  };
}

export async function clearCartConfirmed(
  session: WhatsAppBotSession,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  await carts.clear(session.customerKey);
  return showCart(session, carts);
}

export async function beginCheckout(
  session: WhatsAppBotSession,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const snapshot = await carts.getSnapshot(session.customerKey);
  if (snapshot.lines.length === 0) return showCart(session, carts);
  if (snapshot.hasIneligible) {
    return { message: { type: "text", text: copy.checkoutIneligible }, session };
  }
  if (snapshot.hasPriceChanges) {
    return { message: { type: "text", text: copy.checkoutPriceChanged }, session };
  }
  await recordAnalyticsEvent("checkout_start", session.customerKey);
  return {
    message: { type: "text", text: copy.checkoutNamePrompt },
    session: touchSession(session, {
      screen: "checkout_name",
      checkoutIdempotencyKey: buildCheckoutIdempotencyKey(session.customerKey, randomUUID()),
    }),
  };
}

export async function handleCheckoutText(
  session: WhatsAppBotSession,
  text: string,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult | null> {
  const copy = botCopy(session.locale);
  if (session.screen === "qty_prompt") {
    const qty = parseTypedQuantity(text);
    if (qty == null) {
      return {
        message: { type: "text", text: copy.qtyPrompt },
        session,
      };
    }
    // Caller must pass discovery — return null marker handled in handlers
    return null;
  }
  if (session.screen === "checkout_name") {
    const name = text.trim().slice(0, 120);
    if (name.length < 2) {
      return { message: { type: "text", text: copy.checkoutNamePrompt }, session };
    }
    return {
      message: { type: "text", text: copy.checkoutLocalityPrompt },
      session: touchSession(session, { screen: "checkout_locality", checkoutName: name }),
    };
  }
  if (session.screen === "checkout_locality") {
    const locality = text.trim().slice(0, 120);
    const fulfillment =
      /^(collection|collect|استلام)$/i.test(locality) ? "collection" : "unspecified";
    return {
      message: assertValidOutbound({
        type: "interactive_buttons",
        body: copy.checkoutFulfillmentPrompt,
        buttons: [
          { id: navFulfillment("delivery"), title: truncateTitle(copy.btnDelivery, 20) },
          { id: navFulfillment("collection"), title: truncateTitle(copy.btnCollection, 20) },
          { id: navCheckoutCancel(), title: truncateTitle(copy.btnCancelCheckout, 20) },
        ],
      }),
      session: touchSession(session, {
        screen: "checkout_fulfillment",
        checkoutLocality: fulfillment === "collection" ? null : locality,
        checkoutFulfillment: fulfillment,
      }),
    };
  }
  return null;
}

export async function setFulfillmentAndConfirm(
  session: WhatsAppBotSession,
  mode: "delivery" | "collection",
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const snapshot = await carts.getSnapshot(session.customerKey);
  const detailsSummary = [
    `Name: ${session.checkoutName ?? "-"}`,
    session.checkoutLocality ? `Locality: ${session.checkoutLocality}` : null,
    `Fulfillment: ${mode}`,
    "",
    formatCartSummary(snapshot, session.locale === "ar-QA" ? "ar-QA" : "en"),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    message: assertValidOutbound({
      type: "interactive_buttons",
      body: copy.checkoutConfirmBody(detailsSummary),
      buttons: [
        { id: navCheckoutConfirm(), title: truncateTitle(copy.btnConfirmInquiry, 20) },
        { id: navCheckoutEditDetails(), title: truncateTitle(copy.btnEditDetails, 20) },
        { id: navCheckoutEditCart(), title: truncateTitle(copy.btnEditCart, 20) },
      ],
    }),
    session: touchSession(session, {
      screen: "checkout_confirm",
      checkoutFulfillment: mode,
    }),
  };
}

export async function confirmCheckout(
  session: WhatsAppBotSession,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<FlowResult> {
  const copy = botCopy(session.locale);
  const snapshot = await carts.getSnapshot(session.customerKey);
  if (snapshot.lines.length === 0) {
    return showCart(session, carts);
  }
  if (snapshot.hasPriceChanges) {
    return { message: { type: "text", text: copy.checkoutPriceChanged }, session };
  }
  if (snapshot.hasIneligible || snapshot.lines.every((line) => !line.eligible)) {
    return { message: { type: "text", text: copy.checkoutIneligible }, session };
  }
  const details: CheckoutDetails = {
    customerName: session.checkoutName?.trim() || "WhatsApp customer",
    locality: session.checkoutLocality,
    fulfillment: session.checkoutFulfillment ?? "unspecified",
  };
  const key =
    session.checkoutIdempotencyKey ||
    buildCheckoutIdempotencyKey(session.customerKey, randomUUID());

  const backend = process.env.WA_BOT_SESSION_BACKEND?.trim().toLowerCase();
  const useDb = backend === "database" || backend === "db" || backend === "prisma";
  const result = useDb
    ? await submitWhatsAppCheckout({
        customerKey: session.customerKey,
        idempotencyKey: key,
        snapshot,
        details,
        locale: session.locale,
      })
    : await submitWhatsAppCheckoutMemory({
        idempotencyKey: key,
        snapshot,
        details,
        completedKeys: memoryCheckoutKeys,
      });

  if (!result.ok) {
    if (result.error === "price_changed") {
      return { message: { type: "text", text: copy.checkoutPriceChanged }, session };
    }
    if (result.error === "ineligible_items" || result.error === "empty_cart") {
      return { message: { type: "text", text: copy.checkoutIneligible }, session };
    }
    return {
      message: {
        type: "text",
        text:
          session.locale === "ar-QA"
            ? "تعذر إرسال الاستفسار. حاول مرة أخرى أو تواصل مع الدعم."
            : "Could not submit the inquiry. Please try again or contact support.",
      },
      session,
    };
  }

  if (!result.duplicate) {
    await carts.clear(session.customerKey);
  }

  return {
    message: { type: "text", text: copy.checkoutSubmitted(result.reference) },
    session: touchSession(session, {
      screen: "main",
      checkoutName: null,
      checkoutLocality: null,
      checkoutFulfillment: null,
      checkoutIdempotencyKey: null,
      searchQuery: null,
    }),
  };
}
