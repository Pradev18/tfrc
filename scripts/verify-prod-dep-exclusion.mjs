/**
 * Evidence that vitest/tinypool are development-only in the lockfile and
 * absent after a production prune. Does not modify the working tree permanently.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const pkgLock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));

const results = [];
function record(step, status, detail = "") {
  results.push({ step, status, detail });
  console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ""}`);
}

const vitestDep = lock.dependencies?.vitest || lock.devDependencies?.vitest;
record(
  "vitest_in_devDependencies",
  lock.devDependencies?.vitest && !lock.dependencies?.vitest ? "PASS" : "FAIL",
  String(vitestDep || "missing")
);

const vitestLock = pkgLock.packages?.["node_modules/vitest"];
const tinypoolLock = pkgLock.packages?.["node_modules/tinypool"];
record("vitest_lock_dev_flag", vitestLock?.dev === true ? "PASS" : "FAIL", JSON.stringify(vitestLock?.dev));
record(
  "tinypool_lock_dev_flag",
  tinypoolLock?.dev === true ? "PASS" : "FAIL",
  JSON.stringify(tinypoolLock?.dev)
);

const srcHit = spawnSync(
  process.platform === "win32" ? "rg.exe" : "rg",
  ["from ['\"]vitest|require\\(['\"]vitest|tinypool", "src"],
  { cwd: root, encoding: "utf8" }
);
// ripgrep may be unavailable — fall back to a simple walk
let srcImports = false;
function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(name)) {
      const text = fs.readFileSync(p, "utf8");
      if (/from ['"]vitest['"]|require\(['"]vitest['"]|tinypool/.test(text)) srcImports = true;
    }
  }
}
walk(path.join(root, "src"));
record("src_no_vitest_import", srcImports ? "FAIL" : "PASS");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tfrc-prune-"));
try {
  for (const f of ["package.json", "package-lock.json", ".npmrc"]) {
    fs.copyFileSync(path.join(root, f), path.join(tmp, f));
  }
  fs.cpSync(path.join(root, "vendor"), path.join(tmp, "vendor"), { recursive: true });
  const install = spawnSync("npm", ["ci", "--ignore-scripts"], {
    cwd: tmp,
    encoding: "utf8",
    shell: true,
    timeout: 180000,
  });
  record("tmp_install", install.status === 0 ? "PASS" : "FAIL", (install.stderr || "").slice(0, 200));
  const beforeVitest = fs.existsSync(path.join(tmp, "node_modules/vitest"));
  record("tmp_vitest_before_prune", beforeVitest ? "PASS" : "FAIL", "expected present under production=false");

  const npmrcPath = path.join(tmp, ".npmrc");
  const npmrcBackup = path.join(tmp, ".npmrc.bak");
  if (fs.existsSync(npmrcPath)) fs.renameSync(npmrcPath, npmrcBackup);
  const prune = spawnSync("npm", ["prune", "--omit=dev"], {
    cwd: tmp,
    encoding: "utf8",
    shell: true,
    timeout: 120000,
    env: { ...process.env, npm_config_production: "true" },
  });
  if (fs.existsSync(npmrcBackup)) fs.renameSync(npmrcBackup, npmrcPath);
  record("tmp_prune", prune.status === 0 ? "PASS" : "FAIL", (prune.stderr || "").slice(0, 200));
  const afterVitest = fs.existsSync(path.join(tmp, "node_modules/vitest"));
  const afterTiny = fs.existsSync(path.join(tmp, "node_modules/tinypool"));
  const afterXlsx = fs.existsSync(path.join(tmp, "node_modules/xlsx"));
  record("tmp_vitest_after_prune", afterVitest ? "FAIL" : "PASS");
  record("tmp_tinypool_after_prune", afterTiny ? "FAIL" : "PASS");
  record("tmp_xlsx_after_prune", afterXlsx ? "PASS" : "FAIL");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

const out = path.join(os.tmpdir(), "tfrc-prod-dep-exclusion.json");
fs.writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`Wrote ${out}`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
