/**
 * WhatsApp shopping cart — durable Prisma store + in-memory test store.
 * Prices stored as integer minor units. Eligibility revalidated on mutate/view.
 */
import { randomUUID } from "node:crypto";
import prisma from "@/lib/db";
import { prismaWhatsAppDiscovery, type DiscoveryProduct } from "@/lib/whatsapp-cloud/discovery";
import { formatMinorQar, multiplyMinor, toMinorUnits } from "@/lib/whatsapp-cloud/money";

export const CART_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const MIN_QTY = 1;
export const MAX_QTY = 999;

export type CartLine = {
  productId: string;
  productCode: string;
  productName: string;
  slug: string;
  sku: string | null;
  environmentId: string;
  environmentSlug: string;
  quantity: number;
  unitPriceMinor: number;
  currency: string;
  lineTotalMinor: number;
  eligible: boolean;
  priceChanged: boolean;
  currentUnitPriceMinor: number | null;
};

export type CartSnapshot = {
  customerKey: string;
  lines: CartLine[];
  subtotalMinor: number;
  currency: string;
  itemCount: number;
  hasIneligible: boolean;
  hasPriceChanges: boolean;
};

export interface WhatsAppCartStore {
  getSnapshot(customerKey: string): Promise<CartSnapshot>;
  addProduct(input: {
    customerKey: string;
    product: DiscoveryProduct;
    quantity: number;
  }): Promise<CartSnapshot>;
  setQuantity(input: {
    customerKey: string;
    productId: string;
    quantity: number;
  }): Promise<CartSnapshot>;
  removeProduct(customerKey: string, productId: string): Promise<CartSnapshot>;
  clear(customerKey: string): Promise<CartSnapshot>;
}

function clampQty(quantity: number): number {
  if (!Number.isFinite(quantity)) return MIN_QTY;
  return Math.min(MAX_QTY, Math.max(MIN_QTY, Math.trunc(quantity)));
}

function emptySnapshot(customerKey: string): CartSnapshot {
  return {
    customerKey,
    lines: [],
    subtotalMinor: 0,
    currency: "QAR",
    itemCount: 0,
    hasIneligible: false,
    hasPriceChanges: false,
  };
}

async function revalidateLine(line: Omit<CartLine, "eligible" | "priceChanged" | "currentUnitPriceMinor" | "lineTotalMinor">): Promise<CartLine> {
  const product = await prismaWhatsAppDiscovery.getProduct({
    environmentId: line.environmentId,
    productId: line.productId,
  });
  if (!product) {
    return {
      ...line,
      lineTotalMinor: multiplyMinor(line.unitPriceMinor, line.quantity),
      eligible: false,
      priceChanged: false,
      currentUnitPriceMinor: null,
    };
  }
  const current = toMinorUnits(product.displayPrice);
  return {
    ...line,
    productName: product.name,
    productCode: product.productId,
    slug: product.slug,
    sku: product.sku,
    lineTotalMinor: multiplyMinor(line.unitPriceMinor, line.quantity),
    eligible: true,
    priceChanged: current !== line.unitPriceMinor,
    currentUnitPriceMinor: current,
  };
}

function summarize(customerKey: string, lines: CartLine[]): CartSnapshot {
  const eligible = lines.filter((line) => line.eligible);
  const subtotalMinor = eligible.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  return {
    customerKey,
    lines,
    subtotalMinor,
    currency: lines[0]?.currency ?? "QAR",
    itemCount: eligible.reduce((sum, line) => sum + line.quantity, 0),
    hasIneligible: lines.some((line) => !line.eligible),
    hasPriceChanges: lines.some((line) => line.priceChanged),
  };
}

export function formatCartSummary(snapshot: CartSnapshot, locale: "en" | "ar-QA" = "en"): string {
  if (snapshot.lines.length === 0) {
    return locale === "ar-QA" ? "سلة التسوق فارغة." : "Your cart is empty.";
  }
  const lines = snapshot.lines.map((line, index) => {
    const status = !line.eligible
      ? locale === "ar-QA"
        ? " (غير متاح)"
        : " (unavailable)"
      : line.priceChanged
        ? locale === "ar-QA"
          ? " (تغير السعر)"
          : " (price changed)"
        : "";
    return `${index + 1}. ${line.productName} × ${line.quantity} — ${formatMinorQar(line.lineTotalMinor, line.currency)}${status}`;
  });
  const footer =
    locale === "ar-QA"
      ? `المجموع الفرعي: ${formatMinorQar(snapshot.subtotalMinor, snapshot.currency)}\n(لا يشمل رسوم التوصيل غير المحسوبة)`
      : `Subtotal: ${formatMinorQar(snapshot.subtotalMinor, snapshot.currency)}\n(Delivery charges are not included until calculated)`;
  return ["Cart", "", ...lines, "", footer].join("\n");
}

/** In-memory cart for unit tests — does not hit Prisma. */
export class MemoryWhatsAppCartStore implements WhatsAppCartStore {
  private readonly carts = new Map<string, CartLine[]>();

  async getSnapshot(customerKey: string): Promise<CartSnapshot> {
    const lines = this.carts.get(customerKey) ?? [];
    const refreshed = await Promise.all(
      lines.map(async (line) => ({
        ...line,
        lineTotalMinor: multiplyMinor(line.unitPriceMinor, line.quantity),
        // Memory tests pass products already validated; keep eligible unless cleared.
        eligible: line.eligible,
        priceChanged: false,
        currentUnitPriceMinor: line.unitPriceMinor,
      }))
    );
    return summarize(customerKey, refreshed);
  }

  async addProduct(input: {
    customerKey: string;
    product: DiscoveryProduct;
    quantity: number;
  }): Promise<CartSnapshot> {
    const qty = clampQty(input.quantity);
    const lines = [...(this.carts.get(input.customerKey) ?? [])];
    const unit = toMinorUnits(input.product.displayPrice);
    const existing = lines.find((line) => line.productId === input.product.id);
    if (existing) {
      existing.quantity = clampQty(existing.quantity + qty);
      existing.unitPriceMinor = unit;
      existing.eligible = true;
    } else {
      lines.push({
        productId: input.product.id,
        productCode: input.product.productId,
        productName: input.product.name,
        slug: input.product.slug,
        sku: input.product.sku,
        environmentId: input.product.environmentId,
        environmentSlug: input.product.environmentSlug,
        quantity: qty,
        unitPriceMinor: unit,
        currency: input.product.currency || "QAR",
        lineTotalMinor: multiplyMinor(unit, qty),
        eligible: true,
        priceChanged: false,
        currentUnitPriceMinor: unit,
      });
    }
    this.carts.set(input.customerKey, lines);
    return this.getSnapshot(input.customerKey);
  }

  async setQuantity(input: {
    customerKey: string;
    productId: string;
    quantity: number;
  }): Promise<CartSnapshot> {
    const lines = [...(this.carts.get(input.customerKey) ?? [])];
    const idx = lines.findIndex((line) => line.productId === input.productId);
    if (idx >= 0) {
      if (input.quantity <= 0) lines.splice(idx, 1);
      else lines[idx]!.quantity = clampQty(input.quantity);
    }
    this.carts.set(input.customerKey, lines);
    return this.getSnapshot(input.customerKey);
  }

  async removeProduct(customerKey: string, productId: string): Promise<CartSnapshot> {
    const lines = (this.carts.get(customerKey) ?? []).filter((line) => line.productId !== productId);
    this.carts.set(customerKey, lines);
    return this.getSnapshot(customerKey);
  }

  async clear(customerKey: string): Promise<CartSnapshot> {
    this.carts.delete(customerKey);
    return emptySnapshot(customerKey);
  }
}

export class PrismaWhatsAppCartStore implements WhatsAppCartStore {
  private async ensureCart(customerKey: string) {
    const expiresAt = new Date(Date.now() + CART_TTL_MS);
    return prisma.whatsAppCart.upsert({
      where: { customerKey },
      create: { id: randomUUID(), customerKey, expiresAt, updatedAt: new Date() },
      update: { expiresAt, updatedAt: new Date() },
      include: { items: true },
    });
  }

  async getSnapshot(customerKey: string): Promise<CartSnapshot> {
    try {
      const cart = await prisma.whatsAppCart.findUnique({
        where: { customerKey },
        include: { items: true },
      });
      if (!cart || cart.expiresAt.getTime() < Date.now()) {
        if (cart) await prisma.whatsAppCart.delete({ where: { id: cart.id } }).catch(() => undefined);
        return emptySnapshot(customerKey);
      }
      const lines = await Promise.all(
        cart.items.map((item) =>
          revalidateLine({
            productId: item.productId,
            productCode: item.productCode,
            productName: item.productName,
            slug: item.slug,
            sku: item.sku,
            environmentId: item.environmentId,
            environmentSlug: item.environmentSlug,
            quantity: item.quantity,
            unitPriceMinor: item.unitPriceMinor,
            currency: item.currency,
          })
        )
      );
      return summarize(customerKey, lines);
    } catch {
      return emptySnapshot(customerKey);
    }
  }

  async addProduct(input: {
    customerKey: string;
    product: DiscoveryProduct;
    quantity: number;
  }): Promise<CartSnapshot> {
    const qty = clampQty(input.quantity);
    const unit = toMinorUnits(input.product.displayPrice);
    const cart = await this.ensureCart(input.customerKey);
    const existing = cart.items.find((item) => item.productId === input.product.id);
    if (existing) {
      await prisma.whatsAppCartItem.update({
        where: { id: existing.id },
        data: {
          quantity: clampQty(existing.quantity + qty),
          unitPriceMinor: unit,
          productName: input.product.name,
          productCode: input.product.productId,
          priceConfirmedAt: new Date(),
          updatedAt: new Date(),
        },
      });
    } else {
      await prisma.whatsAppCartItem.create({
        data: {
          id: randomUUID(),
          cartId: cart.id,
          productId: input.product.id,
          productCode: input.product.productId,
          productName: input.product.name,
          slug: input.product.slug,
          sku: input.product.sku,
          environmentId: input.product.environmentId,
          environmentSlug: input.product.environmentSlug,
          quantity: qty,
          unitPriceMinor: unit,
          currency: input.product.currency || "QAR",
          updatedAt: new Date(),
        },
      });
    }
    return this.getSnapshot(input.customerKey);
  }

  async setQuantity(input: {
    customerKey: string;
    productId: string;
    quantity: number;
  }): Promise<CartSnapshot> {
    const cart = await prisma.whatsAppCart.findUnique({
      where: { customerKey: input.customerKey },
      include: { items: true },
    });
    if (!cart) return emptySnapshot(input.customerKey);
    const item = cart.items.find((row) => row.productId === input.productId);
    if (!item) return this.getSnapshot(input.customerKey);
    if (input.quantity <= 0) {
      await prisma.whatsAppCartItem.delete({ where: { id: item.id } });
    } else {
      await prisma.whatsAppCartItem.update({
        where: { id: item.id },
        data: { quantity: clampQty(input.quantity), updatedAt: new Date() },
      });
    }
    return this.getSnapshot(input.customerKey);
  }

  async removeProduct(customerKey: string, productId: string): Promise<CartSnapshot> {
    const cart = await prisma.whatsAppCart.findUnique({ where: { customerKey } });
    if (!cart) return emptySnapshot(customerKey);
    await prisma.whatsAppCartItem.deleteMany({ where: { cartId: cart.id, productId } });
    return this.getSnapshot(customerKey);
  }

  async clear(customerKey: string): Promise<CartSnapshot> {
    await prisma.whatsAppCart.deleteMany({ where: { customerKey } });
    return emptySnapshot(customerKey);
  }
}

let defaultCartStore: WhatsAppCartStore | null = null;

export function getDefaultWhatsAppCartStore(): WhatsAppCartStore {
  if (!defaultCartStore) {
    const backend = process.env.WA_BOT_SESSION_BACKEND?.trim().toLowerCase();
    defaultCartStore =
      backend === "database" || backend === "db" || backend === "prisma"
        ? new PrismaWhatsAppCartStore()
        : new MemoryWhatsAppCartStore();
  }
  return defaultCartStore;
}

export function parseTypedQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < MIN_QTY || value > MAX_QTY) return null;
  return value;
}
