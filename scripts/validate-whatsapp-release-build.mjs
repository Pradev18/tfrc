/**
 * Disposable PG + migrate + build:release + start:release + HTTP smoke.
 * Loopback only. No production Neon.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54332;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_build";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-build-${process.pid}`);
const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-build-${process.pid}`);
const DATABASE_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}?schema=public`;
const results = [];

function record(step, status, detail = "") {
  results.push({ step, status, detail: String(detail).slice(0, 600) });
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

function waitForPort(port, timeoutMs = 120000) {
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
        else setTimeout(tryOnce, 200);
      });
    };
    tryOnce();
  });
}

async function startCluster() {
  fs.rmSync(clusterDir, { recursive: true, force: true });
  const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-build-pw-${process.pid}.txt`);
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
    `\nlisten_addresses = '127.0.0.1'\nport = ${PORT}\n`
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

try {
  await startCluster();
  record("build_cluster", "PASS");

  const migrate = spawnSync(
    process.execPath,
    [path.join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 300000,
      env: { ...process.env, DATABASE_URL, NODE_OPTIONS: "--max-old-space-size=4096" },
    }
  );
  record("migrate_deploy", migrate.status === 0 ? "PASS" : "FAIL", (migrate.stdout || migrate.stderr || "").slice(0, 300));
  if (migrate.status !== 0) throw new Error("migrate failed");

  const seed = pg("psql.exe", [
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
    "-c",
    `INSERT INTO catalog."Environment" (id, name, slug, status, "sortOrder", "createdAt", "updatedAt")
     VALUES
       ('env_paw', 'PawMart', 'pawmart', 'ACTIVE', 1, NOW(), NOW()),
       ('env_pro', 'Pro Tools', 'pro-tools', 'ACTIVE', 2, NOW(), NOW()),
       ('env_kit', 'Kitchen & Home', 'kitchen-home', 'ACTIVE', 3, NOW(), NOW())
     ON CONFLICT (id) DO NOTHING;`,
  ]);
  record("seed_env", seed.status === 0 ? "PASS" : "FAIL", seed.stderr || "");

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
  record("build_release", build.status === 0 ? "PASS" : "FAIL", buildLog.slice(-400));
  record("build_release_no_db_push", /Skipping prisma db push/i.test(buildLog) ? "PASS" : "FAIL");
  if (build.status !== 0) throw new Error("build failed");

  const startProc = spawn("npm", ["run", "start:release"], {
    cwd: root,
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL,
      TFRC_DATABASE_URL_LOCKED: "1",
      WA_BOT_ENABLED: "false",
      WA_BOT_SESSION_BACKEND: "file",
      PORT: "34532",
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

  await waitForPort(34532, 180000);
  record("start_release_listen", "PASS");
  record("start_release_no_db_push", /Skipping prisma db push/i.test(startLog) ? "PASS" : "FAIL");

  const checks = [
    ["/", "homepage"],
    ["/pawmart", "pawmart"],
    ["/pro-tools", "pro_tools"],
    ["/kitchen-home", "kitchen"],
    ["/privacy-policy", "privacy"],
    ["/terms-of-service", "terms"],
    ["/data-deletion", "data_deletion"],
    ["/admin", "admin"],
    ["/admin/whatsapp-eligibility", "wa_eligibility"],
    ["/admin/whatsapp-customers", "wa_customers"],
    ["/admin/whatsapp-marketing", "wa_marketing"],
    ["/api/whatsapp/webhook", "webhook"],
  ];
  for (const [pathName, label] of checks) {
    try {
      const res = await fetch(`http://127.0.0.1:34532${pathName}`, { redirect: "manual" });
      const ok =
        label === "webhook" ? [200, 403, 405].includes(res.status) : res.status < 500;
      record(`http_${label}`, ok ? "PASS" : "FAIL", `status=${res.status}`);
    } catch (error) {
      record(`http_${label}`, "FAIL", error instanceof Error ? error.message : String(error));
    }
  }

  startProc.kill("SIGTERM");
} catch (error) {
  record("release_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  stopCluster();
}

const out = path.join(process.env.TEMP || "/tmp", "tfrc-release-build-results.json");
fs.writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`Wrote ${out}`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
