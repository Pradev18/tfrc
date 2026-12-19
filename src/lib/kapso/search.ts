import {
  normalizeWhatsAppSearchQuery,
  rankWhatsAppSearchHit,
  splitSearchTokens,
} from "@/lib/whatsapp-cloud/search";

/**
 * Maintainable bilingual aliases. These expand query tokens only.
 * They never invent products, colours, or sizes.
 */
const SEARCH_ALIASES: Record<string, string[]> = {
  hat: ["hats", "cap", "caps", "قبعة", "قبعات"],
  hats: ["hat", "cap", "caps", "قبعة", "قبعات"],
  cap: ["caps", "hat", "hats", "قبعة"],
  pet: ["pets", "animal", "animals", "حيوان", "حيوانات", "اليف", "أليفة"],
  pets: ["pet", "animal", "animals", "حيوانات"],
  dog: ["dogs", "كلب", "كلاب"],
  cat: ["cats", "قطة", "قطط"],
  accessory: ["accessories", "اكسسوار", "اكسسوارات"],
  accessories: ["accessory", "اكسسوارات"],
  large: ["l", "كبير", "كبيرة"],
  small: ["s", "صغير", "صغيرة"],
  medium: ["m", "وسط"],
  blue: ["ازرق", "أزرق", "زرقاء"],
  orange: ["برتقالي", "برتقالية"],
  black: ["اسود", "أسود", "سوداء"],
  white: ["ابيض", "أبيض", "بيضاء"],
  red: ["احمر", "أحمر", "حمراء"],
  green: ["اخضر", "أخضر", "خضراء"],
  قبعة: ["hat", "hats", "cap", "قبعات"],
  قبعات: ["hat", "hats", "قبعة"],
  حيوانات: ["pet", "pets", "حيوان"],
  أليفة: ["pet", "pets"],
  اليفة: ["pet", "pets"],
};

const COLOUR_TOKENS = [
  "blue",
  "orange",
  "black",
  "white",
  "red",
  "green",
  "yellow",
  "pink",
  "purple",
  "brown",
  "grey",
  "gray",
  "beige",
  "navy",
  "gold",
  "silver",
  "ازرق",
  "أزرق",
  "برتقالي",
  "اسود",
  "أسود",
  "ابيض",
  "أبيض",
  "احمر",
  "أحمر",
  "اخضر",
  "أخضر",
];

export function normalizeKapsoSearchQuery(raw: string): string {
  return normalizeWhatsAppSearchQuery(raw).replace(/[أإآ]/g, "ا");
}

function stemEnglishToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith("ies") && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith("ses") && token.length > 4) return token.slice(0, -2);
  if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
  return token;
}

function stripArabicPrefix(token: string): string {
  return token.replace(/^(وال|بال|كال|فال|لل|ال)/u, "");
}

export function kapsoQueryTokens(query: string): string[] {
  return splitSearchTokens(query)
    .map((token) => token.toLowerCase())
    .map((token) => {
      const stripped = stripArabicPrefix(token);
      return stripped.length >= 2 ? stripped : token;
    });
}

export function aliasesForKapsoToken(token: string): string[] {
  const stripped = stripArabicPrefix(token);
  const aliases = new Set<string>([token, stemEnglishToken(token)]);
  // Keep the original Arabic token. Blind prefix stripping can destroy short words
  // such as أليفة / اليفة and must not be the only lookup key.
  if (stripped.length >= 3) aliases.add(stripped);
  for (const value of [...aliases]) {
    for (const alias of SEARCH_ALIASES[value] ?? []) {
      aliases.add(alias.toLowerCase());
    }
    const normalizedAlias = value.replace(/[أإآ]/g, "ا");
    for (const alias of SEARCH_ALIASES[normalizedAlias] ?? []) {
      aliases.add(alias.toLowerCase());
    }
  }
  return [...aliases].filter(Boolean);
}

export function expandKapsoSearchTokens(query: string): string[] {
  const expanded = new Set<string>();
  for (const token of kapsoQueryTokens(query)) {
    for (const alias of aliasesForKapsoToken(token)) {
      expanded.add(alias);
    }
  }
  return [...expanded].filter(Boolean).slice(0, 16);
}

export function kapsoHaystackMatchesQuery(haystack: string, query: string): boolean {
  const normalizedHaystack = normalizeKapsoSearchQuery(haystack).toLowerCase();
  const normalizedQuery = normalizeKapsoSearchQuery(query).toLowerCase();
  if (!normalizedQuery) return true;
  if (!normalizedHaystack) return false;
  if (normalizedHaystack.includes(normalizedQuery)) return true;
  const tokens = kapsoQueryTokens(query);
  if (tokens.length === 0) return false;
  return tokens.every((token) =>
    aliasesForKapsoToken(token).some((alias) => normalizedHaystack.includes(alias))
  );
}

export function groundedColourFromText(text: string): string | null {
  const haystack = normalizeKapsoSearchQuery(text).toLowerCase();
  if (!haystack) return null;
  for (const colour of COLOUR_TOKENS) {
    const needle = colour.toLowerCase();
    if (haystack.includes(needle)) return colour;
  }
  return null;
}

export function textContainsGroundedTerm(text: string, term: string): boolean {
  const haystack = normalizeKapsoSearchQuery(text).toLowerCase();
  const needle = normalizeKapsoSearchQuery(term).toLowerCase();
  if (!haystack || !needle) return false;
  if (haystack.includes(needle)) return true;
  return expandKapsoSearchTokens(needle).some((alias) => haystack.includes(alias));
}

export type KapsoSearchRankInput = {
  productId: string;
  sku: string | null;
  name: string;
  brandName?: string | null;
  description?: string | null;
  categoryName?: string | null;
  size?: string | null;
};

export function rankKapsoSearchHit(query: string, product: KapsoSearchRankInput): number {
  const base = rankWhatsAppSearchHit(query, product);
  if (base < 100) return base;
  const haystack = [
    product.name,
    product.brandName ?? "",
    product.productId,
    product.sku ?? "",
    product.description ?? "",
    product.categoryName ?? "",
    product.size ?? "",
  ]
    .join(" ")
    .toLowerCase();
  const tokens = expandKapsoSearchTokens(query);
  if (tokens.length > 0 && tokens.every((token) => haystack.includes(token))) return 45;
  if (tokens.some((token) => haystack.includes(token))) return 75;
  return 100;
}

export function sortKapsoSearchHits<T extends KapsoSearchRankInput>(
  query: string,
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const rankDiff = rankKapsoSearchHit(query, a) - rankKapsoSearchHit(query, b);
    if (rankDiff !== 0) return rankDiff;
    return a.productId.localeCompare(b.productId);
  });
}
