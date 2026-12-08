/**
 * Compile check that cannot reach the live database.
 *
 * Hostinger still uses `npm run build`. This command is separate.
 * It does not run prisma db push, seed, migrate, catalog export, or DB copy.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Closed local port. Prisma and Next must not be given the project DATABASE_URL.
const ISOLATED_DATABASE_URL =
  "postgresql://buildcheck:unused@127.0.0.1:9/buildcheck?connect_timeout=2&sslmode=disable";

const target = new URL(ISOLATED_DATABASE_URL);
if (target.hostname !== "127.0.0.1" || target.port !== "9") {
  console.error("[build-check] Refusing to run: database target is not the closed local port.");
  process.exit(1);
}

const env = { ...process.env };
delete env.TFRC_DATA_DIR;
env.DATABASE_URL = ISOLATED_DATABASE_URL;
env.NEXT_TELEMETRY_DISABLED = "1";

console.log(
  "[build-check] Using postgresql://127.0.0.1:9 only. Production DATABASE_URL is not used."
);
console.log("[build-check] Skipping prisma db push, migrations, seed, and catalog export.");

const workers = spawnSync(process.execPath, ["scripts/build-excel-workers.mjs"], {
  cwd: root,
  stdio: "inherit",
  env,
});
if (workers.status !== 0) process.exit(workers.status ?? 1);

const generate = spawnSync("npx", ["prisma", "generate"], {
  cwd: root,
  stdio: "inherit",
  env,
  shell: true,
});
if (generate.status !== 0) process.exit(generate.status ?? 1);

const build = spawnSync(process.execPath, ["scripts/next-build-safe.mjs"], {
  cwd: root,
  stdio: "inherit",
  env,
});
process.exit(build.status ?? 1);
