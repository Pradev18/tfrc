import { describe, expect, it } from "vitest";
import {
  normalizeWhatsAppSearchQuery,
  rankWhatsAppSearchHit,
  sortWhatsAppSearchHits,
  splitSearchTokens,
} from "@/lib/whatsapp-cloud/search";

describe("WhatsApp search helpers", () => {
  it("normalizes whitespace and strips Arabic diacritics", () => {
    expect(normalizeWhatsAppSearchQuery("  dog   food  ")).toBe("dog food");
    expect(normalizeWhatsAppSearchQuery("مَاء")).toBe("ماء");
  });

  it("splits multi-word queries", () => {
    expect(splitSearchTokens("claw hammer 16oz")).toEqual(["claw", "hammer", "16oz"]);
  });

  it("ranks exact item code and SKU highest", () => {
    const products = [
      { productId: "110005860", sku: "DOG-FOOD-1", name: "Premium Dog Food" },
      { productId: "999", sku: "110005860", name: "Other" },
      { productId: "111", sku: "X", name: "110005860 snack" },
    ];
    const ranked = sortWhatsAppSearchHits("110005860", products);
    expect(ranked[0]?.productId).toBe("110005860");
    expect(rankWhatsAppSearchHit("DOG-FOOD-1", products[0]!)).toBe(1);
  });
});
