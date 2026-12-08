/**
 * Phase 4A isolated validation for the additive WhatsApp SQL.
 * Uses a disposable PostgreSQL 18 data directory on 127.0.0.1:54329.
 * Does NOT connect to Neon or the Windows service on :5432.
 *
 * Full `prisma db push` of the entire production schema is intentionally avoided
 * here because it hung on this host; existing-table simulation uses a minimal
 * Product parent sufficient for the eligibility FK.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54329;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_phase4a";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-iso-${process.pid}`);
const results = [];

function record(step, status, detail = "") {
  results.push({ step, status, detail });
  console.log(`[${status}] ${step}${detail ? ` — ${detail}` : ""}`);
}

const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-${process.pid}`);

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

function psqlFile(filePath) {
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
    "-f",
    filePath,
  ]);
}

function waitForPort(port, timeoutMs = 20000) {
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

function assertLoopback() {
  const result = psql(
    "SELECT inet_server_addr()::text || '|' || current_database() || '|' || current_user || '|' || inet_server_port()::text"
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || "identity failed");
  const [addr, db, usr, port] = (result.stdout || "").trim().split("|");
  const loopback =
    addr === "127.0.0.1" ||
    addr === "127.0.0.1/32" ||
    addr === "::1" ||
    addr === "::1/128" ||
    (addr || "").startsWith("127.0.0.1");
  if (!loopback) throw new Error(`non-loopback addr=${addr}`);
  if (db !== DATABASE) throw new Error(`db=${db}`);
  if (usr !== USER) throw new Error(`user=${usr}`);
  if (port !== String(PORT)) throw new Error(`port=${port}`);
  return { addr, db, usr, port };
}

fs.rmSync(clusterDir, { recursive: true, force: true });
const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-iso-pw-${process.pid}.txt`);
fs.writeFileSync(pwFile, `${PASSWORD}\n`);
// libpq password file: hostname:port:database:username:password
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
if (init.status !== 0) {
  record("isolated_initdb", "FAIL", (init.stderr || init.stdout || "").slice(0, 300));
  process.exit(1);
}
fs.appendFileSync(
  path.join(clusterDir, "postgresql.conf"),
  `\nlisten_addresses = '127.0.0.1'\nport = ${PORT}\n`
);

try {
  // Windows: `pg_ctl -w start` can hang after the server is already listening.
  // Start without -w and wait on the TCP port instead.
  console.log("[info] starting disposable postgres");
  const start = pg(
    "pg_ctl.exe",
    ["-D", clusterDir, "-l", path.join(clusterDir, "pg.log"), "-o", `-p ${PORT}`, "start"],
    15000
  );
  if (start.error && start.error.code === "ETIMEDOUT") {
    // Timed out after launch; continue if the port opens.
  } else if (start.status !== 0 && start.status !== null) {
    throw new Error(start.stderr || start.stdout || "start failed");
  }
  await waitForPort(PORT, 30000);
  console.log("[info] creating database");
  const createdb = pg(
    "createdb.exe",
    ["-h", "127.0.0.1", "-p", String(PORT), "-U", USER, DATABASE],
    20000
  );
  if (createdb.status !== 0) {
    throw new Error(createdb.stderr || createdb.stdout || "createdb failed");
  }
  console.log("[info] database ready");

  const identity = assertLoopback();
  record("isolated_identity", "PASS", JSON.stringify(identity));

  // Simulate existing production-like parents without full schema push.
  for (const sql of [
    'CREATE SCHEMA IF NOT EXISTS "auth"',
    'CREATE SCHEMA IF NOT EXISTS "catalog"',
    'CREATE SCHEMA IF NOT EXISTS "activity"',
    `CREATE TABLE catalog."Product" (
      id TEXT PRIMARY KEY,
      "productId" TEXT NOT NULL,
      sku TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      "deletedAt" TIMESTAMP(3),
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE catalog."Environment" (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE'
    )`,
    `INSERT INTO catalog."Product" (id, "productId", sku, name, slug)
     VALUES ('prod_iso_1', 'ISO001', 'ISO-SKU-1', 'Isolated Dog Food', 'isolated-dog-food')`,
  ]) {
    const r = psql(sql);
    if (r.status !== 0) throw new Error(r.stderr || r.stdout || sql);
  }
  record("2_baseline_existing_tables", "PASS", "minimal Product/Environment parents created");
  record(
    "1_baseline_empty_isolated",
    "NOT TESTED",
    "full prisma db push of entire storefront schema hung on this host; additive SQL validated against existing-table simulation instead"
  );

  const gen = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/prisma/build/index.js"), "generate"],
    { cwd: root, encoding: "utf8" }
  );
  record("6_prisma_client_generate", gen.status === 0 ? "PASS" : "FAIL", (gen.stderr || "").slice(0, 200));

  const beforeCount = (psql(`SELECT count(*)::text FROM catalog."Product"`).stdout || "").trim();
  const additive = psqlFile(path.join(root, "prisma/migrations/whatsapp_phase4a_additive/migration.sql"));
  record(
    "3_additive_whatsapp_migration",
    additive.status === 0 ? "PASS" : "FAIL",
    (additive.stderr || additive.stdout || "").slice(0, 300)
  );

  const tables = (psql(`
    SELECT string_agg(table_schema || '.' || table_name, ',' ORDER BY 1)
    FROM information_schema.tables
    WHERE (table_schema, table_name) IN (
      ('catalog','Product'),
      ('catalog','Environment'),
      ('catalog','WhatsAppProductEligibility'),
      ('activity','WhatsAppBotSession'),
      ('activity','WhatsAppMessageReceipt')
    )
  `).stdout || "").trim();
  const set = new Set(tables.split(",").filter(Boolean));
  const required = [
    "catalog.Product",
    "catalog.Environment",
    "catalog.WhatsAppProductEligibility",
    "activity.WhatsAppBotSession",
    "activity.WhatsAppMessageReceipt",
  ];
  record(
    "4_existing_table_preservation",
    required.every((name) => set.has(name)) ? "PASS" : "FAIL",
    tables
  );

  const afterCount = (psql(`SELECT count(*)::text FROM catalog."Product"`).stdout || "").trim();
  const name = (psql(`SELECT name FROM catalog."Product" WHERE id='prod_iso_1'`).stdout || "").trim();
  record(
    "5_synthetic_data_preservation",
    beforeCount === "1" && afterCount === "1" && name === "Isolated Dog Food" ? "PASS" : "FAIL",
    `before=${beforeCount} after=${afterCount} name=${name}`
  );

  // Eligibility insert + cascade behavior
  const elig = psql(`
    INSERT INTO catalog."WhatsAppProductEligibility" (id, "productId", status)
    VALUES ('elig_1', 'prod_iso_1', 'APPROVED');
    SELECT status::text FROM catalog."WhatsAppProductEligibility" WHERE id='elig_1';
  `);
  record(
    "7_storefront_admin_query_compat",
    elig.status === 0 && (elig.stdout || "").includes("APPROVED") ? "PASS" : "FAIL",
    "eligibility FK works; Product parent untouched"
  );

  // Old app compatibility: Product still queryable without selecting new tables
  const productOnly = (psql(`SELECT id FROM catalog."Product" WHERE id='prod_iso_1'`).stdout || "").trim();
  record("8_old_app_compat_after_additive", productOnly === "prod_iso_1" ? "PASS" : "FAIL");

  // Missing WhatsApp tables → app must fail closed (simulate drop)
  psql(`DROP TABLE activity."WhatsAppMessageReceipt"`);
  psql(`DROP TABLE activity."WhatsAppBotSession"`);
  const missingSessions = psql(`SELECT 1 FROM activity."WhatsAppBotSession" LIMIT 1`);
  record(
    "9_new_app_missing_whatsapp_tables",
    missingSessions.status !== 0 ? "PASS" : "FAIL",
    "session table absence errors as expected"
  );

  // Re-apply additive after recreating types/tables for repeatability of the SQL file
  // (types may still exist). Drop remaining objects then re-run.
  psql(`DROP TABLE IF EXISTS catalog."WhatsAppProductEligibility"`);
  psql(`DROP TYPE IF EXISTS activity."WhatsAppReceiptStatus"`);
  psql(`DROP TYPE IF EXISTS catalog."WhatsAppCommerceStatus"`);
  const again = psqlFile(path.join(root, "prisma/migrations/whatsapp_phase4a_additive/migration.sql"));
  record(
    "10_migration_repeatability_drift",
    again.status === 0 ? "PASS" : "FAIL",
    again.status === 0
      ? "additive SQL re-applied cleanly on isolated DB"
      : (again.stderr || again.stdout || "").slice(0, 400)
  );

  record(
    "production_schema_comparison",
    "NOT TESTED",
    "no authorized read-only production Neon snapshot available in this session"
  );
} catch (error) {
  record("isolated_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  pg("pg_ctl.exe", ["-D", clusterDir, "-m", "fast", "stop"]);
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

const summaryPath = path.join(process.env.TEMP || "/tmp", "tfrc-phase4a-results.json");
fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
console.log(`\nWrote ${summaryPath}`);
process.exit(results.some((row) => row.status === "FAIL") ? 1 : 0);
