import type { WhatsAppBotConfig } from "@/lib/whatsapp-cloud/config";

export type OutboundMessage =
  | { type: "text"; text: string }
  | {
      type: "interactive_buttons";
      body: string;
      buttons: Array<{ id: string; title: string }>;
    }
  | {
      type: "interactive_list";
      header?: string;
      body: string;
      footer?: string;
      button: string;
      sections: Array<{
        title?: string;
        rows: Array<{ id: string; title: string; description?: string }>;
      }>;
    };

export type SendWhatsAppResult =
  | { ok: true; graphMessageId?: string }
  | {
      ok: false;
      reason: "missing_token" | "missing_phone_number_id" | "expired_token" | "graph_error" | "timeout" | "network";
      status?: number;
      graphCode?: number;
    };

const DEFAULT_TIMEOUT_MS = 8_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function buildCloudApiBody(to: string, message: OutboundMessage): Record<string, unknown> {
  const base = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
  };
  if (message.type === "text") {
    return { ...base, type: "text", text: { preview_url: false, body: message.text } };
  }
  if (message.type === "interactive_buttons") {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: message.body },
        action: {
          buttons: message.buttons.map((button) => ({
            type: "reply",
            reply: { id: button.id, title: button.title },
          })),
        },
      },
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "list",
      ...(message.header ? { header: { type: "text", text: message.header } } : {}),
      body: { text: message.body },
      ...(message.footer ? { footer: { text: message.footer } } : {}),
      action: {
        button: message.button,
        sections: message.sections.map((section) => ({
          ...(section.title ? { title: section.title } : {}),
          rows: section.rows.map((row) => ({
            id: row.id,
            title: row.title,
            ...(row.description ? { description: row.description } : {}),
          })),
        })),
      },
    },
  };
}

export async function sendWhatsAppCloudMessage(input: {
  config: Pick<WhatsAppBotConfig, "accessToken" | "phoneNumberId" | "graphApiVersion">;
  to: string;
  message: OutboundMessage;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<SendWhatsAppResult> {
  if (!input.config.accessToken) return { ok: false, reason: "missing_token" };
  if (!input.config.phoneNumberId) return { ok: false, reason: "missing_phone_number_id" };

  const version = input.config.graphApiVersion.replace(/^\/+|\/+$/g, "");
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(input.config.phoneNumberId)}/messages`;
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildCloudApiBody(input.to, input.message)),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as unknown;
    if (response.ok) {
      let graphMessageId: string | undefined;
      if (isRecord(payload) && Array.isArray(payload.messages) && isRecord(payload.messages[0])) {
        const id = payload.messages[0].id;
        if (typeof id === "string" && id.length > 0) graphMessageId = id;
      }
      // Graph HTTP 200 means accepted for send — not delivery or read receipts.
      return { ok: true, graphMessageId };
    }

    const graphCode =
      isRecord(payload) && isRecord(payload.error) && typeof payload.error.code === "number"
        ? payload.error.code
        : undefined;
    if (response.status === 401 || graphCode === 190) {
      return { ok: false, reason: "expired_token", status: response.status, graphCode };
    }
    return { ok: false, reason: "graph_error", status: response.status, graphCode };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { ok: false, reason: aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}
