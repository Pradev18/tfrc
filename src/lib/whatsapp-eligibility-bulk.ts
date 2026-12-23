import {
  normalizeWhatsAppCommerceStatus,
  type WhatsAppCommerceStatus,
} from "@/lib/whatsapp-cloud/eligibility";

export const WHATSAPP_BULK_APPROVE_BATCH = 250;
export const WHATSAPP_BULK_APPROVE_BUDGET_MS = 20_000;
export const WHATSAPP_AUTO_APPROVE_SETTING = "whatsappAutoApprove";
export const WHATSAPP_AUTO_APPROVE_ALL_ACTION = "WHATSAPP_ELIGIBILITY_AUTO_APPROVE_ALL";

export type BulkApproveDecision = "approve" | "already_approved" | "skip_missing";

/**
 * Catalogue and all-catalogue approve covers every live product.
 * WhatsApp exposure still applies the existing inactive and policy gates.
 */
export function decideBulkWhatsAppApprove(input: {
  deletedAt?: Date | string | null;
  reviewStatus?: string | null;
  needsReReview: boolean;
}): BulkApproveDecision {
  if (input.deletedAt) return "skip_missing";

  const review = normalizeWhatsAppCommerceStatus(input.reviewStatus);
  if (review === "APPROVED" && !input.needsReReview) return "already_approved";
  return "approve";
}

export function isWhatsAppCommerceStatus(
  value: string | null | undefined
): value is WhatsAppCommerceStatus {
  return value === "APPROVED" || value === "RESTRICTED" || value === "UNREVIEWED";
}

export function parseCatalogueSettings(raw: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}") as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* keep empty settings */
  }
  return {};
}

export function catalogueHasWhatsAppAutoApprove(raw: string | null | undefined): boolean {
  return parseCatalogueSettings(raw)[WHATSAPP_AUTO_APPROVE_SETTING] === true;
}

export function withWhatsAppAutoApprove(
  raw: string | null | undefined,
  enabled = true
): string {
  return JSON.stringify({
    ...parseCatalogueSettings(raw),
    [WHATSAPP_AUTO_APPROVE_SETTING]: enabled,
  });
}
