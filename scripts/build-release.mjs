/**
 * Safe production compile for Hostinger and local release builds.
 *
 * Skips prisma db push, admin password changes, seed, repair, and product backfill.
 * `npm run build` and `npm run build:release` both invoke this file directly
 * (no npm-script recursion).
 *
 * Still generates the Prisma client, Excel workers, catalogue cache, and
 * Next.js image/build output. Catalogue export only reads the database.
 *
 * Hostinger detects Next.js standalone output: this script enables standalone
 * by default (TFRC_STANDALONE=1) and stages public/static/runtime assets so
 * Hostinger's managed server.js start does not miss cache, uploads, or workers.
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
  // Hostinger publishes `.next/standalone` when present. Keep opt-out: TFRC_STANDALONE=0
  TFRC_STANDALONE: process.env.TFRC_STANDALONE === "0" ? "0" : "1",
};

console.log(
  "[build:release] Skipping prisma db push, admin password changes, seed, repair, and product backfill."
);
if (env.TFRC_STANDALONE === "1") {
  console.log("[build:release] Enabling Next.js standalone output (TFRC_STANDALONE=1).");
}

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

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
  return true;
}

/**
 * Next standalone tracing does not always include public/, .next/static, or
 * worker bundles Hostinger needs when it starts `server.js` itself.
 */
function stageStandaloneForHostinger() {
  const standalone = path.join(root, ".next", "standalone");
  const serverJs = path.join(standalone, "server.js");
  if (!fs.existsSync(serverJs)) {
    console.log(
      "[build:release] No .next/standalone/server.js — skip Hostinger standalone staging."
    );
    return;
  }

  const staged = [];
  if (copyRecursive(path.join(root, "public"), path.join(standalone, "public"))) {
    staged.push("public");
  }
  if (
    copyRecursive(
      path.join(root, ".next", "static"),
      path.join(standalone, ".next", "static")
    )
  ) {
    staged.push(".next/static");
  }
  if (
    copyRecursive(
      path.join(root, "scripts", "runtime"),
      path.join(standalone, "scripts", "runtime")
    )
  ) {
    staged.push("scripts/runtime");
  }

  const cacheSrc = [
    path.join(root, "data", "catalog-cache.json"),
    path.join(root, ".next", "catalog-cache.json"),
  ].find((file) => fs.existsSync(file));
  if (cacheSrc) {
    const cacheDests = [
      path.join(standalone, "data", "catalog-cache.json"),
      path.join(standalone, "catalog-cache.json"),
    ];
    for (const dest of cacheDests) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(cacheSrc, dest);
    }
    staged.push("catalog-cache.json");
  }

  console.log(
    `[build:release] Staged Hostinger standalone assets: ${staged.join(", ") || "(none)"}`
  );
}

stageStandaloneForHostinger();

/**
 * Hostinger installs with `.npmrc production=false` so Next builds get tooling.
 * After a successful compile, prune development packages (vitest/tinypool/eslint)
 * so they are not left on the production runtime filesystem.
 * Enable with: TFRC_PRUNE_DEV=1 npm run build
 *
 * Prune runs after standalone staging. Standalone carries its own traced
 * node_modules; root prune must not remove packages required by `next start`
 * fallback (dependencies stay; only devDependencies are omitted).
 */
if (process.env.TFRC_PRUNE_DEV === "1") {
  console.log(
    "[build:release] Pruning development dependencies (TFRC_PRUNE_DEV=1; temporarily ignores .npmrc production=false)."
  );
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
