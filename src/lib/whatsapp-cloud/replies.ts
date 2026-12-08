import { WELCOME_BODY, WELCOME_BUTTONS } from "@/lib/whatsapp-cloud/copy";

export { WELCOME_BODY, WELCOME_BUTTONS };

const GREETINGS = new Set(["hi", "hello", "hey", "start", "menu"]);

export function isWelcomeGreeting(text: string): boolean {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[!?.،,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return GREETINGS.has(normalized);
}

/**
 * @deprecated Phase 3 uses handleWhatsAppConversation. Kept for legacy test imports.
 */
export function replyForButton(buttonId: string): string | null {
  switch (buttonId) {
    case "explore_catalogues":
    case "quick_order":
    case "more_options":
      return null;
    default:
      return null;
  }
}
