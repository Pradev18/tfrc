/**
 * Production compile without schema push, password changes, seed, or backfill.
 * The existing `npm run build` command is unchanged. Hostinger keeps using it
 * until its panel is updated manually.
 *
 * This still generates the Prisma client, Excel workers, catalogue cache, and
 * Next.js image build. Catalogue export only reads the database.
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
  "[build:release] Skipping prisma db push, admin password changes, seed, repair, and product backfill."
);

const steps = [
  [process.execPath, ["scripts/build-excel-workers.mjs"]],
  ["npx", ["prisma", "generate"], { shell: true }],
  [process.execPath, ["scripts/export-catalog-cache.mjs"]],
  [process.execPath, ["scripts/next-build-safe.mjs"]],
  [process.execPath, ["scripts/copy-db-to-next.mjs"]],
];

for (const [command, args, extra] of steps) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env,
    shell: Boolean(extra?.shell),
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
