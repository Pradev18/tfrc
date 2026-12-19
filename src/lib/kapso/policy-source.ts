import prisma from "@/lib/db";
import { DEFAULT_WHATSAPP_SETTINGS, normalizeWhatsAppSettings } from "@/lib/whatsapp";
import type { KapsoPolicySource } from "@/lib/kapso/types";
import type { Locale } from "@/lib/i18n/types";

export async function loadKapsoPolicySource(locale: Locale): Promise<KapsoPolicySource> {
  const [delivery, faqs, whatsapp] = await Promise.all([
    prisma.deliverySetting.findFirst().catch(() => null),
    prisma.faq
      .findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        take: 40,
        select: { question: true, answer: true, context: true },
      })
      .catch(() => []),
    prisma.whatsAppSetting
      .findFirst({
        where: { isActive: true },
        orderBy: { updatedAt: "desc" },
        select: {
          phoneNumber: true,
          defaultGreeting: true,
          orderIntro: true,
          productTemplate: true,
          closingMessage: true,
        },
      })
      .catch(() => null),
  ]);

  const settings = normalizeWhatsAppSettings(
    whatsapp
      ? {
          phoneNumber: whatsapp.phoneNumber,
          defaultGreeting: whatsapp.defaultGreeting,
          orderIntro: whatsapp.orderIntro,
          productTemplate: whatsapp.productTemplate,
          closingMessage: whatsapp.closingMessage,
        }
      : DEFAULT_WHATSAPP_SETTINGS
  );

  return {
    locale,
    delivery: delivery
      ? {
          isAvailable: delivery.isAvailable,
          message: delivery.message,
          fee: delivery.fee,
          freeDeliveryThreshold: delivery.freeDeliveryThreshold,
          deliveryTime: delivery.deliveryTime,
          coverage: delivery.coverage,
        }
      : null,
    faqs,
    whatsappPhone: settings.phoneNumber || null,
  };
}
