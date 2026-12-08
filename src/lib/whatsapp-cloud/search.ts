/**
 * WhatsApp product search normalization and ranking helpers.
 * Uses bounded, parameterized Prisma queries — never loads full inventory.
 */

export function normalizeWhatsAppSearchQuery(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, "") // Arabic diacritics
    .replace(/[^\p{L}\p{N}\s\-_.+/]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitSearchTokens(query: string): string[] {
  const normalized = normalizeWhatsAppSearchQuery(query);
  if (!normalized) return [];
  return normalized.split(" ").filter((token) => token.length > 0).slice(0, 8);
}

export type SearchRankInput = {
  productId: string;
  sku: string | null;
  name: string;
  brandName?: string | null;
};

/**
 * Lower score is better. Exact item code / SKU win.
 */
export function rankWhatsAppSearchHit(query: string, product: SearchRankInput): number {
  const q = normalizeWhatsAppSearchQuery(query).toLowerCase();
  if (!q) return 10_000;
  const productId = product.productId.trim().toLowerCase();
  const sku = (product.sku ?? "").trim().toLowerCase();
  const name = product.name.trim().toLowerCase();
  const brand = (product.brandName ?? "").trim().toLowerCase();

  if (productId === q) return 0;
  if (sku && sku === q) return 1;
  if (productId.startsWith(q)) return 10;
  if (sku && sku.startsWith(q)) return 11;
  if (name === q) return 20;

  const tokens = splitSearchTokens(query).map((t) => t.toLowerCase());
  const haystack = `${name} ${brand} ${productId} ${sku}`;
  if (tokens.length > 1 && tokens.every((token) => haystack.includes(token))) {
    return 30;
  }
  if (name.includes(q)) return 40;
  if (brand.includes(q)) return 50;
  if (haystack.includes(q)) return 60;
  if (tokens.some((token) => haystack.includes(token))) return 70;
  return 100;
}

export function sortWhatsAppSearchHits<T extends SearchRankInput>(query: string, items: T[]): T[] {
  return [...items].sort((a, b) => {
    const rankDiff = rankWhatsAppSearchHit(query, a) - rankWhatsAppSearchHit(query, b);
    if (rankDiff !== 0) return rankDiff;
    return a.productId.localeCompare(b.productId);
  });
}
