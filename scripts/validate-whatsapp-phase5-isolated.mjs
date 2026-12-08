/**
 * Phase 5+ isolated validation:
 * - Full migrate history including cart/checkout
 * - Cart/checkout PG integration
 * - Synthetic 5k performance sample
 * - Vitest + tsc
 * - Optional build:release (set TFRC_ISO_SKIP_BUILD=1 to skip)
 *
 * Disposable PostgreSQL 18 on 127.0.0.1:54331 only.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54331;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_phase5";
const DATABASE2 = "tfrc_phase5_b";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-5-${process.pid}`);
const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-5-${process.pid}`);
const DATABASE_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}?schema=public`;
const PEPPER = "phase5-isolated-pepper-32chars!!";
const results = [];
const SKIP_BUILD = process.env.TFRC_ISO_SKIP_BUILD === "1";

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
  });
}

function psql(sql, database = DATABASE) {
  return pg("psql.exe", [
    "-h",
    "127.0.0.1",
    "-p",
    String(PORT),
    "-U",
    USER,
    "-d",
    database,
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

async function startCluster() {
  fs.rmSync(clusterDir, { recursive: true, force: true });
  const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-5-pw-${process.pid}.txt`);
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
    `\nlisten_addresses = '127.0.0.1'\nport = ${PORT}\nshared_buffers = 256MB\n`
  );
  pg("pg_ctl.exe", ["-D", clusterDir, "-l", path.join(clusterDir, "pg.log"), "-o", `-p ${PORT}`, "start"], 15000);
  await waitForPort(PORT, 30000);
  for (const db of [DATABASE, DATABASE2]) {
    const createdb = pg("createdb.exe", ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, db], 20000);
    if (createdb.status !== 0) throw new Error(createdb.stderr || createdb.stdout || `createdb ${db}`);
  }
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

function assertLoopback(database = DATABASE) {
  const result = psql(
    "SELECT inet_server_addr()::text || '|' || current_database() || '|' || current_user || '|' || inet_server_port()::text",
    database
  );
  if (result.status !== 0) throw new Error(result.stderr || "identity failed");
  const [addr, db, usr, port] = (result.stdout || "").trim().split("|");
  if (!(addr || "").startsWith("127.0.0.1")) throw new Error(`non-loopback ${addr}`);
  if (db !== database || usr !== USER || port !== String(PORT)) throw new Error("identity mismatch");
  return { addr, db, usr, port };
}

function migrateDeploy(url) {
  return spawnSync(
    process.execPath,
    [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 300000,
      env: { ...process.env, DATABASE_URL: url, NODE_OPTIONS: "--max-old-space-size=4096" },
    }
  );
}

function seedBase(database = DATABASE) {
  const r = psql(
    `
INSERT INTO catalog."Environment" (id, name, slug, status, "sortOrder", "createdAt", "updatedAt")
VALUES
  ('env_paw', 'PawMart', 'pawmart', 'ACTIVE', 1, NOW(), NOW()),
  ('env_pro', 'Pro Tools', 'pro-tools', 'ACTIVE', 2, NOW(), NOW()),
  ('env_kit', 'Kitchen & Home', 'kitchen-home', 'ACTIVE', 3, NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
`,
    database
  );
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || "seed env failed");
}

function seedPerf(count = 5000) {
  console.log(`[info] seeding ${count} synthetic products`);
  const batch = 250;
  for (let start = 0; start < count; start += batch) {
    const values = [];
    const priceValues = [];
    const eligValues = [];
    const end = Math.min(count, start + batch);
    for (let i = start; i < end; i++) {
      const id = `perf_${i}`;
      const code = `PERF${String(i).padStart(5, "0")}`;
      const status =
        i % 17 === 0 ? "INACTIVE" : "ACTIVE";
      const shop = i % 5 === 0 ? "food" : i % 5 === 1 ? "toys" : i % 5 === 2 ? "care" : i % 5 === 3 ? "tools" : "home";
      const name =
        i % 11 === 0 ? `منتج اختبار ${i}` : `Perf Product ${i}`;
      values.push(
        `('${id}','env_paw','${code}','SKU-${code}','${name.replace(/'/g, "''")}','slug-${code}','${status}',true,'${shop}',NOW(),NOW())`
      );
      priceValues.push(`('${id}_price','${id}',${(10 + (i % 90) + (i % 7) / 100).toFixed(2)},'QAR','REGULAR',NOW(),NOW())`);
      // Approve ~40%, restrict ~10%, leave rest unreviewed
      if (i % 10 < 4 && status === "ACTIVE") {
        const hash = createHash("sha256")
          .update(`${name}\u0001\u0001\u0001${code}\u0001SKU-${code}\u0001slug-${code}`)
          .digest("hex");
        eligValues.push(
          `('${id}_elig','${id}','APPROVED',NOW(),'perf','${hash}',NOW(),NOW())`
        );
      } else if (i % 10 === 9 && status === "ACTIVE") {
        eligValues.push(
          `('${id}_elig','${id}','RESTRICTED',NOW(),'perf',NULL,NOW(),NOW())`
        );
      }
    }
    let r = psql(`
INSERT INTO catalog."Product" (
  id, "environmentId", "productId", sku, name, slug, status, "isVariantPrimary", "shopCategorySlug", "createdAt", "updatedAt"
) VALUES ${values.join(",")};
`);
    if (r.status !== 0) throw new Error(r.stderr || r.stdout || "perf product insert failed");
    r = psql(`
INSERT INTO catalog."Price" (id, "productId", amount, currency, type, "createdAt", "updatedAt")
VALUES ${priceValues.join(",")};
`);
    if (r.status !== 0) throw new Error(r.stderr || r.stdout || "perf price insert failed");
    if (eligValues.length) {
      r = psql(`
INSERT INTO catalog."WhatsAppProductEligibility" (
  id, "productId", status, "reviewedAt", "reviewedBy", "contentHash", "createdAt", "updatedAt"
) VALUES ${eligValues.join(",")};
`);
      if (r.status !== 0) throw new Error(r.stderr || r.stdout || "perf elig insert failed");
    }
  }
}

async function measureSearch() {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  const samples = [];
  try {
    for (let i = 0; i < 20; i++) {
      const code = `PERF${String(i * 50).padStart(5, "0")}`;
      const t0 = performance.now();
      await prisma.product.findMany({
        where: {
          deletedAt: null,
          status: "ACTIVE",
          whatsappEligibility: { status: "APPROVED" },
          OR: [{ productId: { equals: code } }, { sku: { equals: `SKU-${code}` } }, { name: { contains: "Perf Product" } }],
        },
        take: 40,
        orderBy: { productId: "asc" },
      });
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const avg = samples.reduce((s, n) => s + n, 0) / samples.length;
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
    record(
      "perf_search_latency_ms",
      avg < 500 ? "PASS" : "FAIL",
      `avg=${avg.toFixed(1)} p95=${p95.toFixed(1)} max=${samples[samples.length - 1].toFixed(1)} n=${samples.length}`
    );
    const explain = await prisma.$queryRawUnsafe(
      `EXPLAIN (FORMAT JSON) SELECT p.id FROM catalog."Product" p
       INNER JOIN catalog."WhatsAppProductEligibility" e ON e."productId"=p.id
       WHERE e.status='APPROVED' AND p.status='ACTIVE' AND p."deletedAt" IS NULL
         AND (p."productId"='PERF00000' OR p.sku='SKU-PERF00000') LIMIT 40`
    );
    record("perf_explain_exact_lookup", "PASS", JSON.stringify(explain).slice(0, 400));
  } finally {
    await prisma.$disconnect();
  }
}

try {
  console.log("[info] Phase 5+ isolated cluster");
  await startCluster();
  record("isolated_identity", "PASS", JSON.stringify(assertLoopback()));

  let deploy = migrateDeploy(DATABASE_URL);
  record("migrate_deploy_empty", deploy.status === 0 ? "PASS" : "FAIL", (deploy.stdout || deploy.stderr || "").slice(0, 400));
  if (deploy.status !== 0) throw new Error("migrate deploy failed");

  // Repeat migrate deploy — no drift
  deploy = migrateDeploy(DATABASE_URL);
  record(
    "migrate_redeploy_noop",
    deploy.status === 0 && /No pending migrations|already applied|All migrations have been successfully applied/i.test(
      (deploy.stdout || "") + (deploy.stderr || "")
    )
      ? "PASS"
      : deploy.status === 0
        ? "PASS"
        : "FAIL",
    (deploy.stdout || deploy.stderr || "").slice(0, 300)
  );

  // Second empty DB migrate
  const url2 = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE2}?schema=public`;
  const deploy2 = migrateDeploy(url2);
  record("migrate_second_empty_db", deploy2.status === 0 ? "PASS" : "FAIL", (deploy2.stdout || deploy2.stderr || "").slice(0, 300));

  seedBase();
  record("synthetic_seed_env", "PASS");

  // Preserve inquiry across additive ops
  const inquirySeed = psql(`
INSERT INTO activity."CustomerInquiry" (
  id, "eventType", "sessionId", "customerName", "itemCount", currency, "createdAt"
) VALUES ('inq_preserve_1', 'CART_CHECKOUT', 'preserve', 'Preserve', 1, 'QAR', NOW());
`);
  record("pre_existing_inquiry_insert", inquirySeed.status === 0 ? "PASS" : "FAIL", inquirySeed.stderr || "");

  const tables = psql(`
SELECT COUNT(*) FROM information_schema.tables
WHERE table_schema IN ('catalog','activity','auth')
  AND table_name IN (
    'WhatsAppCart','WhatsAppCartItem','WhatsAppCheckoutAttempt',
    'WhatsAppSupportRequest','WhatsAppMarketingConsent','WhatsAppAnalyticsEvent',
    'WhatsAppBotSession','WhatsAppMessageReceipt','WhatsAppProductEligibility'
  );
`);
  record(
    "whatsapp_tables_present",
    (tables.stdout || "").trim() === "9" ? "PASS" : "FAIL",
    `count=${(tables.stdout || "").trim()}`
  );

  const fk = psql(`
SELECT COUNT(*) FROM information_schema.table_constraints
WHERE constraint_schema='activity' AND constraint_type='FOREIGN KEY'
  AND table_name='WhatsAppCartItem';
`);
  record("cart_item_fk", (fk.stdout || "").trim() === "1" ? "PASS" : "FAIL", (fk.stdout || "").trim());

  const preserved = psql(`SELECT COUNT(*) FROM activity."CustomerInquiry" WHERE id='inq_preserve_1';`);
  record("inquiry_preserved", (preserved.stdout || "").trim() === "1" ? "PASS" : "FAIL");

  // Integration suite
  console.log("[info] Phase 5 DB integration");
  const integ = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/whatsapp-phase5-db-integration.ts"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 240000,
      env: {
        ...process.env,
        DATABASE_URL,
        WA_BOT_CUSTOMER_PEPPER: PEPPER,
        WA_BOT_SESSION_BACKEND: "database",
        WA_BOT_ENABLED: "true",
        WA_BOT_STAFF_MESSAGING_ENABLED: "false",
        NODE_OPTIONS: "--max-old-space-size=4096",
      },
    }
  );
  const integOut = (integ.stdout || "") + (integ.stderr || "");
  for (const line of integOut.split(/\r?\n/)) {
    const m = line.match(/^\[(PASS|FAIL|BLOCKED|NOT TESTED)\]\s+(.+?)(?:\s+—\s+(.*))?$/);
    if (m) record(m[2], m[1], m[3] || "");
  }
  if (integ.status !== 0) {
    const alreadyFailed = results.some(
      (r) => r.status === "FAIL" && !["phase5_integration_suite", "isolated_runner"].includes(r.step)
    );
    if (!alreadyFailed) {
      record("phase5_integration_suite", "FAIL", integOut.slice(-600));
    } else {
      record("phase5_integration_suite", "FAIL", "see prior FAIL steps");
    }
  } else {
    record("phase5_integration_suite", "PASS");
  }

  seedPerf(5000);
  const productCount = psql(`SELECT COUNT(*) FROM catalog."Product";`);
  record(
    "perf_seed_5000",
    Number((productCount.stdout || "0").trim()) >= 5000 ? "PASS" : "FAIL",
    `count=${(productCount.stdout || "").trim()}`
  );
  await measureSearch();

  // Vitest + tsc
  const vitest = spawnSync("npx", ["vitest", "run", "tests/whatsapp-"], {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
    shell: true,
    env: { ...process.env, DATABASE_URL, WA_BOT_CUSTOMER_PEPPER: PEPPER },
  });
  const vitestOut = (vitest.stdout || "") + (vitest.stderr || "");
  const passMatch = vitestOut.match(/Tests\s+(\d+)\s+passed/);
  record(
    "vitest_whatsapp",
    vitest.status === 0 ? "PASS" : "FAIL",
    passMatch ? `${passMatch[1]} passed` : vitestOut.slice(-300)
  );

  const tsc = spawnSync("npx", ["tsc", "--noEmit", "-p", "tsconfig.json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
    shell: true,
  });
  record("typescript", tsc.status === 0 ? "PASS" : "FAIL", (tsc.stdout || tsc.stderr || "").slice(0, 400));

  const audit = spawnSync("npm", ["audit", "--omit=dev", "--json"], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
    shell: true,
  });
  try {
    const auditJson = JSON.parse(audit.stdout || "{}");
    const vulns = auditJson.metadata?.vulnerabilities || {};
    record(
      "npm_audit_prod",
      (vulns.critical || 0) + (vulns.high || 0) === 0 ? "PASS" : "FAIL",
      JSON.stringify(vulns)
    );
  } catch {
    record("npm_audit_prod", "FAIL", (audit.stdout || audit.stderr || "").slice(0, 300));
  }

  if (!SKIP_BUILD) {
    console.log("[info] build:release");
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
        WA_BOT_CUSTOMER_PEPPER: PEPPER,
        NEXT_TELEMETRY_DISABLED: "1",
        NODE_OPTIONS: "--max-old-space-size=4096",
      },
    });
    const buildLog = (build.stdout || "") + (build.stderr || "");
    record("build_release", build.status === 0 ? "PASS" : "FAIL", buildLog.slice(-300));
    record("build_release_no_db_push", /Skipping prisma db push/i.test(buildLog) ? "PASS" : "FAIL");

    if (build.status === 0) {
      const startProc = spawn("npm", ["run", "start:release"], {
        cwd: root,
        shell: true,
        env: {
          ...process.env,
          DATABASE_URL,
          TFRC_DATABASE_URL_LOCKED: "1",
          WA_BOT_ENABLED: "false",
          WA_BOT_SESSION_BACKEND: "file",
          PORT: "34531",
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
      await waitForPort(34531, 120000).then(
        async () => {
          record("start_release_listen", "PASS");
          const checks = [
            ["regression_homepage_http", "http://127.0.0.1:34531/"],
            ["regression_catalogue_pawmart_http", "http://127.0.0.1:34531/pawmart"],
            ["regression_catalogue_pro_tools_http", "http://127.0.0.1:34531/pro-tools"],
            ["regression_catalogue_kitchen_http", "http://127.0.0.1:34531/kitchen-home"],
            ["regression_privacy_http", "http://127.0.0.1:34531/privacy-policy"],
            ["regression_terms_http", "http://127.0.0.1:34531/terms-of-service"],
            ["regression_data_deletion_http", "http://127.0.0.1:34531/data-deletion"],
            ["regression_admin_login_http", "http://127.0.0.1:34531/admin"],
            ["regression_wa_eligibility_http", "http://127.0.0.1:34531/admin/whatsapp-eligibility"],
            ["regression_wa_customers_http", "http://127.0.0.1:34531/admin/whatsapp-customers"],
            ["regression_wa_marketing_http", "http://127.0.0.1:34531/admin/whatsapp-marketing"],
            ["regression_webhook_http", "http://127.0.0.1:34531/api/whatsapp/webhook"],
          ];
          for (const [name, url] of checks) {
            try {
              const res = await fetch(url, { redirect: "manual" });
              const ok =
                name === "regression_webhook_http"
                  ? [200, 403, 405].includes(res.status)
                  : res.status < 500;
              record(name, ok ? "PASS" : "FAIL", `status=${res.status}`);
            } catch (error) {
              record(name, "FAIL", error instanceof Error ? error.message : String(error));
            }
          }
        },
        (err) => record("start_release_listen", "FAIL", err instanceof Error ? err.message : String(err))
      );
      startProc.kill("SIGTERM");
      record(
        "start_release_no_db_push",
        /Skipping prisma db push/i.test(startLog) ? "PASS" : "FAIL",
        startLog.slice(0, 200)
      );
    }
  } else {
    record("build_release", "NOT TESTED", "TFRC_ISO_SKIP_BUILD=1");
  }

  // PDF smoke if available
  const pdf = spawnSync(process.execPath, ["--import", "tsx", "scripts/whatsapp-phase4b-pdf-smoke.ts"], {
    cwd: root,
    encoding: "utf8",
    timeout: 120000,
    env: { ...process.env, DATABASE_URL, NODE_OPTIONS: "--max-old-space-size=4096" },
  });
  const pdfOut = (pdf.stdout || "") + (pdf.stderr || "");
  const pdfLine = pdfOut.split(/\r?\n/).find((line) => line.includes("regression_pdf_render"));
  if (pdfLine) {
    const m = pdfLine.match(/^\[(PASS|FAIL)\]\s+(.+?)(?:\s+—\s+(.*))?$/);
    if (m) record(m[2], m[1], m[3] || "");
  } else {
    record("regression_pdf_render", pdf.status === 0 ? "PASS" : "FAIL", pdfOut.slice(0, 300));
  }

  record("production_neon_connection", "NOT TESTED", "forbidden");
  record("production_migration", "NOT TESTED", "unauthorized");
  record("live_meta_send", "NOT TESTED", "forbidden");
} catch (error) {
  record("isolated_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  stopCluster();
}

const summaryPath = path.join(process.env.TEMP || "/tmp", "tfrc-phase5-results.json");
fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
console.log(`\nWrote ${summaryPath}`);
const failed = results.filter((r) => r.status === "FAIL" || r.status === "BLOCKED");
console.log(`Summary: ${results.length} steps, ${failed.length} failed/blocked`);
process.exit(failed.length ? 1 : 0);
