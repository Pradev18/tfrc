/**
 * Permission-based customer acquisition helpers.
 * Do not publish production numbers until registration is complete.
 */

export type CampaignDraft = {
  id: string;
  name: string;
  templateName: string;
  segment: "opted_in_only";
  status: "draft";
  estimatedRecipients: number | null;
  notes: string;
};

/** Build a wa.me entry URL. Uses test/placeholder number until production activation. */
export function buildClickToWhatsAppUrl(input: {
  phoneE164Digits: string;
  text?: string;
  utmSource?: string;
  utmCampaign?: string;
}): string {
  const phone = input.phoneE164Digits.replace(/\D/g, "");
  const params = new URLSearchParams();
  const pieces = [
    input.text?.trim() || "Hi TFRC Wholesale",
    input.utmSource ? `src:${input.utmSource}` : null,
    input.utmCampaign ? `cmp:${input.utmCampaign}` : null,
  ].filter(Boolean);
  params.set("text", pieces.join(" | "));
  return `https://wa.me/${phone}?${params.toString()}`;
}

export function buildProductInquiryDeepLink(input: {
  phoneE164Digits: string;
  productCode: string;
  productName: string;
}): string {
  return buildClickToWhatsAppUrl({
    phoneE164Digits: input.phoneE164Digits,
    text: `Hi, I am interested in ${input.productName} (${input.productCode})`,
    utmSource: "product_page",
    utmCampaign: "product_inquiry",
  });
}

/** Campaign sending is intentionally disabled — drafts only. */
export function listCampaignDraftPlaceholders(): CampaignDraft[] {
  return [
    {
      id: "draft-new-arrivals",
      name: "New arrivals (draft)",
      templateName: "UNAPPROVED_TEMPLATE",
      segment: "opted_in_only",
      status: "draft",
      estimatedRecipients: null,
      notes:
        "Live sends require Meta template approval, marketing opt-in, owner approval, and production mode.",
    },
  ];
}
