import {
  normalizeWhatsAppCommerceStatus,
  type WhatsAppCommerceStatus,
} from "@/lib/whatsapp-cloud/eligibility";

export const WHATSAPP_BULK_APPROVE_BATCH = 60;

export type BulkApproveDecision =
  | "approve"
  | "already_approved"
  | "skip_inactive"
  | "skip_policy"
  | "skip_restricted"
  | "skip_missing";

/**
 * Bulk approve follows the same gates as a single Approve click:
 * active products only, policy-blocked products stay blocked, and an
 * explicit Restrict stays in place until staff change it.
 */
export function decideBulkWhatsAppApprove(input: {
  status?: string | null;
  deletedAt?: Date | string | null;
  name?: string | null;
  slug?: string | null;
  policyBlocked: boolean;
  reviewStatus?: string | null;
  needsReReview: boolean;
}): BulkApproveDecision {
  if (input.deletedAt) return "skip_missing";
  if (!input.name?.trim() || !input.slug?.trim()) return "skip_missing";
  if (input.status && input.status !== "ACTIVE") return "skip_inactive";
  if (input.policyBlocked) return "skip_policy";

  const review = normalizeWhatsAppCommerceStatus(input.reviewStatus);
  if (review === "RESTRICTED") return "skip_restricted";
  if (review === "APPROVED" && !input.needsReReview) return "already_approved";
  return "approve";
}

export function bulkApproveSkipCount(decisions: BulkApproveDecision[]): number {
  return decisions.filter((decision) => decision.startsWith("skip_")).length;
}

export function isWhatsAppCommerceStatus(
  value: string | null | undefined
): value is WhatsAppCommerceStatus {
  return value === "APPROVED" || value === "RESTRICTED" || value === "UNREVIEWED";
}
