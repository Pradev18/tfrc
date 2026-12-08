import { describe, expect, it } from "vitest";
import { handleWhatsAppConversation } from "@/lib/whatsapp-cloud/handlers";
import { MemoryWhatsAppSessionStore } from "@/lib/whatsapp-cloud/session";
import { MemoryWhatsAppCartStore } from "@/lib/whatsapp-cloud/cart";
import { createSeedDiscovery } from "@/lib/whatsapp-cloud/discovery";
import { navMore, navPreviousOrders, parseNavId } from "@/lib/whatsapp-cloud/nav-ids";

describe("Repeat order navigation", () => {
  it("parses previous orders and reorder nav ids", () => {
    expect(parseNavId(navPreviousOrders())).toEqual({ kind: "previous_orders" });
    expect(parseNavId("ord:clxyz123abc")).toEqual({ kind: "reorder", inquiryId: "clxyz123abc" });
  });

  it("exposes previous inquiries from More Options list", async () => {
    const sessions = new MemoryWhatsAppSessionStore();
    const carts = new MemoryWhatsAppCartStore();
    const discovery = createSeedDiscovery({
      catalogues: [],
      categories: {},
      products: [],
    });
    const more = await handleWhatsAppConversation({
      customerKey: "repeat_nav_1",
      inbound: { type: "button", id: navMore() },
      discovery,
      sessions,
      carts,
    });
    expect(more.messages[0]?.type).toBe("interactive_list");
    if (more.messages[0]?.type === "interactive_list") {
      const ids = more.messages[0].sections[0]?.rows.map((row) => row.id) ?? [];
      expect(ids).toContain(navPreviousOrders());
    }
  });
});
