/**
 * Production start without schema push, password changes, seed, or backfill.
 * Catalogue cache is refreshed from the already-set DATABASE_URL (read only).
 * The existing `npm start` command is unchanged.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = {
  ...process.env,
  TFRC_DATABASE_URL_LOCKED: "1",
  NEXT_TELEMETRY_DISABLED: "1",
};

console.log(
  "[start:release] Skipping prisma db push, admin password changes, seed, repair, and product backfill."
);

const cache = spawnSync(process.execPath, ["scripts/export-catalog-cache.mjs"], {
  cwd: root,
  stdio: "inherit",
  env,
});
if (cache.status !== 0) process.exit(cache.status ?? 1);

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const start = spawnSync(
  process.execPath,
  ["--max-old-space-size=2048", nextBin, "start"],
  { cwd: root, stdio: "inherit", env }
);
process.exit(start.status ?? 1);
