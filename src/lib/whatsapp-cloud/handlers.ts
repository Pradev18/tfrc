import type { OutboundMessage } from "@/lib/whatsapp-cloud/client";
import {
  beginAddToCart,
  beginCheckout,
  clearCartConfirmed,
  completeAddQuantity,
  confirmCheckout,
  confirmClearCartPrompt,
  handleCheckoutText,
  productDetailWithCartActions,
  setFulfillmentAndConfirm,
  showCart,
} from "@/lib/whatsapp-cloud/cart-flow";
import { getDefaultWhatsAppCartStore, parseTypedQuantity, type WhatsAppCartStore } from "@/lib/whatsapp-cloud/cart";
import { botCopy, type BotLocale } from "@/lib/whatsapp-cloud/copy";
import {
  pageSizeForNav,
  paginateEligible,
  prismaWhatsAppDiscovery,
  type DiscoveryCatalogue,
  type DiscoveryCategory,
  type DiscoveryProduct,
  type WhatsAppDiscoveryPort,
} from "@/lib/whatsapp-cloud/discovery";
import { assertValidOutbound, contentRowBudget } from "@/lib/whatsapp-cloud/limits";
import {
  navBack,
  navCatalogue,
  navCategory,
  navCheckout,
  navExplore,
  navLanguage,
  navMain,
  navMore,
  navNext,
  navPageCatalogues,
  navPageCategories,
  navPageProducts,
  navPageSearch,
  navPrev,
  navPreviousOrders,
  navProduct,
  navQuickOrder,
  navReorder,
  navSearch,
  navSetLanguage,
  navSupport,
  navViewCart,
  parseNavId,
  truncateTitle,
  type ParsedNavId,
} from "@/lib/whatsapp-cloud/nav-ids";
import { isWelcomeGreeting } from "@/lib/whatsapp-cloud/replies";
import {
  getDefaultWhatsAppSessionStore,
  touchSession,
  type WhatsAppBotSession,
  type WhatsAppSessionStore,
} from "@/lib/whatsapp-cloud/session";
import {
  listOwnWhatsAppInquiries,
  rebuildCartFromInquiry,
} from "@/lib/whatsapp-cloud/repeat-order";
import { createSupportRequest, recordAnalyticsEvent, handleMarketingOptOut } from "@/lib/whatsapp-cloud/support";
import { formatMinorQar, toMinorUnits } from "@/lib/whatsapp-cloud/money";

export type InboundKind =
  | { type: "text"; body: string }
  | { type: "button"; id: string }
  | { type: "list"; id: string };

function formatPrice(product: DiscoveryProduct): string {
  return `${product.currency} ${product.displayPrice.toFixed(2)}`;
}

function mainMenu(locale: BotLocale): OutboundMessage {
  const copy = botCopy(locale);
  return assertValidOutbound({
    type: "interactive_buttons",
    body: copy.welcomeBody,
    buttons: [
      { id: navExplore(), title: truncateTitle(copy.btnExplore, 20) },
      { id: navQuickOrder(), title: truncateTitle(copy.btnQuickOrder, 20) },
      { id: navMore(), title: truncateTitle(copy.btnMore, 20) },
    ],
  });
}

function moreMenu(locale: BotLocale): OutboundMessage {
  const copy = botCopy(locale);
  return buildList({
    header: truncateTitle(copy.btnMore, 60),
    body: copy.moreBody,
    button: copy.listButtonOpen,
    rows: [
      { id: navLanguage(), title: copy.btnLanguage },
      { id: navSupport(), title: copy.btnSupport },
      { id: navSearch(), title: copy.btnSearch },
      { id: navPreviousOrders(), title: copy.btnPreviousOrders },
      { id: navViewCart(), title: copy.btnViewCart },
      { id: navMain(), title: copy.rowMenu },
    ],
  });
}

async function previousOrdersList(session: WhatsAppBotSession): Promise<{
  message: OutboundMessage;
  session: WhatsAppBotSession;
}> {
  const copy = botCopy(session.locale);
  const inquiries = await listOwnWhatsAppInquiries(session.customerKey, 5);
  if (inquiries.length === 0) {
    return {
      message: { type: "text", text: copy.previousOrdersEmpty },
      session: touchSession(session, { screen: "more" }),
    };
  }
  const rows = inquiries.map((inquiry) => ({
    id: navReorder(inquiry.id),
    title: inquiry.id.slice(0, 8).toUpperCase(),
    description: `${inquiry.itemCount} items · ${inquiry.createdAt.toISOString().slice(0, 10)}`,
  }));
  return {
    message: buildList({
      header: copy.previousOrdersHeader,
      body: copy.previousOrdersBody,
      button: copy.listButtonOpen,
      rows: [...rows, { id: navMain(), title: copy.rowMenu }],
    }),
    session: touchSession(session, { screen: "more" }),
  };
}

function languageMenu(locale: BotLocale): OutboundMessage {
  const copy = botCopy(locale);
  return assertValidOutbound({
    type: "interactive_buttons",
    body: copy.languageBody,
    buttons: [
      { id: navSetLanguage("en"), title: truncateTitle(copy.btnEnglish, 20) },
      { id: navSetLanguage("ar-QA"), title: truncateTitle(copy.btnArabic, 20) },
      { id: navMain(), title: truncateTitle(copy.rowMenu, 20) },
    ],
  });
}

function humanTakeoverMessage(locale: BotLocale): OutboundMessage {
  return assertValidOutbound({ type: "text", text: botCopy(locale).humanTakeoverActive });
}

function buildList(input: {
  header: string;
  body: string;
  button: string;
  rows: Array<{ id: string; title: string; description?: string }>;
}): OutboundMessage {
  return assertValidOutbound({
    type: "interactive_list",
    header: truncateTitle(input.header, 60),
    body: input.body.slice(0, 1024),
    button: truncateTitle(input.button, 20),
    sections: [
      {
        title: truncateTitle(input.header, 24),
        rows: input.rows.map((row) => ({
          id: row.id,
          title: truncateTitle(row.title, 24),
          description: row.description ? truncateTitle(row.description, 72) : undefined,
        })),
      },
    ],
  });
}

function navRows(input: {
  locale: BotLocale;
  hasNext: boolean;
  hasPrev: boolean;
  nextId?: string;
  prevId?: string;
  includeBack?: boolean;
}): Array<{ id: string; title: string; description?: string }> {
  const copy = botCopy(input.locale);
  const rows: Array<{ id: string; title: string; description?: string }> = [];
  if (input.hasPrev && input.prevId) rows.push({ id: input.prevId, title: copy.rowPrev });
  if (input.hasNext && input.nextId) rows.push({ id: input.nextId, title: copy.rowNext });
  if (input.includeBack !== false) rows.push({ id: navBack(), title: copy.rowBack });
  rows.push({ id: navMain(), title: copy.rowMenu });
  return rows;
}

function resolveInMemoryPage<T>(items: T[], requestedPage: number, includeBack: boolean) {
  const provisionalNext = true;
  const provisionalPrev = requestedPage > 1;
  let pageSize = Math.max(
    1,
    contentRowBudget({
      hasPrev: provisionalPrev,
      hasNext: provisionalNext,
      includeBack,
      includeMenu: true,
    })
  );
  let page = paginateEligible(items, requestedPage, pageSize);
  pageSize = Math.max(
    1,
    contentRowBudget({
      hasPrev: page.hasPrev,
      hasNext: page.hasNext,
      includeBack,
      includeMenu: true,
    })
  );
  page = paginateEligible(items, requestedPage, pageSize);
  return { page, pageSize };
}

async function cataloguesList(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  page: number
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  const copy = botCopy(session.locale);
  const catalogues = await discovery.listCatalogues();
  if (catalogues.length === 0) {
    return {
      message: assertValidOutbound({ type: "text", text: copy.cataloguesEmpty }),
      session: touchSession(session, { screen: "main", page: 1 }),
    };
  }
  const { page: paged } = resolveInMemoryPage(catalogues, page, false);
  const rows = paged.items.map((catalogue) => ({
    id: navCatalogue(catalogue.id),
    title: catalogue.name,
    description: catalogue.tagline || catalogue.description || undefined,
  }));
  const extras = navRows({
    locale: session.locale,
    hasNext: paged.hasNext,
    hasPrev: paged.hasPrev,
    nextId: navPageCatalogues(paged.page + 1),
    prevId: navPageCatalogues(paged.page - 1),
    includeBack: false,
  });
  return {
    message: buildList({
      header: copy.cataloguesHeader,
      body: copy.cataloguesBody,
      button: copy.listButtonOpen,
      rows: [...rows, ...extras],
    }),
    session: touchSession(session, {
      screen: "catalogues",
      page: paged.page,
      environmentId: null,
      environmentSlug: null,
      shopCategorySlug: null,
    }),
  };
}

async function categoriesList(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  catalogue: DiscoveryCatalogue,
  page: number
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  const copy = botCopy(session.locale);
  const categories = await discovery.listCategories(catalogue.slug);
  if (categories.length === 0) {
    return {
      message: assertValidOutbound({ type: "text", text: copy.categoriesEmpty }),
      session: touchSession(session, {
        screen: "catalogues",
        environmentId: catalogue.id,
        environmentSlug: catalogue.slug,
        page: 1,
      }),
    };
  }
  const { page: paged } = resolveInMemoryPage(categories, page, true);
  const rows = paged.items.map((category) => ({
    id: navCategory(catalogue.id, category.slug),
    title: category.name,
    description: copy.productsLabel(category.productCount),
  }));
  const extras = navRows({
    locale: session.locale,
    hasNext: paged.hasNext,
    hasPrev: paged.hasPrev,
    nextId: navPageCategories(catalogue.id, paged.page + 1),
    prevId: navPageCategories(catalogue.id, paged.page - 1),
  });
  return {
    message: buildList({
      header: copy.categoriesHeader,
      body: copy.categoriesBody(catalogue.name),
      button: copy.listButtonOpen,
      rows: [...rows, ...extras],
    }),
    session: touchSession(session, {
      screen: "categories",
      environmentId: catalogue.id,
      environmentSlug: catalogue.slug,
      shopCategorySlug: null,
      page: paged.page,
    }),
  };
}

async function productsList(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  catalogue: DiscoveryCatalogue,
  category: DiscoveryCategory,
  page: number
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  const copy = botCopy(session.locale);
  const provisionalSize = pageSizeForNav({
    hasPrev: page > 1,
    hasNext: true,
    includeBack: true,
    includeMenu: true,
  });
  let result = await discovery.listProducts({
    environmentSlug: catalogue.slug,
    shopCategorySlug: category.slug,
    page,
    pageSize: provisionalSize,
  });
  const finalSize = pageSizeForNav({
    hasPrev: result.hasPrev,
    hasNext: result.hasNext,
    includeBack: true,
    includeMenu: true,
  });
  if (finalSize !== provisionalSize) {
    result = await discovery.listProducts({
      environmentSlug: catalogue.slug,
      shopCategorySlug: category.slug,
      page,
      pageSize: finalSize,
    });
  }
  if (result.items.length === 0) {
    return {
      message: assertValidOutbound({ type: "text", text: copy.productsEmpty }),
      session: touchSession(session, {
        screen: "categories",
        environmentId: catalogue.id,
        environmentSlug: catalogue.slug,
        shopCategorySlug: category.slug,
        page: 1,
      }),
    };
  }
  const rows = result.items.map((product) => ({
    id: navProduct(catalogue.id, product.id),
    title: product.name,
    description: `${product.productId} · ${formatPrice(product)}`,
  }));
  const extras = navRows({
    locale: session.locale,
    hasNext: result.hasNext,
    hasPrev: result.hasPrev,
    nextId: navPageProducts(catalogue.id, category.slug, result.page + 1),
    prevId: navPageProducts(catalogue.id, category.slug, result.page - 1),
  });
  return {
    message: buildList({
      header: copy.productsHeader,
      body: copy.productsBody(category.name),
      button: copy.listButtonOpen,
      rows: [...rows, ...extras],
    }),
    session: touchSession(session, {
      screen: "products",
      environmentId: catalogue.id,
      environmentSlug: catalogue.slug,
      shopCategorySlug: category.slug,
      page: result.page,
    }),
  };
}

async function searchResultsList(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  query: string,
  page: number
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  const copy = botCopy(session.locale);
  const provisionalSize = pageSizeForNav({
    hasPrev: page > 1,
    hasNext: true,
    includeBack: false,
    includeMenu: true,
  });
  let result = await discovery.searchProducts({ query, page, pageSize: provisionalSize });
  const finalSize = pageSizeForNav({
    hasPrev: result.hasPrev,
    hasNext: result.hasNext,
    includeBack: false,
    includeMenu: true,
  });
  if (finalSize !== provisionalSize) {
    result = await discovery.searchProducts({ query, page, pageSize: finalSize });
  }
  if (result.total === 0) {
    return {
      message: assertValidOutbound({ type: "text", text: copy.searchEmpty }),
      session: touchSession(session, {
        screen: "search_prompt",
        searchQuery: query,
        page: 1,
      }),
    };
  }
  const rows = result.items.map((product) => ({
    id: navProduct(product.environmentId, product.id),
    title: product.name,
    description: `${product.productId} · ${formatPrice(product)}`,
  }));
  const extras = navRows({
    locale: session.locale,
    hasNext: result.hasNext,
    hasPrev: result.hasPrev,
    nextId: navPageSearch(result.page + 1),
    prevId: navPageSearch(result.page - 1),
    includeBack: false,
  });
  return {
    message: buildList({
      header: copy.searchResultsHeader,
      body: copy.searchResultsBody(query, result.total),
      button: copy.listButtonOpen,
      rows: [...rows, ...extras],
    }),
    session: touchSession(session, {
      screen: "search_results",
      searchQuery: query,
      page: result.page,
    }),
  };
}

function productDetailMessage(locale: BotLocale, product: DiscoveryProduct): OutboundMessage {
  return productDetailWithCartActions(locale, product);
}

async function resolveBack(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  if (session.screen === "products" && session.environmentId && session.environmentSlug) {
    const catalogue = await discovery.getCatalogueById(session.environmentId);
    if (catalogue) return categoriesList(discovery, session, catalogue, 1);
  }
  if (session.screen === "categories" || session.screen === "products") {
    return cataloguesList(discovery, session, 1);
  }
  if (session.screen === "search_results") {
    return {
      message: { type: "text", text: botCopy(session.locale).searchPrompt },
      session: touchSession(session, { screen: "search_prompt", page: 1 }),
    };
  }
  return {
    message: mainMenu(session.locale),
    session: touchSession(session, { screen: "main", page: 1 }),
  };
}

async function handleParsed(
  discovery: WhatsAppDiscoveryPort,
  session: WhatsAppBotSession,
  parsed: ParsedNavId,
  carts: WhatsAppCartStore = getDefaultWhatsAppCartStore()
): Promise<{ message: OutboundMessage; session: WhatsAppBotSession }> {
  const copy = botCopy(session.locale);

  switch (parsed.kind) {
    case "main":
      return {
        message: mainMenu(session.locale),
        session: touchSession(session, {
          screen: "main",
          page: 1,
          environmentId: null,
          environmentSlug: null,
          shopCategorySlug: null,
          searchQuery: null,
        }),
      };
    case "explore": {
      await recordAnalyticsEvent("catalogue_view", session.customerKey);
      return cataloguesList(discovery, session, 1);
    }
    case "quick_order":
    case "search":
      return {
        message: { type: "text", text: copy.searchPrompt },
        session: touchSession(session, { screen: "search_prompt", page: 1 }),
      };
    case "more":
      return {
        message: moreMenu(session.locale),
        session: touchSession(session, { screen: "more", page: 1 }),
      };
    case "support": {
      await createSupportRequest(session.customerKey, session.locale);
      await recordAnalyticsEvent("support_request", session.customerKey);
      return {
        message: { type: "text", text: botCopy(session.locale).supportCreated },
        session: touchSession(session, { screen: "human_takeover", humanTakeover: true }),
      };
    }
    case "previous_orders":
      return previousOrdersList(session);
    case "reorder": {
      const result = await rebuildCartFromInquiry({
        customerKey: session.customerKey,
        inquiryId: parsed.inquiryId,
        carts,
      });
      if (!result.ok) {
        return {
          message: { type: "text", text: botCopy(session.locale).previousOrdersEmpty },
          session,
        };
      }
      if (result.snapshot.itemCount === 0) {
        return {
          message: { type: "text", text: botCopy(session.locale).reorderNoneEligible },
          session: touchSession(session, { screen: "cart" }),
        };
      }
      await recordAnalyticsEvent("reorder_rebuild", session.customerKey, {
        inquiryId: parsed.inquiryId,
        items: result.snapshot.itemCount,
      });
      return {
        message: assertValidOutbound({
          type: "interactive_buttons",
          body: botCopy(session.locale).reorderAdded(result.snapshot.itemCount),
          buttons: [
            { id: navViewCart(), title: truncateTitle(botCopy(session.locale).btnViewCart, 20) },
            { id: navCheckout(), title: truncateTitle(botCopy(session.locale).btnCheckout, 20) },
            { id: navMain(), title: truncateTitle(botCopy(session.locale).rowMenu, 20) },
          ],
        }),
        session: touchSession(session, { screen: "cart" }),
      };
    }
    case "resume_bot":
      return {
        message: mainMenu(session.locale),
        session: touchSession(session, { screen: "main", humanTakeover: false }),
      };
    case "add_cart":
      return beginAddToCart(discovery, session, parsed.environmentId, parsed.productId);
    case "qty":
      return completeAddQuantity(discovery, session, parsed.quantity, carts);
    case "view_cart":
      return showCart(session, carts);
    case "clear_cart":
      return confirmClearCartPrompt(session);
    case "clear_cart_confirm":
      return clearCartConfirmed(session, carts);
    case "checkout":
      return beginCheckout(session, carts);
    case "fulfillment":
      return setFulfillmentAndConfirm(session, parsed.mode, carts);
    case "checkout_confirm":
      return confirmCheckout(session, carts);
    case "checkout_edit_details":
      return beginCheckout(session, carts);
    case "checkout_edit_cart":
      return showCart(session, carts);
    case "checkout_cancel":
      return {
        message: mainMenu(session.locale),
        session: touchSession(session, {
          screen: "main",
          checkoutName: null,
          checkoutLocality: null,
          checkoutFulfillment: null,
          checkoutIdempotencyKey: null,
        }),
      };
    case "language":
      return {
        message: languageMenu(session.locale),
        session: touchSession(session, { screen: "language" }),
      };
    case "set_language": {
      const next = touchSession(session, { locale: parsed.locale, screen: "main" });
      return { message: mainMenu(next.locale), session: next };
    }
    case "back":
      return resolveBack(discovery, session);
    case "next":
      if (session.screen === "catalogues") return cataloguesList(discovery, session, session.page + 1);
      if (session.screen === "categories" && session.environmentId) {
        const catalogue = await discovery.getCatalogueById(session.environmentId);
        if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
        return categoriesList(discovery, session, catalogue, session.page + 1);
      }
      if (session.screen === "products" && session.environmentId && session.shopCategorySlug) {
        return handleParsed(discovery, session, {
          kind: "page_products",
          environmentId: session.environmentId,
          shopSlug: session.shopCategorySlug,
          page: session.page + 1,
        });
      }
      if (session.screen === "search_results" && session.searchQuery) {
        return searchResultsList(discovery, session, session.searchQuery, session.page + 1);
      }
      return { message: { type: "text", text: copy.invalidSelection }, session };
    case "prev":
      if (session.screen === "catalogues") return cataloguesList(discovery, session, session.page - 1);
      if (session.screen === "categories" && session.environmentId) {
        const catalogue = await discovery.getCatalogueById(session.environmentId);
        if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
        return categoriesList(discovery, session, catalogue, Math.max(1, session.page - 1));
      }
      if (session.screen === "products" && session.environmentId && session.shopCategorySlug) {
        return handleParsed(discovery, session, {
          kind: "page_products",
          environmentId: session.environmentId,
          shopSlug: session.shopCategorySlug,
          page: Math.max(1, session.page - 1),
        });
      }
      if (session.screen === "search_results" && session.searchQuery) {
        return searchResultsList(
          discovery,
          session,
          session.searchQuery,
          Math.max(1, session.page - 1)
        );
      }
      return { message: { type: "text", text: copy.invalidSelection }, session };
    case "page_catalogues":
      return cataloguesList(discovery, session, parsed.page);
    case "page_categories": {
      const catalogue = await discovery.getCatalogueById(parsed.environmentId);
      if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
      return categoriesList(discovery, session, catalogue, parsed.page);
    }
    case "page_products": {
      const catalogue = await discovery.getCatalogueById(parsed.environmentId);
      if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
      const categories = await discovery.listCategories(catalogue.slug);
      const category = categories.find((item) => item.slug === parsed.shopSlug);
      if (!category) return { message: { type: "text", text: copy.categoryMissing }, session };
      return productsList(discovery, session, catalogue, category, parsed.page);
    }
    case "page_search":
      if (!session.searchQuery) {
        return {
          message: { type: "text", text: copy.searchPrompt },
          session: touchSession(session, { screen: "search_prompt" }),
        };
      }
      return searchResultsList(discovery, session, session.searchQuery, parsed.page);
    case "catalogue": {
      const catalogue = await discovery.getCatalogueById(parsed.environmentId);
      if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
      return categoriesList(discovery, session, catalogue, 1);
    }
    case "category": {
      const catalogue = await discovery.getCatalogueById(parsed.environmentId);
      if (!catalogue) return { message: { type: "text", text: copy.catalogueMissing }, session };
      const categories = await discovery.listCategories(catalogue.slug);
      const category = categories.find((item) => item.slug === parsed.shopSlug);
      if (!category) return { message: { type: "text", text: copy.categoryMissing }, session };
      return productsList(discovery, session, catalogue, category, 1);
    }
    case "product": {
      const product = await discovery.getProduct({
        environmentId: parsed.environmentId,
        productId: parsed.productId,
      });
      if (!product) return { message: { type: "text", text: copy.productMissing }, session };
      return {
        message: productDetailMessage(session.locale, product),
        session: touchSession(session, {
          environmentId: product.environmentId,
          environmentSlug: product.environmentSlug,
        }),
      };
    }
    default:
      return { message: { type: "text", text: copy.invalidSelection }, session };
  }
}

export async function handleWhatsAppConversation(input: {
  customerKey: string;
  inbound: InboundKind;
  discovery?: WhatsAppDiscoveryPort;
  sessions?: WhatsAppSessionStore;
  carts?: WhatsAppCartStore;
}): Promise<{ messages: OutboundMessage[]; session: WhatsAppBotSession }> {
  const discovery = input.discovery ?? prismaWhatsAppDiscovery;
  const sessions = input.sessions ?? getDefaultWhatsAppSessionStore();
  const carts = input.carts ?? getDefaultWhatsAppCartStore();
  let session = await sessions.get(input.customerKey);
  const copy = botCopy(session.locale);

  if (input.inbound.type === "text") {
    const body = input.inbound.body.trim();
    if (/^(stop|unsubscribe|إلغاء|وقف)$/i.test(body)) {
      await handleMarketingOptOut(session.customerKey, "chat_stop");
      return { messages: [{ type: "text", text: copy.optOutAck }], session };
    }
    if (isWelcomeGreeting(body) || /^menu$/i.test(body) || /^القائمة$/i.test(body)) {
      const next = touchSession(session, {
        screen: "main",
        page: 1,
        environmentId: null,
        environmentSlug: null,
        shopCategorySlug: null,
        searchQuery: null,
        humanTakeover: false,
      });
      await sessions.save(next);
      return { messages: [mainMenu(next.locale)], session: next };
    }
    if (session.humanTakeover && session.screen === "human_takeover") {
      await recordAnalyticsEvent("human_takeover_message", session.customerKey);
      return { messages: [humanTakeoverMessage(session.locale)], session };
    }
    if (/^back$/i.test(body) || /^رجوع$/i.test(body)) {
      const resolved = await resolveBack(discovery, session);
      await sessions.save(resolved.session);
      return { messages: [resolved.message], session: resolved.session };
    }
    if (/^search$/i.test(body) || /^بحث$/i.test(body)) {
      const next = touchSession(session, { screen: "search_prompt", page: 1 });
      await sessions.save(next);
      return { messages: [{ type: "text", text: copy.searchPrompt }], session: next };
    }
    if (/^(orders|previous|طلباتي|سابق)$/i.test(body)) {
      const inquiries = await listOwnWhatsAppInquiries(session.customerKey, 5);
      if (inquiries.length === 0) {
        const empty =
          session.locale === "ar-QA"
            ? "لا توجد استفسارات واتساب سابقة مرتبطة بهذه المحادثة."
            : "No previous WhatsApp inquiries were found for this conversation.";
        return { messages: [{ type: "text", text: empty }], session };
      }
      const lines = inquiries.map((inquiry, index) => {
        const total =
          inquiry.estimatedTotal != null
            ? formatMinorQar(toMinorUnits(inquiry.estimatedTotal), inquiry.currency)
            : "—";
        return `${index + 1}. ${inquiry.id.slice(0, 8).toUpperCase()} · ${inquiry.itemCount} items · ${total} · ${inquiry.createdAt.toISOString().slice(0, 10)}`;
      });
      const text =
        session.locale === "ar-QA"
          ? ["استفساراتك السابقة (للمراجعة فقط):", "", ...lines, "", "أعد إرسال استفسار جديد عبر السلة بعد التحقق من الأسعار."].join("\n")
          : [
              "Your previous inquiries (review only):",
              "",
              ...lines,
              "",
              "To reorder, add products to a new cart and confirm current prices before submitting.",
            ].join("\n");
      return { messages: [{ type: "text", text }], session };
    }
    if (session.screen === "qty_prompt") {
      const qty = parseTypedQuantity(body);
      if (qty == null) {
        return { messages: [{ type: "text", text: copy.qtyPrompt }], session };
      }
      const resolved = await completeAddQuantity(discovery, session, qty, carts);
      await sessions.save(resolved.session);
      return { messages: [resolved.message], session: resolved.session };
    }
    const checkoutText = await handleCheckoutText(session, body, carts);
    if (checkoutText) {
      await sessions.save(checkoutText.session);
      return { messages: [checkoutText.message], session: checkoutText.session };
    }
    if (session.screen === "search_prompt" || session.screen === "search_results") {
      const resolved = await searchResultsList(discovery, session, body, 1);
      await sessions.save(resolved.session);
      await recordAnalyticsEvent("product_search", session.customerKey, { q: body.slice(0, 80) });
      if (
        resolved.message.type === "text" &&
        (resolved.message.text === copy.searchEmpty ||
          resolved.session.screen === "search_prompt")
      ) {
        await recordAnalyticsEvent("product_search_empty", session.customerKey);
      }
      return { messages: [resolved.message], session: resolved.session };
    }
    // Unrecognized free text outside search: gentle nudge to menu.
    return {
      messages: [
        {
          type: "text",
          text:
            session.locale === "ar-QA"
              ? "أرسل Menu للقائمة، أو Search للبحث عن منتج."
              : "Send Menu for the main menu, or Search to find a product.",
        },
      ],
      session,
    };
  }

  if (session.humanTakeover && session.screen === "human_takeover") {
    const parsedTakeover = parseNavId(input.inbound.id);
    if (parsedTakeover?.kind === "resume_bot" || parsedTakeover?.kind === "main") {
      const resolved = await handleParsed(discovery, session, parsedTakeover, carts);
      await sessions.save(resolved.session);
      return { messages: [resolved.message], session: resolved.session };
    }
    return { messages: [humanTakeoverMessage(session.locale)], session };
  }

  const id = input.inbound.id;
  const parsed = parseNavId(id);
  if (!parsed) {
    return { messages: [{ type: "text", text: copy.invalidSelection }], session };
  }
  const resolved = await handleParsed(discovery, session, parsed, carts);
  await sessions.save(resolved.session);
  return { messages: [resolved.message], session: resolved.session };
}

export { mainMenu as buildMainMenuMessage };
