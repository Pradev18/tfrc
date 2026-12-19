import { z } from "zod";
import { guardKapsoRequest, kapsoJson, kapsoError } from "@/lib/kapso/http";
import {
  isKapsoCatalogueVisible,
  isKapsoProductEligible,
} from "@/lib/kapso/eligibility";
import { mapKapsoProduct } from "@/lib/kapso/map-product";
import {
  normalizeKapsoSearchQuery,
  aliasesForKapsoToken,
  kapsoQueryTokens,
} from "@/lib/kapso/search";
import type { KapsoCommerceStore, KapsoProductRecord } from "@/lib/kapso/types";
import { isWhatsAppCategoryLabelEligible } from "@/lib/whatsapp-cloud/eligibility";

type Operation = "catalogues" | "search";
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\x00-\x1f]+$/);
const price = z.coerce.number().finite().min(0).max(10000000);
const common = { page: z.coerce.number().int().min(1).max(1000).default(1) };
const menus = z
  .object({
    ...common,
    limit: z.coerce.number().int().min(1).max(10).default(10),
  })
  .strict();
const query = z
  .object({
    ...common,
    limit: z.coerce.number().int().min(1).max(3).default(3),
    query: text(120).optional(),
    itemCode: text(80).optional(),
    catalogue: text(100).optional(),
    size: text(40).optional(),
    color: text(40).optional(),
    minQar: price.optional(),
    maxQar: price.optional(),
  })
  .strict()
  .refine(
    (v) =>
      (v.minQar ?? 0) <= (v.maxQar ?? Infinity) &&
      Object.keys(v).some((k) => !["page", "limit"].includes(k)),
  );
type Filters = z.infer<typeof query>;
const norm = (s: string) => normalizeKapsoSearchQuery(s).toLowerCase();
const words = (s: string) =>
  norm(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const sizes: Record<string, string> = {
  small: "s",
  medium: "m",
  large: "l",
  صغير: "s",
  وسط: "m",
  كبير: "l",
};
function size(s: string) {
  const key = norm(s);
  return Object.hasOwn(sizes, key) ? sizes[key] : key;
}
function productSize(r: KapsoProductRecord) {
  return (
    r.variantLabel?.trim() ||
    r.name.match(/\((XXS|XS|S|M|L|XL|XXL|XXXL)\)/i)?.[1] ||
    null
  );
}
function visible(r: KapsoProductRecord) {
  return (
    isKapsoProductEligible(r) &&
    !r.environment!.slug.startsWith("replace-persist-") &&
    (!r.subcategory ||
      isWhatsAppCategoryLabelEligible(r.subcategory.name, r.subcategory.slug))
  );
}
function match(r: KapsoProductRecord, f: Filters, groups: string[][]) {
  if (f.itemCode && r.productId !== f.itemCode && r.sku !== f.itemCode)
    return null;
  const label = productSize(r);
  if (f.size && (!label || size(label) !== size(f.size))) return null;
  const title = words(r.name + " " + (label ?? ""));
  if (
    f.color &&
    !(" " + title.join(" ") + " ").includes(
      " " + words(f.color).join(" ") + " ",
    )
  )
    return null;
  if (groups.length) {
    const hay = norm(
      [
        r.name,
        label,
        r.productId,
        r.sku,
        r.brand?.name,
        r.category?.name,
        r.subcategory?.name,
        r.shopCategoryName,
        r.shortDescription,
        r.description,
        ...r.tags,
      ].join(" "),
    );
    const tokens = new Set(words(hay));
    if (
      !groups.every((g) =>
        g.some((t) => tokens.has(t) || (t.length >= 3 && hay.includes(t))),
      )
    )
      return null;
  }
  const p = mapKapsoProduct(r);
  if (!p || p.price.currency !== "QAR") return null;
  const amount = Math.round(p.price.display * 100);
  const priceMinor = Number.isSafeInteger(amount) && amount > 0 ? amount : null;
  if (
    (f.minQar != null || f.maxQar != null) &&
    (priceMinor == null ||
      priceMinor / 100 < (f.minQar ?? 0) ||
      priceMinor / 100 > (f.maxQar ?? Infinity))
  )
    return null;
  return {
    eligible: true,
    name: p.name,
    itemCode: p.itemCode,
    catalogue: p.catalogue.slug,
    size: label,
    color: p.colour && title.includes(norm(p.colour)) ? p.colour : null,
    currency: "QAR",
    priceMinor,
    isInStock: r.inventory?.isInStock ?? null,
    url: p.url,
    imageUrl: p.images.primary,
  };
}
function bad() {
  return kapsoError("invalid_request", "Check the search filters.", 400);
}
export async function tfrcGet(
  req: Request,
  op: Operation,
  store: KapsoCommerceStore,
  approvedIds: () => Promise<Set<string>>,
) {
  const denied = guardKapsoRequest(req);
  if (denied) return denied;
  try {
    const params = new URL(req.url).searchParams;
    const obj = Object.fromEntries(params);
    if (
      [...params].length !== Object.keys(obj).length ||
      Object.values(obj).some((v) => !v.trim())
    )
      return bad();
    const parsed = (op === "search" ? query : menus).safeParse(obj);
    if (!parsed.success) return bad();
    const f: Filters = parsed.data;
    const q = norm(f.query ?? "");
    if (f.query && (!q || q.split(" ").length > 8)) return bad();
    if (f.color && !words(f.color).length) return bad();
    const groups = kapsoQueryTokens(q).map((t) =>
      aliasesForKapsoToken(t).map(norm).filter(Boolean),
    );
    if (f.query && (!groups.length || groups.some((g) => !g.length)))
      return bad();
    const seed = groups.sort(
      (a, b) =>
        Math.max(...b.map((s) => s.length)) -
        Math.max(...a.map((s) => s.length)),
    )[0];
    const ids = await approvedIds();
    const envs = (await store.listActiveEnvironments())
      .filter(
        (e) =>
          ids.has(e.id) &&
          (!f.catalogue || e.slug === f.catalogue) &&
          isKapsoCatalogueVisible(e),
      )
      .sort((a, b) => a.slug.localeCompare(b.slug));
    const items: unknown[] = [];
    let start = (f.page - 1) * f.limit;
    // Page by catalogue, then item code (unique within that catalogue).
    // Stop after the first additional hit; never expose a partially scanned result as complete.
    let batches = 0;
    catalogue: for (const env of envs) {
      for (let skip = 0; ; skip += 80) {
        if (++batches > 128)
          return kapsoError(
            "invalid_request",
            "Narrow the search to one catalogue.",
            422,
          );
        const rows = await store.findApprovedProducts({
          environmentId: env.id,
          skip,
          take: 80,
          itemCodeOrSku: f.itemCode,
          searchTokens: seed && !f.itemCode ? seed : undefined,
        });
        for (const r of rows) {
          if (r.environment?.id !== env.id || !visible(r)) continue;
          const item =
            op === "catalogues"
              ? { eligible: true, slug: env.slug, name: env.name }
              : match(r, f, groups);
          if (!item) continue;
          if (start > 0) start--;
          else if (items.length === f.limit)
            return kapsoJson({ ok: true, items, hasMore: true });
          else items.push(item);
          if (op === "catalogues") continue catalogue;
        }
        if (rows.length < 80) break;
      }
    }
    return kapsoJson({ ok: true, items, hasMore: false });
  } catch {
    return kapsoError("unavailable", "Catalogue temporarily unavailable.", 503);
  }
}
