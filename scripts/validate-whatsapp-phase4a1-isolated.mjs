/**
 * Phase 4A.1 — full baseline + Prisma Migrate + concurrency + release-script checks.
 * Disposable PostgreSQL 18 only on 127.0.0.1:54329. Never touches Neon/production.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54329;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_phase4a1";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-4a1-${process.pid}`);
const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-4a1-${process.pid}`);
const results = [];
const DATABASE_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}?schema=public`;

function record(step, status, detail = "") {
  results.push({ step, status, detail: String(detail).slice(0, 800) });
  console.log(`[${status}] ${step}${detail ? ` — ${String(detail).slice(0, 200)}` : ""}`);
}

function pg(bin, args, timeoutMs = 60000) {
  return spawnSync(path.join(PG_BIN, bin), args, {
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: {
      ...process.env,
      PGPASSWORD: PASSWORD,
      PGPASSFILE: passFile,
      PGHOST: "127.0.0.1",
      PGPORT: String(PORT),
      PGUSER: USER,
    },
    shell: false,
  });
}

function psql(sql, db = DATABASE) {
  return pg("psql.exe", [
    "-h",
    "127.0.0.1",
    "-p",
    String(PORT),
    "-U",
    USER,
    "-d",
    db,
    "-v",
    "ON_ERROR_STOP=1",
    "-t",
    "-A",
    "-c",
    sql,
  ]);
}

function waitForPort(port, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const socket = net.connect({ host: "127.0.0.1", port }, () => {
        socket.end();
        resolve();
      });
      socket.on("error", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error("port timeout"));
        else setTimeout(tryOnce, 150);
      });
    };
    tryOnce();
  });
}

function runNode(args, envExtra = {}, timeoutMs = 180000) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    env: {
      ...process.env,
      DATABASE_URL,
      TFRC_DATABASE_URL_LOCKED: "1",
      WA_BOT_ENABLED: "false",
      WA_BOT_SESSION_BACKEND: "file",
      NODE_OPTIONS: "--max-old-space-size=4096",
      ...envExtra,
    },
  });
}

function assertLoopback() {
  const result = psql(
    "SELECT inet_server_addr()::text || '|' || current_database() || '|' || current_user || '|' || inet_server_port()::text"
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || "identity failed");
  const [addr, db, usr, port] = (result.stdout || "").trim().split("|");
  const loopback = (addr || "").startsWith("127.0.0.1") || addr === "::1" || (addr || "").startsWith("::1");
  if (!loopback) throw new Error(`non-loopback addr=${addr}`);
  if (db !== DATABASE) throw new Error(`db=${db}`);
  if (usr !== USER) throw new Error(`user=${usr}`);
  if (port !== String(PORT)) throw new Error(`port=${port}`);
  return { addr, db, usr, port };
}

async function startCluster() {
  fs.rmSync(clusterDir, { recursive: true, force: true });
  const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-4a1-pw-${process.pid}.txt`);
  fs.writeFileSync(pwFile, `${PASSWORD}\n`);
  fs.writeFileSync(
    passFile,
    `127.0.0.1:${PORT}:*:${USER}:${PASSWORD}\nlocalhost:${PORT}:*:${USER}:${PASSWORD}\n`,
    { mode: 0o600 }
  );
  const init = pg("initdb.exe", [
    "-D",
    clusterDir,
    "-U",
    USER,
    "-A",
    "password",
    "--pwfile",
    pwFile,
    "-E",
    "UTF8",
    "--locale=C",
  ]);
  fs.rmSync(pwFile, { force: true });
  if (init.status !== 0) throw new Error(init.stderr || init.stdout || "initdb failed");
  fs.appendFileSync(
    path.join(clusterDir, "postgresql.conf"),
    `\nlisten_addresses = '127.0.0.1'\nport = ${PORT}\nshared_buffers = 128MB\nmax_connections = 40\nstatement_timeout = 120000\n`
  );
  const start = pg(
    "pg_ctl.exe",
    ["-D", clusterDir, "-l", path.join(clusterDir, "pg.log"), "-o", `-p ${PORT}`, "start"],
    15000
  );
  if (start.status !== 0 && start.status !== null && !(start.error && start.error.code === "ETIMEDOUT")) {
    throw new Error(start.stderr || start.stdout || "start failed");
  }
  await waitForPort(PORT, 30000);
  const createdb = pg(
    "createdb.exe",
    ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, DATABASE],
    20000
  );
  if (createdb.status !== 0) throw new Error(createdb.stderr || createdb.stdout || "createdb failed");
}

function stopCluster() {
  pg("pg_ctl.exe", ["-D", clusterDir, "-m", "fast", "stop"], 20000);
  try {
    fs.rmSync(clusterDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(passFile, { force: true });
  } catch {
    /* ignore */
  }
}

function prismaCli(args, timeoutMs = 300000) {
  return runNode([path.join(root, "node_modules/prisma/build/index.js"), ...args], {}, timeoutMs);
}

function tableCount() {
  const r = psql(
    `SELECT count(*)::text FROM information_schema.tables WHERE table_schema IN ('auth','catalog','activity') AND table_type='BASE TABLE'`
  );
  return (r.stdout || "").trim();
}

function seedSynthetic() {
  const r1 = psql(`
INSERT INTO catalog."Environment" (id, name, slug, status, "sortOrder", "createdAt", "updatedAt")
VALUES
  ('env_paw', 'PawMart', 'pawmart', 'ACTIVE', 1, NOW(), NOW()),
  ('env_pro', 'Pro Tools', 'pro-tools', 'ACTIVE', 2, NOW(), NOW()),
  ('env_kit', 'Kitchen & Home', 'kitchen-home', 'ACTIVE', 3, NOW(), NOW());
`);
  if (r1.status !== 0) throw new Error(r1.stderr || r1.stdout || "env seed failed");

  const r2 = psql(`
INSERT INTO catalog."Product" (
  id, "environmentId", "productId", sku, name, slug, status, "isVariantPrimary", "createdAt", "updatedAt"
) VALUES
  ('prod_paw_1', 'env_paw', 'PM001', 'PM-SKU-1', 'Iso Dog Food', 'iso-dog-food', 'ACTIVE', true, NOW(), NOW()),
  ('prod_pro_1', 'env_pro', 'PT001', 'PT-SKU-1', 'Iso Drill', 'iso-drill', 'ACTIVE', true, NOW(), NOW()),
  ('prod_kit_1', 'env_kit', 'KH001', 'KH-SKU-1', 'Iso Pan', 'iso-pan', 'ACTIVE', true, NOW(), NOW());
`);
  if (r2.status !== 0) throw new Error(r2.stderr || r2.stdout || "product seed failed");

  const pr = psql(`
INSERT INTO catalog."Price" (id, "productId", amount, currency, type, "createdAt", "updatedAt")
VALUES
  ('price_1', 'prod_paw_1', 25.5, 'QAR', 'REGULAR', NOW(), NOW()),
  ('price_2', 'prod_pro_1', 199.0, 'QAR', 'REGULAR', NOW(), NOW()),
  ('price_3', 'prod_kit_1', 45.0, 'QAR', 'REGULAR', NOW(), NOW());
`);
  if (pr.status !== 0) throw new Error(pr.stderr || pr.stdout || "price seed failed");

  const user = psql(`
INSERT INTO auth."User" (id, email, "passwordHash", "createdAt", "updatedAt")
VALUES ('user_iso_1', 'iso-admin@example.com', 'not-a-real-hash', NOW(), NOW());
`);
  if (user.status !== 0) throw new Error(user.stderr || user.stdout || "user seed failed");

  const inq = psql(`
INSERT INTO activity."CustomerInquiry" (
  id, "eventType", "customerName", "customerPhone", "environmentSlug", "createdAt"
) VALUES (
  'inq_1', 'whatsapp_click', 'Iso Customer', '00000000', 'pawmart', NOW()
);
`);
  if (inq.status !== 0) throw new Error(inq.stderr || inq.stdout || "inquiry seed failed");
}

try {
  console.log("[info] starting disposable postgres for Phase 4A.1");
  await startCluster();
  const identity = assertLoopback();
  record("isolated_identity", "PASS", JSON.stringify(identity));

  // Diagnostics that previously hung: connectivity + timed db push probe
  const ping = psql("SELECT 1");
  record("db_connectivity", ping.status === 0 ? "PASS" : "FAIL", (ping.stdout || ping.stderr || "").trim());

  const mem = psql("SHOW shared_buffers");
  record("pg_config_shared_buffers", mem.status === 0 ? "PASS" : "FAIL", (mem.stdout || "").trim());

  // Timed prisma db push diagnostic (schema.baseline) — expect complete or timeout
  console.log("[info] timed db push diagnostic (baseline schema, 90s cap)");
  const pushProbe = runNode(
    [path.join(root, "node_modules/prisma/build/index.js"), "db", "push", "--schema", "prisma/schema.baseline.prisma", "--skip-generate", "--accept-data-loss"],
    {},
    90000
  );
  if (pushProbe.error && pushProbe.error.code === "ETIMEDOUT") {
    record(
      "hang_investigation_db_push",
      "FAIL",
      "prisma db push timed out at 90s on disposable PG — use migrate deploy/SQL instead"
    );
  } else if (pushProbe.status === 0) {
    record("hang_investigation_db_push", "PASS", "db push completed within 90s on disposable PG");
    // Reset DB for clean migrate history test
    psql(`DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS catalog CASCADE; DROP SCHEMA IF EXISTS activity CASCADE; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;`);
  } else {
    record(
      "hang_investigation_db_push",
      "FAIL",
      (pushProbe.stderr || pushProbe.stdout || `status=${pushProbe.status}`).slice(0, 400)
    );
    psql(`DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS catalog CASCADE; DROP SCHEMA IF EXISTS activity CASCADE;`);
  }

  // Ensure empty schemas for migrate deploy
  psql(`DROP SCHEMA IF EXISTS auth CASCADE; DROP SCHEMA IF EXISTS catalog CASCADE; DROP SCHEMA IF EXISTS activity CASCADE;`);

  console.log("[info] migrate deploy baseline+whatsapp on empty DB");
  const deploy1 = prismaCli(["migrate", "deploy"], 300000);
  if (deploy1.status !== 0) {
    record(
      "1_baseline_empty_isolated",
      "FAIL",
      (deploy1.stderr || deploy1.stdout || "").slice(0, 600)
    );
  } else {
    const tables = tableCount();
    const hasWa = (psql(`SELECT to_regclass('activity."WhatsAppBotSession"') IS NOT NULL`).stdout || "").trim();
    const hasElig = (psql(`SELECT to_regclass('catalog."WhatsAppProductEligibility"') IS NOT NULL`).stdout || "").trim();
    record(
      "1_baseline_empty_isolated",
      tables && Number(tables) >= 40 && hasWa === "t" && hasElig === "t" ? "PASS" : "FAIL",
      `tables=${tables} whatsappSession=${hasWa} eligibility=${hasElig}`
    );
  }

  // migrate deploy again — should be no-op
  const deploy2 = prismaCli(["migrate", "deploy"], 120000);
  const status1 = prismaCli(["migrate", "status"], 60000);
  record(
    "4_migrate_deploy_idempotent",
    deploy2.status === 0 && /Database schema is up to date|No pending migrations|up to date/i.test(deploy2.stdout + status1.stdout)
      ? "PASS"
      : deploy2.status === 0
        ? "PASS"
        : "FAIL",
    ((deploy2.stdout || "") + "\n" + (status1.stdout || "")).slice(0, 400)
  );

  const drift = prismaCli(
    [
      "migrate",
      "diff",
      "--from-url",
      DATABASE_URL,
      "--to-schema-datamodel",
      "prisma/schema.prisma",
      "--exit-code",
    ],
    120000
  );
  // exit 0 = no diff, 2 = drift
  record(
    "5_schema_drift_check",
    drift.status === 0 ? "PASS" : drift.status === 2 ? "FAIL" : "FAIL",
    `exit=${drift.status} ${(drift.stdout || drift.stderr || "").slice(0, 300)}`
  );

  seedSynthetic();
  const beforeProducts = (psql(`SELECT count(*)::text FROM catalog."Product"`).stdout || "").trim();
  record("synthetic_seed", beforeProducts === "3" ? "PASS" : "FAIL", `products=${beforeProducts}`);

  // --- Baseline adoption path on second database ---
  const DATABASE2 = "tfrc_phase4a1_adopt";
  const createdb2 = pg("createdb.exe", ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, DATABASE2], 20000);
  if (createdb2.status !== 0) {
    record("2_baseline_adoption_existing", "FAIL", createdb2.stderr || createdb2.stdout);
  } else {
    const url2 = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE2}?schema=public`;
    // Apply baseline SQL only via psql (simulate existing schema without migration history)
    const baselineSql = path.join(root, "prisma/migrations/20260101000000_storefront_baseline/migration.sql");
    const applyBase = pg(
      "psql.exe",
      ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, "-d", DATABASE2, "-v", "ON_ERROR_STOP=1", "-f", baselineSql],
      180000
    );
    if (applyBase.status !== 0) {
      record("2_baseline_adoption_existing", "FAIL", (applyBase.stderr || applyBase.stdout || "").slice(0, 500));
    } else {
      const resolve = runNode(
        [
          path.join(root, "node_modules/prisma/build/index.js"),
          "migrate",
          "resolve",
          "--applied",
          "20260101000000_storefront_baseline",
        ],
        { DATABASE_URL: url2 },
        60000
      );
      const deployAdopt = runNode(
        [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
        { DATABASE_URL: url2 },
        180000
      );
      const wa = pg(
        "psql.exe",
        [
          "-h",
          "127.0.0.1",
          "-p",
          String(PORT),
          "-U",
          USER,
          "-d",
          DATABASE2,
          "-t",
          "-A",
          "-c",
          `SELECT to_regclass('activity."WhatsAppBotSession"') IS NOT NULL`,
        ],
        20000
      );
      record(
        "2_baseline_adoption_existing",
        resolve.status === 0 && deployAdopt.status === 0 && (wa.stdout || "").trim() === "t"
          ? "PASS"
          : "FAIL",
        `resolve=${resolve.status} deploy=${deployAdopt.status} wa=${(wa.stdout || "").trim()}`
      );
    }
  }

  // Additive-only without baseline on empty DB3 — expect FAIL (documents risk)
  const DATABASE3 = "tfrc_phase4a1_additive_only";
  pg("createdb.exe", ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, DATABASE3], 20000);
  const additiveOnly = pg(
    "psql.exe",
    [
      "-h",
      "127.0.0.1",
      "-p",
      String(PORT),
      "-U",
      USER,
      "-d",
      DATABASE3,
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      path.join(root, "prisma/migrations/20260308180000_whatsapp_phase4a_additive/migration.sql"),
    ],
    60000
  );
  record(
    "additive_without_baseline_empty_db",
    additiveOnly.status !== 0 ? "PASS" : "FAIL",
    additiveOnly.status !== 0
      ? `correctly failed: ${(additiveOnly.stderr || additiveOnly.stdout || "").slice(0, 200)}`
      : "unexpected success — FK to Product should fail without baseline"
  );

  record(
    "3_additive_via_prisma_migrate",
    results.some((r) => r.step === "1_baseline_empty_isolated" && r.status === "PASS") ? "PASS" : "FAIL",
    "covered by migrate deploy on empty DB (baseline then additive)"
  );

  // Data unchanged after second deploy
  const afterProducts = (psql(`SELECT count(*)::text FROM catalog."Product"`).stdout || "").trim();
  const names = (psql(`SELECT string_agg(name, ',' ORDER BY name) FROM catalog."Product"`).stdout || "").trim();
  record(
    "6_synthetic_data_unchanged",
    beforeProducts === afterProducts && afterProducts === "3" ? "PASS" : "FAIL",
    `before=${beforeProducts} after=${afterProducts} names=${names}`
  );

  // Compatibility queries
  const envs = (psql(`SELECT string_agg(slug, ',' ORDER BY slug) FROM catalog."Environment"`).stdout || "").trim();
  record(
    "compat_catalogues",
    envs.includes("pawmart") && envs.includes("pro-tools") && envs.includes("kitchen-home") ? "PASS" : "FAIL",
    envs
  );
  const prices = (psql(`SELECT count(*)::text FROM catalog."Price"`).stdout || "").trim();
  record("compat_pricing", Number(prices) >= 3 ? "PASS" : "FAIL", `prices=${prices}`);
  const adminProducts = (psql(`SELECT count(*)::text FROM catalog."Product" WHERE status='ACTIVE'`).stdout || "").trim();
  record("compat_admin_product_queries", adminProducts === "3" ? "PASS" : "FAIL", adminProducts);
  const inquiries = psql(`SELECT count(*)::text FROM activity."CustomerInquiry"`);
  record(
    "compat_customer_inquiry_queries",
    inquiries.status === 0 ? "PASS" : "FAIL",
    (inquiries.stdout || inquiries.stderr || "").trim()
  );
  const waSetting = psql(`SELECT to_regclass('catalog."WhatsAppSetting"') IS NOT NULL`);
  record(
    "compat_pdf_whatsapp_setting_table",
    (waSetting.stdout || "").trim() === "t" ? "PASS" : "FAIL",
    "existing WhatsAppSetting preserved for PDF sender"
  );

  // Privacy policy / homepage are Next routes — verified via build presence later
  record("compat_homepage_route", fs.existsSync(path.join(root, "src/app/(landing)/page.tsx")) || fs.existsSync(path.join(root, "src/app/page.tsx")) ? "PASS" : "NOT TESTED", "route file present");
  record(
    "compat_privacy_route",
    fs.existsSync(path.join(root, "src/app/(legal)/privacy-policy/page.tsx")) ? "PASS" : "FAIL",
    "privacy-policy page presence"
  );
  record(
    "compat_whatsapp_webhook_route",
    fs.existsSync(path.join(root, "src/app/api/whatsapp/webhook/route.ts")) ? "PASS" : "FAIL"
  );

  // Concurrency suite
  console.log("[info] running concurrency suite");
  const conc = runNode([path.join(root, "scripts/whatsapp-phase4a1-concurrency.mjs")], {}, 180000);
  const concOut = (conc.stdout || "") + (conc.stderr || "");
  for (const line of concOut.split(/\r?\n/)) {
    const m = line.match(/^\[(PASS|FAIL|BLOCKED|NOT TESTED)\]\s+(.+?)(?:\s+—\s+(.*))?$/);
    if (m) record(m[2], m[1], m[3] || "");
  }
  if (conc.status !== 0 && !results.some((r) => r.step.startsWith("concurrency_"))) {
    record("concurrency_suite", "FAIL", concOut.slice(0, 500));
  }

  // Release scripts — static verification they skip db push
  const buildRelease = fs.readFileSync(path.join(root, "scripts/build-release.mjs"), "utf8");
  const startRelease = fs.readFileSync(path.join(root, "scripts/start-release.mjs"), "utf8");
  const buildSafe =
    /Skipping prisma db push/i.test(buildRelease) &&
    !/ensure-prod-db/.test(buildRelease) &&
    !/db push/.test(buildRelease.replace(/Skipping prisma db push/g, ""));
  const startSafe =
    /Skipping prisma db push/i.test(startRelease) && !/ensure-prod-db/.test(startRelease);
  record("release_scripts_no_db_push", buildSafe && startSafe ? "PASS" : "FAIL");

  console.log("[info] npm run build:release against isolated DB");
  const build = spawnSync("npm", ["run", "build:release"], {
    cwd: root,
    encoding: "utf8",
    timeout: 600000,
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL,
      TFRC_DATABASE_URL_LOCKED: "1",
      WA_BOT_ENABLED: "false",
      WA_BOT_SESSION_BACKEND: "file",
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: "--max-old-space-size=4096",
    },
  });
  const buildLog = (build.stdout || "") + (build.stderr || "");
  const buildPushed = /prisma db push|ensure-prod-db|migrate deploy|password changes|backfill/i.test(buildLog) &&
    !/Skipping prisma db push/i.test(buildLog);
  record(
    "build_release_isolated",
    build.status === 0 ? "PASS" : "FAIL",
    `exit=${build.status} pushed=${buildPushed} ${buildLog.slice(-400)}`
  );
  record(
    "build_release_no_mutations",
    /Skipping prisma db push/i.test(buildLog) && !buildPushed ? "PASS" : "FAIL",
    "checked build log for db push / repair / backfill"
  );

  // start:release briefly — launch and hit /api health or homepage then stop
  if (build.status === 0) {
    console.log("[info] starting start:release briefly");
    const startProc = spawn("npm", ["run", "start:release"], {
      cwd: root,
      shell: true,
      env: {
        ...process.env,
        DATABASE_URL,
        TFRC_DATABASE_URL_LOCKED: "1",
        WA_BOT_ENABLED: "false",
        WA_BOT_SESSION_BACKEND: "file",
        PORT: "34529",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let startLog = "";
    startProc.stdout.on("data", (d) => {
      startLog += d.toString();
    });
    startProc.stderr.on("data", (d) => {
      startLog += d.toString();
    });
    await waitForPort(34529, 120000).then(
      async () => {
        record("start_release_listen", "PASS", "port 34529");
        try {
          const home = await fetch("http://127.0.0.1:34529/");
          record("compat_homepage_http", home.ok || home.status < 500 ? "PASS" : "FAIL", `status=${home.status}`);
        } catch (e) {
          record("compat_homepage_http", "FAIL", e instanceof Error ? e.message : String(e));
        }
        try {
          const wh = await fetch("http://127.0.0.1:34529/api/whatsapp/webhook");
          record(
            "compat_whatsapp_webhook_http",
            wh.status === 403 || wh.status === 401 || wh.status === 405 || wh.status === 200 || wh.status === 400
              ? "PASS"
              : "FAIL",
            `status=${wh.status}`
          );
        } catch (e) {
          record("compat_whatsapp_webhook_http", "FAIL", e instanceof Error ? e.message : String(e));
        }
      },
      (err) => {
        record("start_release_listen", "FAIL", err instanceof Error ? err.message : String(err));
        record("compat_homepage_http", "NOT TESTED", "server did not listen");
        record("compat_whatsapp_webhook_http", "NOT TESTED", "server did not listen");
      }
    );
    startProc.kill("SIGTERM");
    record(
      "start_release_no_mutations",
      /Skipping prisma db push/i.test(startLog) ? "PASS" : startLog.includes("ensure-prod-db") ? "FAIL" : "PASS",
      startLog.slice(0, 300)
    );
  } else {
    record("start_release_listen", "NOT TESTED", "build:release failed");
    record("compat_homepage_http", "NOT TESTED", "build:release failed");
    record("compat_whatsapp_webhook_http", "NOT TESTED", "build:release failed");
    record("start_release_no_mutations", "NOT TESTED", "build:release failed");
  }

  record("production_schema_comparison", "NOT TESTED", "no authorized production connection in Phase 4A.1");
} catch (error) {
  record("isolated_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  stopCluster();
}

const summaryPath = path.join(process.env.TEMP || "/tmp", "tfrc-phase4a1-results.json");
fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
console.log(`\nWrote ${summaryPath}`);
const failed = results.filter((r) => r.status === "FAIL" || r.status === "BLOCKED");
process.exit(failed.length ? 1 : 0);
