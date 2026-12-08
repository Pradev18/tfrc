export const WELCOME_BODY = [
  "Welcome to TFRC Wholesale Services! 🇶🇦",
  "",
  "Your one-stop destination for wholesale shopping.",
  "",
  "📦 5,000+ Products",
  "🛒 Easy Ordering",
  "🌐 English & Arabic Assistance",
  "",
  "How can we help you today?",
].join("\n");

export const WELCOME_BUTTONS = [
  { id: "explore_catalogues", title: "Explore Catalogues" },
  { id: "quick_order", title: "Quick Order" },
  { id: "more_options", title: "More Options" },
] as const;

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

export function replyForButton(buttonId: string): string | null {
  switch (buttonId) {
    case "explore_catalogues":
      return "Catalogue browsing is being configured. You will soon be able to explore the TFRC catalogues here.";
    case "quick_order":
      return "Please enter the product name or item code, and the quantity you need.\nExample: 110005860 x 2";
    case "more_options":
      return [
        "More options:",
        "",
        "Customer support: reply here with your question and the TFRC team will assist you.",
        "",
        "To return to the main menu, send Menu.",
      ].join("\n");
    default:
      return null;
  }
}
