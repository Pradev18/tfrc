/**
 * Authenticated admin smoke against disposable PostgreSQL.
 * Uses synthetic admin credentials only — never production sealed password.
 * Loopback only. No production Neon / Meta / WhatsApp traffic.
 */
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PG_BIN = "C:\\Program Files\\PostgreSQL\\18\\bin";
const PORT = 54333;
const APP_PORT = 34533;
const USER = "tfrc_iso";
const PASSWORD = "tfrc_iso_only";
const DATABASE = "tfrc_admin_smoke";
const clusterDir = path.join(process.env.TEMP || "/tmp", `tfrc-pg-admin-${process.pid}`);
const passFile = path.join(process.env.TEMP || "/tmp", `tfrc-pgpass-admin-${process.pid}`);
const DATABASE_URL = `postgresql://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}?schema=public`;

const SYNTH_EMAIL = "security-smoke-admin@tfrc.local";
const SYNTH_PASSWORD = `Smoke-${crypto.randomBytes(12).toString("hex")}!`;
const AUTH_SECRET = crypto.randomBytes(32).toString("hex");

const results = [];
let startProc = null;

function record(step, status, detail = "") {
  results.push({ step, status, detail: String(detail).slice(0, 800) });
  console.log(`[${status}] ${step}${detail ? ` — ${String(detail).slice(0, 220)}` : ""}`);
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
        if (Date.now() - started > timeoutMs) reject(new Error(`port ${port} timeout`));
        else setTimeout(tryOnce, 250);
      });
    };
    tryOnce();
  });
}

async function startCluster() {
  fs.rmSync(clusterDir, { recursive: true, force: true });
  const pwFile = path.join(process.env.TEMP || "/tmp", `tfrc-pg-admin-pw-${process.pid}.txt`);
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
  if (startProc) {
    try {
      startProc.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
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

function cookieJar() {
  const jar = new Map();
  return {
    store(res) {
      const raw = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
      for (const line of raw) {
        const part = String(line).split(";")[0];
        const eq = part.indexOf("=");
        if (eq > 0) jar.set(part.slice(0, eq), part.slice(eq + 1));
      }
    },
    header() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

async function login(base, cookies) {
  const csrfRes = await fetch(`${base}/api/auth/csrf`, {
    headers: { Cookie: cookies.header() },
  });
  cookies.store(csrfRes);
  const csrfJson = await csrfRes.json();
  const csrfToken = csrfJson?.csrfToken;
  if (!csrfToken) throw new Error("missing csrfToken");

  const body = new URLSearchParams({
    csrfToken,
    email: SYNTH_EMAIL,
    password: SYNTH_PASSWORD,
    callbackUrl: `${base}/admin`,
    json: "true",
  });
  const signRes = await fetch(`${base}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookies.header(),
    },
    body,
  });
  cookies.store(signRes);
  const sessionRes = await fetch(`${base}/api/auth/session`, {
    headers: { Cookie: cookies.header() },
  });
  cookies.store(sessionRes);
  const session = await sessionRes.json().catch(() => null);
  if (!session?.user?.email) {
    throw new Error(`login failed status=${signRes.status} session=${JSON.stringify(session)}`);
  }
  return session;
}

async function main() {
  await startCluster();
  record("admin_cluster", "PASS");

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
  record(
    "admin_migrate",
    migrate.status === 0 ? "PASS" : "FAIL",
    (migrate.stdout || migrate.stderr || "").slice(0, 400)
  );
  if (migrate.status !== 0) throw new Error("migrate failed");

  const passwordHash = await bcrypt.hash(SYNTH_PASSWORD, 12);
  const seedSql = `
INSERT INTO auth."Role" (id, name, description, "createdAt")
VALUES ('role_admin_smoke', 'ADMIN', 'Synthetic smoke admin role', NOW())
ON CONFLICT (name) DO UPDATE SET description = EXCLUDED.description;
INSERT INTO auth."User" (id, email, name, "passwordHash", "isActive", "createdAt", "updatedAt")
VALUES ('user_admin_smoke', '${SYNTH_EMAIL}', 'Security Smoke Admin', '${passwordHash}', true, NOW(), NOW())
ON CONFLICT (email) DO UPDATE SET "passwordHash" = EXCLUDED."passwordHash", "isActive" = true, "updatedAt" = NOW();
INSERT INTO auth."UserRole" ("userId", "roleId")
VALUES ('user_admin_smoke', (SELECT id FROM auth."Role" WHERE name = 'ADMIN' LIMIT 1))
ON CONFLICT DO NOTHING;
INSERT INTO catalog."Environment" (id, name, slug, status, "sortOrder", "createdAt", "updatedAt")
VALUES ('env_smoke', 'Smoke Mart', 'smoke-mart', 'ACTIVE', 1, NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO catalog."Product" (
  id, "productId", sku, name, slug, "environmentId", status, condition,
  "isFeatured", "isBestseller", "isNew", "isVariantPrimary", "createdAt", "updatedAt"
) VALUES (
  'prod_smoke_1', 'SMOKE-1', 'SMOKE-SKU-1', 'Smoke Test Product', 'smoke-test-product',
  'env_smoke', 'ACTIVE', 'new', false, false, false, true, NOW(), NOW()
) ON CONFLICT (id) DO NOTHING;
INSERT INTO activity."WhatsAppBotSession" (
  id, "customerKey", locale, screen, "humanTakeover", version, "expiresAt", "createdAt", "updatedAt"
) VALUES (
  'sess_smoke_1', 'smoke_customer_key_aaa', 'en', 'main', false, 1,
  NOW() + INTERVAL '1 day', NOW(), NOW()
) ON CONFLICT ("customerKey") DO NOTHING;
INSERT INTO activity."WhatsAppSupportRequest" (
  id, "customerKey", status, locale, "createdAt", "updatedAt"
) VALUES (
  'sup_smoke_1', 'smoke_customer_key_aaa', 'PENDING', 'en', NOW(), NOW()
) ON CONFLICT (id) DO NOTHING;
INSERT INTO activity."CustomerInquiry" (
  id, "eventType", "customerName", "customerPhone", "environmentSlug", "itemCount",
  "estimatedTotal", currency, "createdAt"
) VALUES (
  'inq_smoke_1', 'CART_CHECKOUT', 'Smoke Buyer', '+97400000000', 'smoke-mart', 1,
  10, 'QAR', NOW()
) ON CONFLICT (id) DO NOTHING;
`;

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
    seedSql,
  ]);
  record("admin_seed", seed.status === 0 ? "PASS" : "FAIL", seed.stderr || seed.stdout || "");
  if (seed.status !== 0) throw new Error("seed failed");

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
      AUTH_SECRET,
      NEXTAUTH_SECRET: AUTH_SECRET,
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: "--max-old-space-size=4096",
    },
  });
  record(
    "admin_build_release",
    build.status === 0 ? "PASS" : "FAIL",
    ((build.stdout || "") + (build.stderr || "")).slice(-400)
  );
  if (build.status !== 0) throw new Error("build:release failed");

  startProc = spawn("npm", ["run", "start:release"], {
    cwd: root,
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL,
      TFRC_DATABASE_URL_LOCKED: "1",
      WA_BOT_ENABLED: "false",
      WA_BOT_SESSION_BACKEND: "file",
      ADMIN_EMAIL_APPROVAL_REQUIRED: "false",
      ADMIN_PASSWORD_LOCKED: "false",
      AUTH_SECRET,
      NEXTAUTH_SECRET: AUTH_SECRET,
      NEXTAUTH_URL: `http://127.0.0.1:${APP_PORT}`,
      AUTH_TRUST_HOST: "true",
      PORT: String(APP_PORT),
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_ENV: "production",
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

  await waitForPort(APP_PORT, 180000);
  record("admin_server_listen", "PASS");

  const base = `http://127.0.0.1:${APP_PORT}`;

  // Unauthorized rejection
  for (const [label, pathName] of [
    ["eligibility", "/api/admin/whatsapp-eligibility?summary=1"],
    ["ops", "/api/admin/whatsapp-ops?view=analytics"],
    ["inquiries", "/api/admin/inquiries"],
  ]) {
    const res = await fetch(`${base}${pathName}`, { redirect: "manual" });
    record(
      `unauth_${label}`,
      res.status === 401 || res.status === 307 || res.status === 302 ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  const cookies = cookieJar();
  const session = await login(base, cookies);
  record("admin_login", "PASS", `email=${session.user.email}`);

  const pages = [
    ["/admin", "admin_home"],
    ["/admin/whatsapp-eligibility", "page_eligibility"],
    ["/admin/whatsapp-customers", "page_customers"],
    ["/admin/whatsapp-marketing", "page_marketing"],
    ["/admin/inquiries", "page_inquiries"],
  ];
  for (const [pathName, label] of pages) {
    const res = await fetch(`${base}${pathName}`, {
      redirect: "manual",
      headers: { Cookie: cookies.header() },
    });
    const html = await res.text();
    const ok =
      res.status === 200 &&
      !/Sign in|admin login|Unauthorized/i.test(html.slice(0, 2000)) &&
      html.length > 200;
    record(label, ok ? "PASS" : "FAIL", `status=${res.status} bytes=${html.length}`);
  }

  async function adminFetch(pathName, init = {}) {
    const res = await fetch(`${base}${pathName}`, {
      ...init,
      headers: {
        Cookie: cookies.header(),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers || {}),
      },
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-json */
    }
    return { res, text, json };
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-eligibility?summary=1");
    record(
      "api_eligibility_summary",
      res.status === 200 && json?.summary ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-eligibility", {
      method: "PATCH",
      body: JSON.stringify({
        productId: "prod_smoke_1",
        status: "APPROVED",
        notes: "security smoke approve",
      }),
    });
    record(
      "api_eligibility_approve",
      res.status === 200 && (json?.ok === true || json?.productId || json?.status === "APPROVED" || !json?.error)
        ? "PASS"
        : "FAIL",
      `status=${res.status} body=${JSON.stringify(json).slice(0, 200)}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-eligibility", {
      method: "PATCH",
      body: JSON.stringify({
        productIds: ["prod_smoke_1"],
        status: "RESTRICTED",
        notes: "security smoke bulk",
      }),
    });
    record(
      "api_eligibility_bulk",
      res.status === 200 && !json?.error ? "PASS" : "FAIL",
      `status=${res.status} body=${JSON.stringify(json).slice(0, 200)}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops?view=customers");
    record(
      "api_customers",
      res.status === 200 && Array.isArray(json?.customers) ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops?view=support");
    record(
      "api_support",
      res.status === 200 && Array.isArray(json?.requests) ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops", {
      method: "PATCH",
      body: JSON.stringify({
        action: "human_takeover",
        customerKey: "smoke_customer_key_aaa",
        active: true,
      }),
    });
    record(
      "api_human_takeover",
      res.status === 200 && json?.ok === true ? "PASS" : "FAIL",
      `status=${res.status} body=${JSON.stringify(json).slice(0, 200)}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops", {
      method: "PATCH",
      body: JSON.stringify({
        action: "support_status",
        id: "sup_smoke_1",
        status: "ACTIVE",
        notes: "smoke takeover",
      }),
    });
    record(
      "api_support_status",
      res.status === 200 && json?.ok === true ? "PASS" : "FAIL",
      `status=${res.status} body=${JSON.stringify(json).slice(0, 200)}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops?view=analytics&days=7");
    record(
      "api_analytics",
      res.status === 200 && json?.summary ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops?view=consent");
    record(
      "api_marketing_consent",
      res.status === 200 && Array.isArray(json?.consents) ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops?view=readiness");
    record(
      "api_readiness",
      res.status === 200 && json?.readiness ? "PASS" : "FAIL",
      `status=${res.status}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/whatsapp-ops", {
      method: "PATCH",
      body: JSON.stringify({
        action: "staff_reply_draft",
        text: "Smoke draft only — must not send",
        recipientDigits: "97400000000",
      }),
    });
    const draftOk =
      res.status === 200 &&
      json?.result?.ok === true &&
      json?.result?.mode === "mocked";
    record(
      "api_staff_reply_draft",
      draftOk ? "PASS" : "FAIL",
      `status=${res.status} body=${JSON.stringify(json).slice(0, 240)}`
    );
  }

  {
    const { res, json } = await adminFetch("/api/admin/inquiries");
    record(
      "api_inquiries",
      res.status === 200 ? "PASS" : "FAIL",
      `status=${res.status} keys=${Object.keys(json || {}).join(",")}`
    );
  }

  if (/Skipping prisma db push/i.test(startLog) || !/prisma db push/i.test(startLog)) {
    record("admin_no_db_push", "PASS");
  } else {
    record("admin_no_db_push", "FAIL", "unexpected db push in start log");
  }
}

try {
  await main();
} catch (error) {
  record("admin_runner", "FAIL", error instanceof Error ? error.message : String(error));
} finally {
  stopCluster();
}

const out = path.join(process.env.TEMP || "/tmp", "tfrc-admin-auth-smoke-results.json");
fs.writeFileSync(out, JSON.stringify(results, null, 2));
console.log(`Wrote ${out}`);
process.exit(results.some((r) => r.status === "FAIL") ? 1 : 0);
