import { describe, expect, it } from "vitest";
import {
  computeWhatsAppContentHash,
  evaluateWhatsAppProductEligibility,
  matchesRestrictedCommercePolicy,
  needsWhatsAppReReview,
  normalizeWhatsAppCommerceStatus,
} from "@/lib/whatsapp-cloud/eligibility";

const base = {
  name: "Premium Dog Food 15kg",
  slug: "premium-dog-food-110005860",
  productId: "110005860",
  sku: "DOG-FOOD-1",
  status: "ACTIVE",
  deletedAt: null as Date | null,
  brandName: "Acme",
  categoryName: "Pet Food",
};

describe("WhatsApp eligibility admin rules", () => {
  it("treats missing review as UNREVIEWED", () => {
    expect(normalizeWhatsAppCommerceStatus(undefined)).toBe("UNREVIEWED");
    expect(normalizeWhatsAppCommerceStatus("weird")).toBe("UNREVIEWED");
  });

  it("never exposes unreviewed or restricted products", () => {
    expect(
      evaluateWhatsAppProductEligibility({
        ...base,
        whatsappCommerceStatus: "UNREVIEWED",
      }).eligible
    ).toBe(false);
    expect(
      evaluateWhatsAppProductEligibility({
        ...base,
        whatsappCommerceStatus: "RESTRICTED",
      }).reason
    ).toBe("restricted_review");
  });

  it("blocks policy-restricted catalogue text even when APPROVED", () => {
    expect(matchesRestrictedCommercePolicy("Tactical Rifle Cleaning Kit")).toBe(true);
    expect(
      evaluateWhatsAppProductEligibility({
        ...base,
        name: "Tactical Rifle Cleaning Kit",
        whatsappCommerceStatus: "APPROVED",
      }).reason
    ).toBe("restricted_policy");
  });

  it("computes stable content hashes and detects re-review", () => {
    const hashA = computeWhatsAppContentHash(base);
    const hashB = computeWhatsAppContentHash({ ...base, name: "Premium Dog Food 16kg" });
    expect(hashA).not.toBe(hashB);
    expect(
      needsWhatsAppReReview({
        status: "APPROVED",
        storedHash: hashA,
        currentHash: hashB,
      })
    ).toBe(true);
    expect(
      needsWhatsAppReReview({
        status: "APPROVED",
        storedHash: hashA,
        currentHash: hashA,
      })
    ).toBe(false);
  });

  it("withholds APPROVED products when stored content hash mismatches", () => {
    const stored = computeWhatsAppContentHash(base);
    const result = evaluateWhatsAppProductEligibility({
      ...base,
      name: "Premium Dog Food 16kg",
      whatsappCommerceStatus: "APPROVED",
      storedContentHash: stored,
    });
    expect(result.eligible).toBe(false);
    expect(result.reason).toBe("needs_rereview");
  });

  it("allows APPROVED products with matching content hash", () => {
    const stored = computeWhatsAppContentHash(base);
    const result = evaluateWhatsAppProductEligibility({
      ...base,
      whatsappCommerceStatus: "APPROVED",
      storedContentHash: stored,
    });
    expect(result).toEqual({ eligible: true, reason: "ok" });
  });

  it("keeps seed-style eligibility checks working without hash enforcement", () => {
    expect(
      evaluateWhatsAppProductEligibility({
        ...base,
        whatsappCommerceStatus: "APPROVED",
      }).eligible
    ).toBe(true);
  });
});
