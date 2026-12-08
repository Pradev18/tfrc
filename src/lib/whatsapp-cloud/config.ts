/**
 * WhatsApp chatbot settings.
 * This module must not read the office-report sender variables.
 */

export interface WhatsAppBotConfig {
  verifyToken: string;
  appSecret: string;
  accessToken: string;
  phoneNumberId: string;
  businessAccountId: string;
  graphApiVersion: string;
  enabled: boolean;
  testRecipients: ReadonlySet<string>;
}

function trimmed(name: string): string {
  return process.env[name]?.trim() ?? "";
}

/** Digits only, so +974… and 974… compare as the same recipient. */
export function normalizeWhatsAppRecipient(value: string): string {
  return value.replace(/\D/g, "");
}

export function parseTestRecipients(raw: string | undefined): ReadonlySet<string> {
  const recipients = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const digits = normalizeWhatsAppRecipient(part);
    if (digits.length >= 8 && digits.length <= 15) recipients.add(digits);
  }
  return recipients;
}

export function readWhatsAppBotConfig(): WhatsAppBotConfig {
  return {
    verifyToken: trimmed("WA_BOT_VERIFY_TOKEN"),
    appSecret: trimmed("WA_BOT_APP_SECRET"),
    accessToken: trimmed("WA_BOT_ACCESS_TOKEN"),
    phoneNumberId: trimmed("WA_BOT_PHONE_NUMBER_ID"),
    businessAccountId: trimmed("WA_BOT_BUSINESS_ACCOUNT_ID"),
    graphApiVersion: trimmed("WA_BOT_GRAPH_API_VERSION") || "v25.0",
    enabled: trimmed("WA_BOT_ENABLED") === "true",
    testRecipients: parseTestRecipients(process.env.WA_BOT_TEST_RECIPIENTS),
  };
}

export function whatsAppBotVerifyToken(): string | undefined {
  const token = readWhatsAppBotConfig().verifyToken;
  return token || undefined;
}

export function whatsAppBotAppSecret(): string | undefined {
  const secret = readWhatsAppBotConfig().appSecret;
  return secret || undefined;
}
