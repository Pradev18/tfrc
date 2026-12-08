const PLACEHOLDER_MESSAGE_IDS = new Set(["ABGGFlA5Fpa", "wamid.ID", "wamid.ID."]);
const PLACEHOLDER_PHONE_NUMBER_IDS = new Set(["123456123", "PHONE_NUMBER_ID"]);
const PLACEHOLDER_BUSINESS_IDS = new Set(["WHATSAPP_BUSINESS_ACCOUNT_ID"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Meta's dashboard "Test" button posts a documented sample, not a customer message. */
export function isSyntheticDashboardSample(payload: unknown): boolean {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) return false;
  for (const entry of payload.entry) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id === "string" && PLACEHOLDER_BUSINESS_IDS.has(entry.id)) return true;
    if (!Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (!isRecord(change) || !isRecord(change.value)) continue;
      const metadata = isRecord(change.value.metadata) ? change.value.metadata : null;
      const phoneNumberId = metadata?.phone_number_id;
      if (typeof phoneNumberId === "string" && PLACEHOLDER_PHONE_NUMBER_IDS.has(phoneNumberId)) {
        return true;
      }
      if (!Array.isArray(change.value.messages)) continue;
      for (const message of change.value.messages) {
        if (!isRecord(message)) continue;
        if (typeof message.id === "string" && PLACEHOLDER_MESSAGE_IDS.has(message.id)) return true;
        if (message.from === "16315551181" && message.id === "ABGGFlA5Fpa") return true;
      }
    }
  }
  return false;
}
