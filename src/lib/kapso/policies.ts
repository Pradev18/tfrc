import { PLATFORM } from "@/lib/environments";
import { getLegalPage } from "@/lib/legal/copy";
import type { KapsoPolicies, KapsoPolicyField, KapsoPolicySource } from "@/lib/kapso/types";
import type { Locale } from "@/lib/i18n/types";

function field(
  details: string[],
  options?: { requiresStaffConfirmation?: boolean }
): KapsoPolicyField {
  const cleaned = details.map((item) => item.trim()).filter(Boolean);
  const requiresStaffConfirmation =
    options?.requiresStaffConfirmation ?? cleaned.length === 0;
  return {
    available: cleaned.length > 0,
    requiresStaffConfirmation,
    summary: cleaned[0] ?? null,
    details: cleaned,
  };
}

function sectionParagraphs(locale: Locale, sectionId: string): string[] {
  const page = getLegalPage(locale, "terms");
  return page.sections.find((section) => section.id === sectionId)?.paragraphs ?? [];
}

export function buildKapsoPolicies(source: KapsoPolicySource): KapsoPolicies {
  const locale = source.locale;
  const deliveryDetails: string[] = [];
  if (source.delivery) {
    if (source.delivery.message) deliveryDetails.push(source.delivery.message);
    if (source.delivery.coverage) deliveryDetails.push(source.delivery.coverage);
    if (source.delivery.deliveryTime) deliveryDetails.push(source.delivery.deliveryTime);
    if (source.delivery.fee != null) {
      deliveryDetails.push(`Published delivery fee: QAR ${source.delivery.fee.toFixed(2)}`);
    }
    if (source.delivery.freeDeliveryThreshold != null) {
      deliveryDetails.push(
        `Published free-delivery threshold: QAR ${source.delivery.freeDeliveryThreshold.toFixed(2)}`
      );
    }
    if (!source.delivery.isAvailable) {
      deliveryDetails.push("Delivery is currently marked unavailable in site settings.");
    }
  }
  deliveryDetails.push(...sectionParagraphs(locale, "delivery"));

  const paymentDetails = sectionParagraphs(locale, "delivery").filter((text) =>
    /payment|دفع/i.test(text)
  );
  const returnDetails = sectionParagraphs(locale, "delivery").filter((text) =>
    /return|refund|استرجاع|إرجاع/i.test(text)
  );

  const faqDelivery = source.faqs
    .filter((faq) => /deliver|payment|return|wholesale|order/i.test(`${faq.context} ${faq.question}`))
    .map((faq) => `${faq.question} ${faq.answer}`);

  return {
    locale,
    business: field([
      PLATFORM.fullName,
      PLATFORM.description,
      `Email: ${PLATFORM.email}`,
      source.whatsappPhone ? `WhatsApp: ${source.whatsappPhone}` : "",
    ]),
    delivery: field([...deliveryDetails, ...faqDelivery], {
      requiresStaffConfirmation: true,
    }),
    payment: field(
      paymentDetails.length > 0
        ? paymentDetails
        : sectionParagraphs(locale, "delivery"),
      { requiresStaffConfirmation: true }
    ),
    returns: field(
      returnDetails.length > 0
        ? returnDetails
        : sectionParagraphs(locale, "delivery"),
      { requiresStaffConfirmation: true }
    ),
    wholesaleInquiry: field([
      ...sectionParagraphs(locale, "catalogue"),
      ...sectionParagraphs(locale, "orders"),
    ]),
    availabilityConfirmation: field(sectionParagraphs(locale, "availability"), {
      requiresStaffConfirmation: true,
    }),
    orderInquiry: field(
      [
        ...sectionParagraphs(locale, "orders"),
        ...sectionParagraphs(locale, "pricing"),
        "An inquiry is not a confirmed, paid, or reserved order.",
      ],
      { requiresStaffConfirmation: true }
    ),
  };
}
