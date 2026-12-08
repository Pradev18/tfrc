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
import { WELCOME_BODY, WELCOME_BUTTONS } from "@/lib/whatsapp-cloud/copy";
import type { WhatsAppDiscoveryPort } from "@/lib/whatsapp-cloud/discovery";
import {
  handleWhatsAppConversation,
  type InboundKind,
} from "@/lib/whatsapp-cloud/handlers";
import {
  getDefaultMessageReceiptStore,
  type MessageReceiptStore,
} from "@/lib/whatsapp-cloud/idempotency";
import { assertValidOutbound } from "@/lib/whatsapp-cloud/limits";
import { processDatabaseBackedEvent } from "@/lib/whatsapp-cloud/runtime";
import {
  getDefaultWhatsAppSessionStore,
  resolveWhatsAppSessionBackend,
  WhatsAppSessionStoreError,
  type WhatsAppSessionStore,
} from "@/lib/whatsapp-cloud/session";
import { isSyntheticDashboardSample } from "@/lib/whatsapp-cloud/synthetic";

export interface InboundEvent {
  messageId: string;
  from: string;
  phoneNumberId: string;
  businessAccountId: string;
  inbound: InboundKind;
  /** Unix seconds from Meta, when present. */
  timestampSeconds?: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Phase 2-compatible welcome payload (English defaults; legacy button ids still parse). */
export function welcomeMessage(): OutboundMessage {
  return {
    type: "interactive_buttons",
    body: WELCOME_BODY,
    buttons: WELCOME_BUTTONS.map((button) => ({ id: button.id, title: button.title })),
  };
}

/** Pull customer messages. Statuses, calls, and other fields are ignored. */
export function extractInboundEvents(payload: unknown): InboundEvent[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) return [];
  const events: InboundEvent[] = [];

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
        const inbound = inboundFromMessage(message);
        if (!inbound) continue;
        const timestampRaw = message.timestamp;
        const timestampSeconds =
          typeof timestampRaw === "string"
            ? Number(timestampRaw)
            : typeof timestampRaw === "number"
              ? timestampRaw
              : null;
        events.push({
          messageId: message.id,
          from: message.from,
          phoneNumberId,
          businessAccountId: entry.id,
          inbound,
          timestampSeconds: Number.isFinite(timestampSeconds) ? timestampSeconds : null,
        });
      }
    }
  }
  return events;
}

function inboundFromMessage(message: Record<string, unknown>): InboundKind | null {
  if (message.type === "text" && isRecord(message.text) && typeof message.text.body === "string") {
    return { type: "text", body: message.text.body };
  }
  if (message.type !== "interactive" || !isRecord(message.interactive)) return null;
  if (
    message.interactive.type === "button_reply" &&
    isRecord(message.interactive.button_reply) &&
    typeof message.interactive.button_reply.id === "string"
  ) {
    return { type: "button", id: message.interactive.button_reply.id };
  }
  if (
    message.interactive.type === "list_reply" &&
    isRecord(message.interactive.list_reply) &&
    typeof message.interactive.list_reply.id === "string"
  ) {
    return { type: "list", id: message.interactive.list_reply.id };
  }
  return null;
}

/**
 * @deprecated Prefer extractInboundEvents. Kept for older tests that expected pre-built replies.
 */
export function extractInboundActions(payload: unknown): Array<{
  messageId: string;
  from: string;
  phoneNumberId: string;
  businessAccountId: string;
  message: OutboundMessage;
}> {
  return extractInboundEvents(payload)
    .filter((event) => event.inbound.type === "text")
    .flatMap((event) => {
      if (event.inbound.type !== "text") return [];
      const body = event.inbound.body.trim().toLowerCase();
      if (!["hi", "hello", "hey", "start", "menu"].includes(body.replace(/[!?.،,]+/g, "").trim())) {
        return [];
      }
      return [
        {
          messageId: event.messageId,
          from: event.from,
          phoneNumberId: event.phoneNumberId,
          businessAccountId: event.businessAccountId,
          message: welcomeMessage(),
        },
      ];
    });
}

export interface AutomationResult {
  retry: boolean;
  sent: number;
  skipped: number;
  /** Wall time spent processing (Hostinger must await this before responding). */
  durationMs?: number;
}

/**
 * Send at most one conversation turn per incoming message id.
 * Fully awaited — safe for Hostinger on-demand Node processes.
 * Returns retry=true only for transient failures so Meta can redeliver.
 */
export async function processWhatsAppAutomation(
  payload: unknown,
  deps?: {
    config?: WhatsAppBotConfig;
    store?: MessageReceiptStore;
    sessions?: WhatsAppSessionStore;
    discovery?: WhatsAppDiscoveryPort;
    fetchImpl?: typeof fetch;
    /** Force database runtime (tests). */
    useDatabaseRuntime?: boolean;
    pepper?: string;
  }
): Promise<AutomationResult> {
  const started = Date.now();
  const result: AutomationResult = { retry: false, sent: 0, skipped: 0 };
  if (isSyntheticDashboardSample(payload)) {
    result.durationMs = Date.now() - started;
    return result;
  }

  const config = deps?.config ?? readWhatsAppBotConfig();
  if (!config.enabled) {
    result.durationMs = Date.now() - started;
    return result;
  }

  const events = extractInboundEvents(payload);
  if (events.length === 0) {
    result.durationMs = Date.now() - started;
    return result;
  }

  const useDatabase =
    deps?.useDatabaseRuntime === true ||
    (deps?.useDatabaseRuntime !== false && resolveWhatsAppSessionBackend() === "database");

  if (useDatabase) {
    for (const event of events) {
      if (!isPermitted(config, event)) {
        result.skipped += 1;
        continue;
      }
      try {
        const turn = await processDatabaseBackedEvent({
          event,
          config,
          discovery: deps?.discovery,
          sessions: deps?.sessions,
          fetchImpl: deps?.fetchImpl,
          pepper: deps?.pepper,
        });
        result.sent += turn.sent;
        if (turn.skipped) result.skipped += 1;
        if (turn.retry) result.retry = true;
      } catch (error) {
        console.error("[whatsapp-bot] processing failed", {
          name: error instanceof Error ? error.name : "Error",
          code: error instanceof WhatsAppSessionStoreError ? error.code : null,
        });
        result.retry = true;
      }
    }
    result.durationMs = Date.now() - started;
    return result;
  }

  // File/memory backend path (current production config: WA_BOT_SESSION_BACKEND=file).
  const store = deps?.store ?? getDefaultMessageReceiptStore();
  const sessions = deps?.sessions ?? getDefaultWhatsAppSessionStore();

  for (const event of events) {
    if (!isPermitted(config, event)) {
      result.skipped += 1;
      continue;
    }
    const claim = await store.claim(event.messageId);
    if (claim === "duplicate") {
      result.skipped += 1;
      continue;
    }
    if (claim === "in_flight") {
      result.retry = true;
      continue;
    }

    try {
      const conversation = await handleWhatsAppConversation({
        customerKey: normalizeWhatsAppRecipient(event.from),
        inbound: event.inbound,
        discovery: deps?.discovery,
        sessions,
      });
      let failedTransient = false;
      let sentAny = false;
      let ambiguousSend = false;
      for (const message of conversation.messages) {
        const outbound = assertValidOutbound(message);
        const sent = await sendWhatsAppCloudMessage({
          config,
          to: normalizeWhatsAppRecipient(event.from),
          message: outbound,
          fetchImpl: deps?.fetchImpl,
        });
        if (sent.ok) {
          sentAny = true;
          result.sent += 1;
          continue;
        }
        logSendFailure(sent);
        if (sent.reason === "timeout" || sent.reason === "network") {
          ambiguousSend = true;
          failedTransient = true;
        } else if (sent.reason === "graph_error") {
          failedTransient = true;
        }
        break;
      }
      if (failedTransient) {
        await store.release(event.messageId);
        result.retry = true;
        if (ambiguousSend) {
          console.error("[whatsapp-bot] ambiguous send", { reason: "timeout_or_network" });
        }
        continue;
      }
      if (sentAny || conversation.messages.length === 0) {
        await store.complete(event.messageId);
      } else {
        await store.release(event.messageId);
      }
    } catch (error) {
      await store.release(event.messageId);
      const dbFailure = error instanceof WhatsAppSessionStoreError;
      console.error("[whatsapp-bot] processing failed", {
        name: error instanceof Error ? error.name : "Error",
        code: dbFailure ? error.code : null,
      });
      result.retry = true;
    }
  }
  result.durationMs = Date.now() - started;
  return result;
}

function isPermitted(
  config: WhatsAppBotConfig,
  event: Pick<InboundEvent, "phoneNumberId" | "businessAccountId" | "from">
): boolean {
  if (!config.phoneNumberId || event.phoneNumberId !== config.phoneNumberId) return false;
  if (!config.businessAccountId || event.businessAccountId !== config.businessAccountId) return false;
  const from = normalizeWhatsAppRecipient(event.from);
  return from.length > 0 && config.testRecipients.has(from);
}

function logSendFailure(result: Extract<SendWhatsAppResult, { ok: false }>): void {
  console.error("[whatsapp-bot] send failed", {
    reason: result.reason,
    status: result.status ?? null,
    graphCode: result.graphCode ?? null,
  });
}
