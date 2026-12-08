import {
  normalizeWhatsAppRecipient,
  readWhatsAppBotConfig,
  type WhatsAppBotConfig,
} from "@/lib/whatsapp-cloud/config";
import {
  sendWhatsAppCloudMessage,
  type OutboundMessage,
  type SendWhatsAppResult,
} from "@/lib/whatsapp-cloud/client";
import {
  getDefaultMessageReceiptStore,
  type MessageReceiptStore,
} from "@/lib/whatsapp-cloud/idempotency";
import {
  isWelcomeGreeting,
  replyForButton,
  WELCOME_BODY,
  WELCOME_BUTTONS,
} from "@/lib/whatsapp-cloud/replies";
import { isSyntheticDashboardSample } from "@/lib/whatsapp-cloud/synthetic";

export interface InboundAction {
  messageId: string;
  from: string;
  phoneNumberId: string;
  businessAccountId: string;
  message: OutboundMessage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textMessage(body: string): OutboundMessage {
  return { type: "text", text: body };
}

export function welcomeMessage(): OutboundMessage {
  return {
    type: "interactive_buttons",
    body: WELCOME_BODY,
    buttons: WELCOME_BUTTONS.map((button) => ({ ...button })),
  };
}

/** Pull replyable customer messages. Statuses, calls, and other fields are ignored. */
export function extractInboundActions(payload: unknown): InboundAction[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) return [];
  const actions: InboundAction[] = [];

  for (const entry of payload.entry) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (!isRecord(change) || change.field !== "messages" || !isRecord(change.value)) continue;
      const value = change.value;
      if (!Array.isArray(value.messages)) continue;
      const metadata = isRecord(value.metadata) ? value.metadata : {};
      const phoneNumberId = typeof metadata.phone_number_id === "string" ? metadata.phone_number_id : "";
      for (const message of value.messages) {
        if (!isRecord(message) || typeof message.id !== "string" || typeof message.from !== "string") {
          continue;
        }
        const outbound = outboundForMessage(message);
        if (!outbound) continue;
        actions.push({
          messageId: message.id,
          from: message.from,
          phoneNumberId,
          businessAccountId: entry.id,
          message: outbound,
        });
      }
    }
  }
  return actions;
}

function outboundForMessage(message: Record<string, unknown>): OutboundMessage | null {
  if (message.type === "text" && isRecord(message.text) && typeof message.text.body === "string") {
    return isWelcomeGreeting(message.text.body) ? welcomeMessage() : null;
  }
  if (message.type !== "interactive" || !isRecord(message.interactive)) return null;
  if (message.interactive.type !== "button_reply" || !isRecord(message.interactive.button_reply)) {
    return null;
  }
  const buttonId = message.interactive.button_reply.id;
  if (typeof buttonId !== "string") return null;
  const text = replyForButton(buttonId);
  return text ? textMessage(text) : null;
}

export interface AutomationResult {
  retry: boolean;
  sent: number;
  skipped: number;
}

/**
 * Send at most one reply per incoming message id.
 * Returns retry=true only for a transient send failure so Meta can deliver the webhook again.
 */
export async function processWhatsAppAutomation(
  payload: unknown,
  deps?: {
    config?: WhatsAppBotConfig;
    store?: MessageReceiptStore;
    fetchImpl?: typeof fetch;
  }
): Promise<AutomationResult> {
  const result: AutomationResult = { retry: false, sent: 0, skipped: 0 };
  if (isSyntheticDashboardSample(payload)) return result;

  const config = deps?.config ?? readWhatsAppBotConfig();
  if (!config.enabled) return result;

  const actions = extractInboundActions(payload);
  if (actions.length === 0) return result;

  const store = deps?.store ?? getDefaultMessageReceiptStore();
  for (const action of actions) {
    if (!isPermitted(config, action)) {
      result.skipped += 1;
      continue;
    }
    const claim = await store.claim(action.messageId);
    if (claim === "duplicate") {
      result.skipped += 1;
      continue;
    }
    if (claim === "in_flight") {
      result.retry = true;
      continue;
    }
    const sent = await sendWhatsAppCloudMessage({
      config,
      to: normalizeWhatsAppRecipient(action.from),
      message: action.message,
      fetchImpl: deps?.fetchImpl,
    });
    if (sent.ok) {
      await store.complete(action.messageId);
      result.sent += 1;
      continue;
    }
    await store.release(action.messageId);
    logSendFailure(sent);
    if (sent.reason === "graph_error" || sent.reason === "timeout" || sent.reason === "network") {
      result.retry = true;
    }
  }
  return result;
}

function isPermitted(config: WhatsAppBotConfig, action: InboundAction): boolean {
  if (!config.phoneNumberId || action.phoneNumberId !== config.phoneNumberId) return false;
  if (!config.businessAccountId || action.businessAccountId !== config.businessAccountId) return false;
  const from = normalizeWhatsAppRecipient(action.from);
  return from.length > 0 && config.testRecipients.has(from);
}

function logSendFailure(result: Extract<SendWhatsAppResult, { ok: false }>): void {
  console.error("[whatsapp-bot] send failed", {
    reason: result.reason,
    status: result.status ?? null,
    graphCode: result.graphCode ?? null,
  });
}
