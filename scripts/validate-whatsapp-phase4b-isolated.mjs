/**
 * Phase 4B isolated validation: migrate + DB integration + release + HTTP regression.
 * Disposable PostgreSQL 18 on 127.0.0.1:54329 only.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54329;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_phase4b";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-4b-${process.pid}`);
const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-4b-${process.pid}`);
const DATABASE_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}?schema=public`;
const PEPPER = "phase4b-isolated-pepper-32chars!!";
const results = [];

function record(step, status, detail = "") {
  results.push({ step, status, detail: String(detail).slice(0, 600) });
  console.log(`[${status}] ${step}${detail ? ` — ${String(detail).slice(0, 180)}` : ""}`);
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

function psql(sql) {
  return pg("psql.exe", [
    "-h",
    "127.0.0.1",
    "-p",
    String(PORT),
    "-U",
    USER,
    "-d",
    DATABASE,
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
  const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-4b-pw-${process.pid}.txt`);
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
    `\nlisten_addresses = '127.0.0.1'\nport = ${PORT}\nshared_buffers = 128MB\n`
  );
  pg("pg_ctl.exe", ["-D", clusterDir, "-l", path.join(clusterDir, "pg.log"), "-o", `-p ${PORT}`, "start"], 15000);
  await waitForPort(PORT, 30000);
  const createdb = pg("createdb.exe", ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, DATABASE], 20000);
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

function assertLoopback() {
  const result = psql(
    "SELECT inet_server_addr()::text || '|' || current_database() || '|' || current_user || '|' || inet_server_port()::text"
  );
  if (result.status !== 0) throw new Error(result.stderr || "identity failed");
  const [addr, db, usr, port] = (result.stdout || "").trim().split("|");
  if (!(addr || "").startsWith("127.0.0.1")) throw new Error(`non-loopback ${addr}`);
  if (db !== DATABASE || usr !== USER || port !== String(PORT)) throw new Error("identity mismatch");
  return { addr, db, usr, port };
}

function seedStorefront() {
  const r = psql(`
INSERT INTO catalog."Environment" (id, name, slug, status, "sortOrder", "createdAt", "updatedAt")
VALUES
  ('env_paw', 'PawMart', 'pawmart', 'ACTIVE', 1, NOW(), NOW()),
  ('env_pro', 'Pro Tools', 'pro-tools', 'ACTIVE', 2, NOW(), NOW()),
  ('env_kit', 'Kitchen & Home', 'kitchen-home', 'ACTIVE', 3, NOW(), NOW());
INSERT INTO catalog."Product" (
  id, "environmentId", "productId", sku, name, slug, status, "isVariantPrimary", "createdAt", "updatedAt"
) VALUES
  ('prod_paw_1', 'env_paw', 'PM001', 'PM-SKU-1', 'Iso Dog Food', 'iso-dog-food', 'ACTIVE', true, NOW(), NOW()),
  ('prod_pro_1', 'env_pro', 'PT001', 'PT-SKU-1', 'Iso Drill', 'iso-drill', 'ACTIVE', true, NOW(), NOW()),
  ('prod_kit_1', 'env_kit', 'KH001', 'KH-SKU-1', 'Iso Pan', 'iso-pan', 'ACTIVE', true, NOW(), NOW());
INSERT INTO catalog."Price" (id, "productId", amount, currency, type, "createdAt", "updatedAt")
VALUES
  ('price_1', 'prod_paw_1', 25.5, 'QAR', 'REGULAR', NOW(), NOW()),
  ('price_2', 'prod_pro_1', 199.0, 'QAR', 'REGULAR', NOW(), NOW()),
  ('price_3', 'prod_kit_1', 45.0, 'QAR', 'REGULAR', NOW(), NOW());
`);
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || "seed failed");
}

try {
  console.log("[info] Phase 4B isolated cluster");
  await startCluster();
  record("isolated_identity", "PASS", JSON.stringify(assertLoopback()));

  const deploy = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 300000,
      env: {
        ...process.env,
        DATABASE_URL,
        NODE_OPTIONS: "--max-old-space-size=4096",
      },
    }
  );
  record(
    "migrate_deploy",
    deploy.status === 0 ? "PASS" : "FAIL",
    (deploy.stdout || deploy.stderr || "").slice(0, 300)
  );
  if (deploy.status !== 0) throw new Error("migrate deploy failed");

  seedStorefront();
  record("synthetic_seed", "PASS");

  console.log("[info] DB integration suite");
  const integ = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/whatsapp-phase4b-db-integration.ts"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 180000,
      shell: false,
      env: {
        ...process.env,
        DATABASE_URL,
        WA_BOT_CUSTOMER_PEPPER: PEPPER,
        WA_BOT_SESSION_BACKEND: "database",
        WA_BOT_ENABLED: "true",
        NODE_OPTIONS: "--max-old-space-size=4096",
      },
    }
  );
  const integOut = (integ.stdout || "") + (integ.stderr || "");
  for (const line of integOut.split(/\r?\n/)) {
    const m = line.match(/^\[(PASS|FAIL|BLOCKED|NOT TESTED)\]\s+(.+?)(?:\s+—\s+(.*))?$/);
    if (m) record(m[2], m[1], m[3] || "");
  }
  if (integ.status !== 0 && !results.some((r) => r.step.startsWith("integration_"))) {
    record("integration_suite", "FAIL", integOut.slice(0, 500));
  }

  const pdf = spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/whatsapp-phase4b-pdf-smoke.ts"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 120000,
      shell: false,
      env: { ...process.env, DATABASE_URL, NODE_OPTIONS: "--max-old-space-size=4096" },
    }
  );
  const pdfOut = (pdf.stdout || "") + (pdf.stderr || "");
  const pdfLine = pdfOut.split(/\r?\n/).find((line) => line.includes("regression_pdf_render"));
  if (pdfLine) {
    const m = pdfLine.match(/^\[(PASS|FAIL)\]\s+(.+?)(?:\s+—\s+(.*))?$/);
    if (m) record(m[2], m[1], m[3] || "");
  } else {
    record("regression_pdf_render", pdf.status === 0 ? "PASS" : "FAIL", pdfOut.slice(0, 400));
  }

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
  record(
    "build_release",
    build.status === 0 ? "PASS" : "FAIL",
    `exit=${build.status} ${(buildLog || "").slice(-250)}`
  );
  record(
    "build_release_no_db_push",
    /Skipping prisma db push/i.test(buildLog) ? "PASS" : "FAIL"
  );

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
        PORT: "34530",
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
    await waitForPort(34530, 120000).then(
      async () => {
        record("start_release_listen", "PASS");
        const checks = [
          ["regression_homepage_http", "http://127.0.0.1:34530/"],
          ["regression_catalogue_pawmart_http", "http://127.0.0.1:34530/pawmart"],
          ["regression_catalogue_pro_tools_http", "http://127.0.0.1:34530/pro-tools"],
          ["regression_catalogue_kitchen_http", "http://127.0.0.1:34530/kitchen-home"],
          [
            "regression_product_detail_http",
            "http://127.0.0.1:34530/pawmart/product/iso-dog-food",
          ],
          ["regression_privacy_http", "http://127.0.0.1:34530/privacy-policy"],
          ["regression_webhook_http", "http://127.0.0.1:34530/api/whatsapp/webhook"],
        ];
        for (const [name, url] of checks) {
          try {
            const res = await fetch(url);
            const ok =
              name === "regression_webhook_http"
                ? res.status === 403 || res.status === 405 || res.status === 200
                : res.status < 500;
            record(name, ok ? "PASS" : "FAIL", `status=${res.status}`);
          } catch (error) {
            record(name, "FAIL", error instanceof Error ? error.message : String(error));
          }
        }
      },
      (err) => {
        record("start_release_listen", "FAIL", err instanceof Error ? err.message : String(err));
      }
    );
    startProc.kill("SIGTERM");
    record(
      "start_release_no_db_push",
      /Skipping prisma db push/i.test(startLog) ? "PASS" : "FAIL",
      startLog.slice(0, 200)
    );
  } else {
    record("start_release_listen", "NOT TESTED", "build failed");
  }

  record("production_migration", "NOT TESTED", "unauthorized");
  record("production_neon_connection", "NOT TESTED", "forbidden by Phase 4B rules");
} catch (error) {
  record("isolated_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  stopCluster();
}

const summaryPath = path.join(process.env.TEMP || "/tmp", "tfrc-phase4b-results.json");
fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
console.log(`\nWrote ${summaryPath}`);
process.exit(results.some((r) => r.status === "FAIL" || r.status === "BLOCKED") ? 1 : 0);
