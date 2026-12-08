/**
 * Fail-closed WhatsApp commerce eligibility.
 *
 * Production rule: products are NOT exposed unless explicitly APPROVED for WhatsApp.
 * Regex restriction is a secondary hard block, never a sole allow mechanism.
 * Missing / unknown review status is treated as UNREVIEWED.
 */

import { createHash } from "node:crypto";

export type WhatsAppCommerceStatus = "UNREVIEWED" | "APPROVED" | "RESTRICTED";

const RESTRICTED_PATTERN =
  /\b(weapon|weapons|firearm|firearms|handgun|handguns|pistol|pistols|rifle|rifles|shotgun|shotguns|ammunition|ammo|bullet|bullets|cartridge|cartridges|magazine\s*clip|gun\s*powder|explosives?|grenade|grenades|missile|missiles|silencer|suppressor|crossbow|crossbows|airsoft\s*gun|bb\s*gun|pellet\s*gun|shooting\s*range|tactical\s*rifle|assault\s*rifle|semi[\s-]?auto(?:matic)?\s*(?:rifle|pistol|firearm)|nunchaku|switchblade|brass\s*knuckles?)\b/i;

export interface EligibilityTextFields {
  name?: string | null;
  description?: string | null;
  shortDescription?: string | null;
  productId?: string | null;
  sku?: string | null;
  googleCategory?: string | null;
  fbCategory?: string | null;
  shopCategorySlug?: string | null;
  shopCategoryName?: string | null;
  categoryName?: string | null;
  subcategoryName?: string | null;
  brandName?: string | null;
}

export type EligibilityReason =
  | "ok"
  | "restricted_policy"
  | "restricted_review"
  | "unreviewed"
  | "needs_rereview"
  | "missing_identity"
  | "inactive";

export function normalizeWhatsAppCommerceStatus(
  value: string | null | undefined
): WhatsAppCommerceStatus {
  if (value === "APPROVED" || value === "RESTRICTED" || value === "UNREVIEWED") return value;
  return "UNREVIEWED";
}

export function collectEligibilityText(fields: EligibilityTextFields): string {
  return [
    fields.name,
    fields.description,
    fields.shortDescription,
    fields.productId,
    fields.sku,
    fields.googleCategory,
    fields.fbCategory,
    fields.shopCategorySlug,
    fields.shopCategoryName,
    fields.categoryName,
    fields.subcategoryName,
    fields.brandName,
  ]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
    .join("\n");
}

/** True when text matches a Meta-prohibited commerce category for automated selling. */
export function matchesRestrictedCommercePolicy(text: string): boolean {
  return RESTRICTED_PATTERN.test(text);
}

export type WhatsAppEligibilityInput = EligibilityTextFields & {
  slug?: string | null;
  status?: string | null;
  deletedAt?: Date | string | null;
  /** Explicit admin/WhatsApp review. Missing ⇒ UNREVIEWED ⇒ not exposed. */
  whatsappCommerceStatus?: string | null;
  /**
   * Stored hash from the approval row. When provided with APPROVED status,
   * must match the current material content hash or the product is withheld.
   * Omit both hashes only in tests that intentionally skip re-review checks.
   */
  storedContentHash?: string | null;
  /** When true (default if storedContentHash is provided), mismatch ⇒ ineligible. */
  enforceContentHash?: boolean;
};

/**
 * Fail closed:
 * - deleted / inactive / incomplete identity → withhold
 * - RESTRICTED review or policy regex → withhold
 * - anything other than APPROVED → withhold (including UNREVIEWED and unknown)
 * - APPROVED with mismatched / missing content hash when enforcement is on → withhold
 */
export function evaluateWhatsAppProductEligibility(
  fields: WhatsAppEligibilityInput
): { eligible: boolean; reason: EligibilityReason } {
  if (fields.deletedAt) return { eligible: false, reason: "missing_identity" };
  if (fields.status && fields.status !== "ACTIVE") {
    return { eligible: false, reason: "inactive" };
  }
  if (!fields.slug?.trim() || !fields.name?.trim()) {
    return { eligible: false, reason: "missing_identity" };
  }

  const review = normalizeWhatsAppCommerceStatus(fields.whatsappCommerceStatus);
  if (review === "RESTRICTED") {
    return { eligible: false, reason: "restricted_review" };
  }
  if (matchesRestrictedCommercePolicy(collectEligibilityText(fields))) {
    return { eligible: false, reason: "restricted_policy" };
  }
  if (review !== "APPROVED") {
    return { eligible: false, reason: "unreviewed" };
  }

  const enforceHash =
    fields.enforceContentHash === true ||
    fields.storedContentHash !== undefined;
  if (enforceHash) {
    const currentHash = computeWhatsAppContentHash(fields);
    if (
      needsWhatsAppReReview({
        status: review,
        storedHash: fields.storedContentHash,
        currentHash,
      })
    ) {
      return { eligible: false, reason: "needs_rereview" };
    }
  }

  return { eligible: true, reason: "ok" };
}

export function isWhatsAppProductEligible(fields: WhatsAppEligibilityInput): boolean {
  return evaluateWhatsAppProductEligibility(fields).eligible;
}

/** Category/shop labels that must not be offered as unfiltered shopping destinations. */
export function isWhatsAppCategoryLabelEligible(name: string, slug?: string | null): boolean {
  return !matchesRestrictedCommercePolicy(`${name}\n${slug ?? ""}`);
}

/** Material fields that invalidate an APPROVED review when changed. */
export function computeWhatsAppContentHash(fields: EligibilityTextFields & { slug?: string | null }): string {
  const payload = [
    fields.name?.trim() ?? "",
    fields.shortDescription?.trim() ?? "",
    fields.description?.trim() ?? "",
    fields.productId?.trim() ?? "",
    fields.sku?.trim() ?? "",
    fields.slug?.trim() ?? "",
    fields.googleCategory?.trim() ?? "",
    fields.fbCategory?.trim() ?? "",
    fields.shopCategorySlug?.trim() ?? "",
    fields.shopCategoryName?.trim() ?? "",
    fields.categoryName?.trim() ?? "",
    fields.subcategoryName?.trim() ?? "",
    fields.brandName?.trim() ?? "",
  ].join("\u0001");
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

export function needsWhatsAppReReview(input: {
  status: WhatsAppCommerceStatus;
  storedHash: string | null | undefined;
  currentHash: string;
}): boolean {
  if (input.status !== "APPROVED") return false;
  if (!input.storedHash) return true;
  return input.storedHash !== input.currentHash;
}
