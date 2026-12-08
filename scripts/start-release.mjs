/**
 * Safe production start without schema push, password changes, seed, or backfill.
 * Catalogue cache is refreshed from the already-set DATABASE_URL (read only).
 *
 * `npm start` and `npm run start:release` both invoke this file directly
 * (no npm-script recursion).
 *
 * Hostinger may ignore the start command when it detects standalone output and
 * launches `.next/standalone/server.js` itself. Build-time catalogue cache
 * export + standalone asset staging cover that path (no schema push). When
 * this script does run, prefer the staged standalone server if present so
 * local and panel startups match Hostinger behavior.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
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

const standaloneServer = path.join(root, ".next", "standalone", "server.js");
const forceNextStart = process.env.TFRC_FORCE_NEXT_START === "1";

if (!forceNextStart && fs.existsSync(standaloneServer)) {
  console.log(
    "[start:release] Starting Hostinger-compatible standalone server (.next/standalone/server.js)."
  );
  const start = spawnSync(
    process.execPath,
    ["--max-old-space-size=2048", standaloneServer],
    {
      cwd: path.join(root, ".next", "standalone"),
      stdio: "inherit",
      env: {
        ...env,
        PORT: process.env.PORT || "3000",
        HOSTNAME: process.env.HOSTNAME || "0.0.0.0",
      },
    }
  );
  process.exit(start.status ?? 1);
}

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
const start = spawnSync(
  process.execPath,
  ["--max-old-space-size=2048", nextBin, "start"],
  { cwd: root, stdio: "inherit", env }
);
process.exit(start.status ?? 1);
