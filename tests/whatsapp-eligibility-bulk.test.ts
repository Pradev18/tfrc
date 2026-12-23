import { describe, expect, it } from "vitest";
import {
  catalogueHasWhatsAppAutoApprove,
  decideBulkWhatsAppApprove,
  withWhatsAppAutoApprove,
} from "@/lib/whatsapp-eligibility-bulk";

describe("WhatsApp bulk catalogue approve", () => {
  it("approves unreviewed products", () => {
    expect(
      decideBulkWhatsAppApprove({
        deletedAt: null,
        reviewStatus: "UNREVIEWED",
        needsReReview: false,
      })
    ).toBe("approve");
  });

  it("approves restricted products so the catalogue selection is complete", () => {
    expect(
      decideBulkWhatsAppApprove({
        deletedAt: null,
        reviewStatus: "RESTRICTED",
        needsReReview: false,
      })
    ).toBe("approve");
  });

  it("re-approves products whose content hash changed", () => {
    expect(
      decideBulkWhatsAppApprove({
        deletedAt: null,
        reviewStatus: "APPROVED",
        needsReReview: true,
      })
    ).toBe("approve");
  });

  it("leaves already approved products unchanged", () => {
    expect(
      decideBulkWhatsAppApprove({
        deletedAt: null,
        reviewStatus: "APPROVED",
        needsReReview: false,
      })
    ).toBe("already_approved");
  });

  it("skips deleted products", () => {
    expect(
      decideBulkWhatsAppApprove({
        deletedAt: new Date(),
        reviewStatus: "UNREVIEWED",
        needsReReview: false,
      })
    ).toBe("skip_missing");
  });

  it("stores catalogue auto-approve on later imports", () => {
    const settings = withWhatsAppAutoApprove('{"heroHeadline":"Tea"}', true);
    expect(catalogueHasWhatsAppAutoApprove(settings)).toBe(true);
    expect(JSON.parse(settings).heroHeadline).toBe("Tea");
  });
});
