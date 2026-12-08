/**
 * Production compile without schema push, password changes, seed, or backfill.
 * The existing `npm run build` command is unchanged. Hostinger keeps using it
 * until its panel is updated manually.
 *
 * This still generates the Prisma client, Excel workers, catalogue cache, and
 * Next.js image build. Catalogue export only reads the database.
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

/**
 * Hostinger installs with `.npmrc production=false` so Next builds get tooling.
 * After a successful compile, prune development packages (vitest/tinypool/eslint)
 * so they are not left on the production runtime filesystem.
 * Enable with: TFRC_PRUNE_DEV=1 npm run build:release
 */
if (process.env.TFRC_PRUNE_DEV === "1") {
  console.log(
    "[build:release] Pruning development dependencies (TFRC_PRUNE_DEV=1; temporarily ignores .npmrc production=false)."
  );
  // Project `.npmrc` sets production=false for Hostinger installs. That setting
  // also prevents `npm prune --omit=dev` from removing vitest/tinypool, so the
  // file is moved aside for the prune only.
  const npmrcPath = path.join(root, ".npmrc");
  const npmrcBackup = path.join(root, `.npmrc.tfrc-prune-${process.pid}`);
  let moved = false;
  try {
    if (fs.existsSync(npmrcPath)) {
      fs.renameSync(npmrcPath, npmrcBackup);
      moved = true;
    }
    const prune = spawnSync("npm", ["prune", "--omit=dev"], {
      cwd: root,
      stdio: "inherit",
      env: { ...env, npm_config_production: "true" },
      shell: true,
    });
    if (prune.status !== 0) process.exit(prune.status ?? 1);
  } finally {
    if (moved && fs.existsSync(npmrcBackup)) {
      fs.renameSync(npmrcBackup, npmrcPath);
    }
  }
}
