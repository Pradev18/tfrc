import fs from "node:fs";
import path from "node:path";
import { persistentDataDir } from "@/lib/sqlite-paths";

type ReceiptStatus = "pending" | "sent";

interface ReceiptFile {
  v: 1;
  items: Record<string, { s: ReceiptStatus; t: number }>;
}

export type ClaimResult = "new" | "duplicate" | "in_flight";

export interface MessageReceiptStore {
  claim(messageId: string, now?: number): Promise<ClaimResult>;
  complete(messageId: string, now?: number): Promise<void>;
  release(messageId: string): Promise<void>;
}

const STALE_PENDING_MS = 45_000;
const RETAIN_MS = 7 * 24 * 60 * 60 * 1000;

let queue: Promise<void> = Promise.resolve();

function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work, work);
  queue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function emptyFile(): ReceiptFile {
  return { v: 1, items: {} };
}

export class FileMessageReceiptStore implements MessageReceiptStore {
  constructor(private readonly directory: string) {}

  private filePath(): string {
    return path.join(this.directory, "processed-messages.json");
  }

  private read(): ReceiptFile {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath(), "utf8")) as ReceiptFile;
      if (parsed?.v === 1 && parsed.items && typeof parsed.items === "object") return parsed;
    } catch {
      /* missing or unreadable file starts empty */
    }
    return emptyFile();
  }

  private write(data: ReceiptFile): void {
    fs.mkdirSync(this.directory, { recursive: true });
    const destination = this.filePath();
    const temporary = `${destination}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(data));
    fs.rmSync(destination, { force: true });
    fs.renameSync(temporary, destination);
  }

  claim(messageId: string, now = Date.now()): Promise<ClaimResult> {
    return exclusive(async () => {
      const data = this.read();
      const current = data.items[messageId];
      if (current?.s === "sent") return "duplicate";
      if (current?.s === "pending" && now - current.t < STALE_PENDING_MS) return "in_flight";
      const cutoff = now - RETAIN_MS;
      for (const [id, item] of Object.entries(data.items)) {
        if (item.t < cutoff) delete data.items[id];
      }
      data.items[messageId] = { s: "pending", t: now };
      this.write(data);
      return "new";
    });
  }

  complete(messageId: string, now = Date.now()): Promise<void> {
    return exclusive(async () => {
      const data = this.read();
      data.items[messageId] = { s: "sent", t: now };
      this.write(data);
    });
  }

  release(messageId: string): Promise<void> {
    return exclusive(async () => {
      const data = this.read();
      if (data.items[messageId]?.s === "pending") {
        delete data.items[messageId];
        this.write(data);
      }
    });
  }
}

let defaultStore: FileMessageReceiptStore | null = null;

export function getDefaultMessageReceiptStore(): FileMessageReceiptStore {
  if (!defaultStore) {
    defaultStore = new FileMessageReceiptStore(path.join(persistentDataDir(), "whatsapp-bot"));
  }
  return defaultStore;
}
