import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BotLocale } from "@/lib/whatsapp-cloud/copy";
import { resolveBotLocale } from "@/lib/whatsapp-cloud/copy";
import { persistentDataDir } from "@/lib/sqlite-paths";

export type BotScreen =
  | "main"
  | "catalogues"
  | "categories"
  | "products"
  | "search_prompt"
  | "search_results"
  | "more"
  | "language"
  | "qty_prompt"
  | "cart"
  | "checkout_name"
  | "checkout_locality"
  | "checkout_fulfillment"
  | "checkout_confirm"
  | "support"
  | "human_takeover";

export interface WhatsAppBotSession {
  customerKey: string;
  locale: BotLocale;
  screen: BotScreen;
  environmentId: string | null;
  environmentSlug: string | null;
  shopCategorySlug: string | null;
  searchQuery: string | null;
  page: number;
  updatedAt: number;
  /** Optimistic concurrency token for Phase 4 DB updates. */
  version?: number;
  /** Suppress automated shopping replies while staff assist. */
  humanTakeover?: boolean;
  /** Checkout draft fields (ephemeral; also safe in DB searchQuery JSON later). */
  checkoutName?: string | null;
  checkoutLocality?: string | null;
  checkoutFulfillment?: "delivery" | "collection" | "unspecified" | null;
  checkoutIdempotencyKey?: string | null;
}

export interface WhatsAppSessionStore {
  get(customerKey: string): Promise<WhatsAppBotSession>;
  save(session: WhatsAppBotSession): Promise<void>;
}

type PrismaSessionStoreCtor = new () => WhatsAppSessionStore;

export class WhatsAppSessionStoreError extends Error {
  constructor(
    message: string,
    readonly code: "database_unavailable" | "concurrency_conflict" | "misconfigured"
  ) {
    super(message);
    this.name = "WhatsAppSessionStoreError";
  }
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function defaultSession(customerKey: string): WhatsAppBotSession {
  return {
    customerKey,
    locale: "en",
    screen: "main",
    environmentId: null,
    environmentSlug: null,
    shopCategorySlug: null,
    searchQuery: null,
    page: 1,
    updatedAt: Date.now(),
    version: 1,
    humanTakeover: false,
    checkoutName: null,
    checkoutLocality: null,
    checkoutFulfillment: null,
    checkoutIdempotencyKey: null,
  };
}

export function touchSession(session: WhatsAppBotSession, patch: Partial<WhatsAppBotSession> = {}): WhatsAppBotSession {
  return {
    ...session,
    ...patch,
    locale: resolveBotLocale(patch.locale ?? session.locale),
    page: Math.max(1, patch.page ?? session.page),
    updatedAt: Date.now(),
    version: (session.version ?? 1) + (patch.version != null ? 0 : 1),
  };
}

/** In-memory store for tests. */
export class MemoryWhatsAppSessionStore implements WhatsAppSessionStore {
  private readonly map = new Map<string, WhatsAppBotSession>();

  async get(customerKey: string): Promise<WhatsAppBotSession> {
    const existing = this.map.get(customerKey);
    if (!existing) return defaultSession(customerKey);
    if (Date.now() - existing.updatedAt > SESSION_TTL_MS) {
      this.map.delete(customerKey);
      return defaultSession(customerKey);
    }
    return { ...existing };
  }

  async save(session: WhatsAppBotSession): Promise<void> {
    this.map.set(session.customerKey, { ...session, updatedAt: Date.now() });
  }
}

/**
 * Local/dev file store only.
 * Production Phase 4 must use the Neon-backed store. Do not silently fall back
 * from database → file when WA_BOT_SESSION_BACKEND=database.
 */
export class FileWhatsAppSessionStore implements WhatsAppSessionStore {
  constructor(private readonly dir: string) {}

  private fileFor(customerKey: string): string {
    const safe = customerKey.replace(/\D/g, "") || "unknown";
    return path.join(this.dir, `${safe}.json`);
  }

  async get(customerKey: string): Promise<WhatsAppBotSession> {
    try {
      const raw = readFileSync(this.fileFor(customerKey), "utf8");
      const parsed = JSON.parse(raw) as WhatsAppBotSession;
      if (!parsed || typeof parsed !== "object") return defaultSession(customerKey);
      if (Date.now() - Number(parsed.updatedAt || 0) > SESSION_TTL_MS) {
        return defaultSession(customerKey);
      }
      return touchSession(defaultSession(customerKey), {
        ...parsed,
        customerKey,
        version: parsed.version ?? 1,
      });
    } catch {
      return defaultSession(customerKey);
    }
  }

  async save(session: WhatsAppBotSession): Promise<void> {
    mkdirSync(this.dir, { recursive: true });
    const target = this.fileFor(session.customerKey);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify({ ...session, updatedAt: Date.now() });
    writeFileSync(tmp, payload, "utf8");
    try {
      renameSync(tmp, target);
    } catch {
      try {
        unlinkSync(target);
      } catch {
        /* ignore */
      }
      renameSync(tmp, target);
    }
  }
}

/**
 * Phase 4 placeholder: production must inject a Prisma-backed implementation.
 * This class fails closed — never reads/writes local files.
 */
export class DatabaseRequiredWhatsAppSessionStore implements WhatsAppSessionStore {
  async get(): Promise<WhatsAppBotSession> {
    throw new WhatsAppSessionStoreError(
      "WhatsApp session database backend is not configured",
      "database_unavailable"
    );
  }

  async save(): Promise<void> {
    throw new WhatsAppSessionStoreError(
      "WhatsApp session database backend is not configured",
      "database_unavailable"
    );
  }
}

let defaultStore: WhatsAppSessionStore | null = null;

export function resolveWhatsAppSessionBackend(
  value = process.env.WA_BOT_SESSION_BACKEND
): "file" | "database" | "memory" {
  if (value === "database" || value === "memory" || value === "file") return value;
  return "file";
}

export function getDefaultWhatsAppSessionStore(): WhatsAppSessionStore {
  if (!defaultStore) {
    const backend = resolveWhatsAppSessionBackend();
    if (backend === "database") {
      // Dynamic import keeps file-backend unit tests from requiring a live DB.
      // Never fall back to files when database is configured.
      defaultStore = createPrismaSessionStoreOrFailClosed();
    } else if (backend === "memory") {
      defaultStore = new MemoryWhatsAppSessionStore();
    } else {
      defaultStore = new FileWhatsAppSessionStore(
        path.join(persistentDataDir(), "whatsapp-bot", "sessions")
      );
    }
  }
  return defaultStore;
}

function createPrismaSessionStoreOrFailClosed(): WhatsAppSessionStore {
  try {
    // Synchronous dynamic require for Node runtime (webhook is nodejs).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("./db-store") as { PrismaWhatsAppSessionStore?: PrismaSessionStoreCtor };
    if (typeof mod.PrismaWhatsAppSessionStore === "function") {
      return new mod.PrismaWhatsAppSessionStore();
    }
  } catch {
    /* fall through */
  }
  return new DatabaseRequiredWhatsAppSessionStore();
}

/** Test helper */
export function setDefaultWhatsAppSessionStoreForTests(store: WhatsAppSessionStore | null): void {
  defaultStore = store;
}
