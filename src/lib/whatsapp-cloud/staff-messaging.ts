/**
 * Staff WhatsApp replies via Cloud API.
 *
 * Live sending is DISABLED by default. The UI may draft a message and validate
 * payload shape, but Graph is only called when explicitly enabled for approved
 * test environments. Production remains fail-closed.
 */
import { buildCloudApiBody, type OutboundMessage } from "@/lib/whatsapp-cloud/client";
import { readWhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";

export type StaffSendResult =
  | { ok: true; mode: "mocked"; graphBody: unknown }
  | { ok: true; mode: "sent"; graphMessageId: string | null }
  | { ok: false; error: string };

export function isStaffMessagingEnabled(): boolean {
  return process.env.WA_BOT_STAFF_MESSAGING_ENABLED?.trim() === "true";
}

export async function sendStaffTextMessage(input: {
  /** Digits-only E.164 without +. Never log this value. */
  recipientDigits: string;
  text: string;
  /** Injected fetch for tests. */
  fetchImpl?: typeof fetch;
}): Promise<StaffSendResult> {
  const text = input.text.trim().slice(0, 4096);
  if (!text) return { ok: false, error: "empty_message" };
  if (!/^\d{8,15}$/.test(input.recipientDigits)) {
    return { ok: false, error: "invalid_recipient" };
  }

  const message: OutboundMessage = { type: "text", text };
  const graphBody = buildCloudApiBody(input.recipientDigits, message);

  if (!isStaffMessagingEnabled()) {
    return { ok: true, mode: "mocked", graphBody };
  }

  const config = readWhatsAppBotConfig();
  if (!config.accessToken || !config.phoneNumberId) {
    return { ok: false, error: "missing_credentials" };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  const url = `https://graph.facebook.com/${config.graphApiVersion}/${config.phoneNumberId}/messages`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(graphBody),
  });
  if (!res.ok) return { ok: false, error: `graph_${res.status}` };
  const data = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }> };
  return { ok: true, mode: "sent", graphMessageId: data.messages?.[0]?.id ?? null };
}
