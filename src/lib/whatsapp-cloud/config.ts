/**
 * WhatsApp chatbot settings.
 * This module must not read WHATSAPP_CLOUD_TOKEN or WHATSAPP_PHONE_NUMBER_ID.
 * Those belong to the office-report PDF sender.
 */

export function whatsAppBotVerifyToken(): string | undefined {
  return process.env.WA_BOT_VERIFY_TOKEN;
}

export function whatsAppBotAppSecret(): string | undefined {
  return process.env.WA_BOT_APP_SECRET;
}
