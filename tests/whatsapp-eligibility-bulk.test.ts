import { describe, expect, it } from "vitest";
import { decideBulkWhatsAppApprove } from "@/lib/whatsapp-eligibility-bulk";

const active = {
  status: "ACTIVE",
  deletedAt: null,
  name: "Premium Dog Food 15kg",
  slug: "premium-dog-food",
  policyBlocked: false,
  reviewStatus: "UNREVIEWED",
  needsReReview: false,
};

describe("WhatsApp bulk catalogue approve", () => {
  it("approves unreviewed active products", () => {
    expect(decideBulkWhatsAppApprove(active)).toBe("approve");
  });

  it("re-approves products whose content hash changed", () => {
    expect(
      decideBulkWhatsAppApprove({
        ...active,
        reviewStatus: "APPROVED",
        needsReReview: true,
      })
    ).toBe("approve");
  });

  it("leaves already approved products unchanged", () => {
    expect(
      decideBulkWhatsAppApprove({
        ...active,
        reviewStatus: "APPROVED",
        needsReReview: false,
      })
    ).toBe("already_approved");
  });

  it("does not approve restricted, policy-blocked, or inactive products", () => {
    expect(
      decideBulkWhatsAppApprove({ ...active, reviewStatus: "RESTRICTED" })
    ).toBe("skip_restricted");
    expect(decideBulkWhatsAppApprove({ ...active, policyBlocked: true })).toBe(
      "skip_policy"
    );
    expect(decideBulkWhatsAppApprove({ ...active, status: "INACTIVE" })).toBe(
      "skip_inactive"
    );
  });
});
