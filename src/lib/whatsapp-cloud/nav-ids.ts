/**
 * Deterministic WhatsApp interactive reply IDs.
 * Customer-supplied values are parsed and validated; unknown IDs are ignored.
 */

const ID_SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export type ParsedNavId =
  | { kind: "main" }
  | { kind: "explore" }
  | { kind: "quick_order" }
  | { kind: "more" }
  | { kind: "support" }
  | { kind: "language" }
  | { kind: "set_language"; locale: "en" | "ar-QA" }
  | { kind: "back" }
  | { kind: "next" }
  | { kind: "prev" }
  | { kind: "search" }
  | { kind: "add_cart"; environmentId: string; productId: string }
  | { kind: "qty"; quantity: number }
  | { kind: "view_cart" }
  | { kind: "clear_cart" }
  | { kind: "clear_cart_confirm" }
  | { kind: "checkout" }
  | { kind: "checkout_confirm" }
  | { kind: "checkout_edit_details" }
  | { kind: "checkout_edit_cart" }
  | { kind: "checkout_cancel" }
  | { kind: "fulfillment"; mode: "delivery" | "collection" }
  | { kind: "resume_bot" }
  | { kind: "previous_orders" }
  | { kind: "reorder"; inquiryId: string }
  | { kind: "catalogue"; environmentId: string }
  | { kind: "category"; environmentId: string; shopSlug: string }
  | { kind: "product"; environmentId: string; productId: string }
  | { kind: "page_catalogues"; page: number }
  | { kind: "page_categories"; environmentId: string; page: number }
  | { kind: "page_products"; environmentId: string; shopSlug: string; page: number }
  | { kind: "page_search"; page: number };

export function truncateTitle(value: string, max: number): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function safePart(value: string): string | null {
  const trimmed = value.trim();
  return ID_SAFE.test(trimmed) ? trimmed : null;
}

export function buildNavId(parts: string[]): string {
  return parts.join(":");
}

export function navMain(): string {
  return "m:main";
}
export function navExplore(): string {
  return "m:explore";
}
export function navQuickOrder(): string {
  return "m:quick";
}
export function navMore(): string {
  return "m:more";
}
export function navSupport(): string {
  return "m:support";
}
export function navLanguage(): string {
  return "m:lang";
}
export function navSetLanguage(locale: "en" | "ar-QA"): string {
  return locale === "en" ? "m:lang:en" : "m:lang:ar";
}
export function navBack(): string {
  return "m:back";
}
export function navNext(): string {
  return "m:next";
}
export function navPrev(): string {
  return "m:prev";
}
export function navSearch(): string {
  return "m:search";
}
export function navCatalogue(environmentId: string): string {
  return buildNavId(["c", environmentId]);
}
export function navCategory(environmentId: string, shopSlug: string): string {
  return buildNavId(["s", environmentId, shopSlug]);
}
export function navProduct(environmentId: string, productId: string): string {
  return buildNavId(["p", environmentId, productId]);
}
export function navPageCatalogues(page: number): string {
  return buildNavId(["pg", "cat", String(Math.max(1, page))]);
}
export function navPageCategories(environmentId: string, page: number): string {
  return buildNavId(["pg", "shop", environmentId, String(Math.max(1, page))]);
}
export function navPageProducts(environmentId: string, shopSlug: string, page: number): string {
  return buildNavId(["pg", "prod", environmentId, shopSlug, String(Math.max(1, page))]);
}
export function navPageSearch(page: number): string {
  return buildNavId(["pg", "q", String(Math.max(1, page))]);
}
export function navAddCart(environmentId: string, productId: string): string {
  return buildNavId(["cart", "add", environmentId, productId]);
}
export function navQty(quantity: number): string {
  return buildNavId(["cart", "qty", String(Math.max(1, Math.trunc(quantity)))]);
}
export function navViewCart(): string {
  return "cart:view";
}
export function navClearCart(): string {
  return "cart:clear";
}
export function navClearCartConfirm(): string {
  return "cart:clear:yes";
}
export function navCheckout(): string {
  return "cart:checkout";
}
export function navCheckoutConfirm(): string {
  return "chk:confirm";
}
export function navCheckoutEditDetails(): string {
  return "chk:edit";
}
export function navCheckoutEditCart(): string {
  return "chk:cart";
}
export function navCheckoutCancel(): string {
  return "chk:cancel";
}
export function navFulfillment(mode: "delivery" | "collection"): string {
  return mode === "delivery" ? "chk:ful:del" : "chk:ful:col";
}
export function navResumeBot(): string {
  return "m:resume";
}
export function navPreviousOrders(): string {
  return "m:orders";
}
export function navReorder(inquiryId: string): string {
  return buildNavId(["ord", inquiryId]);
}

/** Legacy Phase 2 button ids still accepted. */
const LEGACY: Record<string, ParsedNavId> = {
  explore_catalogues: { kind: "explore" },
  quick_order: { kind: "quick_order" },
  more_options: { kind: "more" },
};

export function parseNavId(raw: string | null | undefined): ParsedNavId | null {
  if (!raw || typeof raw !== "string") return null;
  const id = raw.trim();
  if (!id || id.length > 200) return null;
  if (LEGACY[id]) return LEGACY[id];

  const parts = id.split(":");
  if (parts[0] === "m") {
    if (parts.length === 2 && parts[1] === "main") return { kind: "main" };
    if (parts.length === 2 && parts[1] === "explore") return { kind: "explore" };
    if (parts.length === 2 && parts[1] === "quick") return { kind: "quick_order" };
    if (parts.length === 2 && parts[1] === "more") return { kind: "more" };
    if (parts.length === 2 && parts[1] === "support") return { kind: "support" };
    if (parts.length === 2 && parts[1] === "lang") return { kind: "language" };
    if (parts.length === 2 && parts[1] === "back") return { kind: "back" };
    if (parts.length === 2 && parts[1] === "next") return { kind: "next" };
    if (parts.length === 2 && parts[1] === "prev") return { kind: "prev" };
    if (parts.length === 2 && parts[1] === "search") return { kind: "search" };
    if (parts.length === 2 && parts[1] === "resume") return { kind: "resume_bot" };
    if (parts.length === 2 && parts[1] === "orders") return { kind: "previous_orders" };
    if (parts.length === 3 && parts[1] === "lang" && parts[2] === "en") {
      return { kind: "set_language", locale: "en" };
    }
    if (parts.length === 3 && parts[1] === "lang" && parts[2] === "ar") {
      return { kind: "set_language", locale: "ar-QA" };
    }
    return null;
  }

  if (parts[0] === "ord" && parts.length === 2) {
    const inquiryId = safePart(parts[1]);
    return inquiryId ? { kind: "reorder", inquiryId } : null;
  }

  if (parts[0] === "cart") {
    if (parts.length === 2 && parts[1] === "view") return { kind: "view_cart" };
    if (parts.length === 2 && parts[1] === "clear") return { kind: "clear_cart" };
    if (parts.length === 3 && parts[1] === "clear" && parts[2] === "yes") {
      return { kind: "clear_cart_confirm" };
    }
    if (parts.length === 2 && parts[1] === "checkout") return { kind: "checkout" };
    if (parts.length === 3 && parts[1] === "qty") {
      const quantity = Number(parts[2]);
      return Number.isInteger(quantity) && quantity >= 1 ? { kind: "qty", quantity } : null;
    }
    if (parts.length === 4 && parts[1] === "add") {
      const environmentId = safePart(parts[2]);
      const productId = safePart(parts[3]);
      return environmentId && productId
        ? { kind: "add_cart", environmentId, productId }
        : null;
    }
    return null;
  }

  if (parts[0] === "chk") {
    if (parts.length === 2 && parts[1] === "confirm") return { kind: "checkout_confirm" };
    if (parts.length === 2 && parts[1] === "edit") return { kind: "checkout_edit_details" };
    if (parts.length === 2 && parts[1] === "cart") return { kind: "checkout_edit_cart" };
    if (parts.length === 2 && parts[1] === "cancel") return { kind: "checkout_cancel" };
    if (parts.length === 3 && parts[1] === "ful" && parts[2] === "del") {
      return { kind: "fulfillment", mode: "delivery" };
    }
    if (parts.length === 3 && parts[1] === "ful" && parts[2] === "col") {
      return { kind: "fulfillment", mode: "collection" };
    }
    return null;
  }

  if (parts[0] === "c" && parts.length === 2) {
    const environmentId = safePart(parts[1]);
    return environmentId ? { kind: "catalogue", environmentId } : null;
  }

  if (parts[0] === "s" && parts.length === 3) {
    const environmentId = safePart(parts[1]);
    const shopSlug = safePart(parts[2]);
    return environmentId && shopSlug
      ? { kind: "category", environmentId, shopSlug }
      : null;
  }

  if (parts[0] === "p" && parts.length === 3) {
    const environmentId = safePart(parts[1]);
    const productId = safePart(parts[2]);
    return environmentId && productId
      ? { kind: "product", environmentId, productId }
      : null;
  }

  if (parts[0] === "pg" && parts[1] === "cat" && parts.length === 3) {
    const page = Number(parts[2]);
    return Number.isInteger(page) && page >= 1 ? { kind: "page_catalogues", page } : null;
  }

  if (parts[0] === "pg" && parts[1] === "shop" && parts.length === 4) {
    const environmentId = safePart(parts[2]);
    const page = Number(parts[3]);
    return environmentId && Number.isInteger(page) && page >= 1
      ? { kind: "page_categories", environmentId, page }
      : null;
  }

  if (parts[0] === "pg" && parts[1] === "prod" && parts.length === 5) {
    const environmentId = safePart(parts[2]);
    const shopSlug = safePart(parts[3]);
    const page = Number(parts[4]);
    return environmentId && shopSlug && Number.isInteger(page) && page >= 1
      ? { kind: "page_products", environmentId, shopSlug, page }
      : null;
  }

  if (parts[0] === "pg" && parts[1] === "q" && parts.length === 3) {
    const page = Number(parts[2]);
    return Number.isInteger(page) && page >= 1 ? { kind: "page_search", page } : null;
  }

  return null;
}
