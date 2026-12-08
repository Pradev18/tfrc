# WhatsApp / storefront dependency & application security audit

Updated: 2026-12-08 (final local release freeze)

## Production-pruned audit (authoritative for Hostinger runtime)

After `npm ci` + prune with `.npmrc production=false` temporarily removed (`TFRC_PRUNE_DEV=1` path):

| Severity | Count |
|----------|-------|
| critical | **0** |
| high | **1** (zod GHSA only) |
| moderate | 0 |
| **total** | **1** |

Evidence script: `scripts/verify-prod-dep-exclusion.mjs` — vitest/tinypool **absent** after prune; xlsx **0.20.3** retained.

Workspace `npm audit --omit=dev` without prune still lists vitest/tinypool because `.npmrc` forces a full install for Next/Prisma tooling. That is **not** the Hostinger runtime tree when prune is applied after build.

## Before → after (this release track)

| Stage | Total | Critical | High | Moderate |
|-------|-------|----------|------|----------|
| Pre-remediation (earlier session) | 16 | 2 | 12 | 2 |
| Mid-remediation (overrides + nodemailer) | 5 | 2 | 2 | 1 |
| **Final (SheetJS CE 0.20.3 + pruned prod tree)** | **1** | **0** | **1** | **0** |

## Remediations applied

| Item | Change | Evidence |
|------|--------|----------|
| SheetJS / xlsx | Vendored official CE **0.20.3** from `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` as `file:vendor/xlsx-0.20.3.tgz` | Integrity `sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==`; Apache-2.0; fixes GHSA-4r6h-8v6p-xvw6 (&lt;0.19.3) and GHSA-5pgg-2g8v-p4x9 (&lt;0.20.2) |
| nodemailer | `10.6.4` + override; SMTP `disableFileAccess`/`disableUrlAccess` | Advisories patched ≥9.0.1 |
| Next nested postcss | override `8.5.34` | Avoids Next 16 |
| Prisma CLI effect / deepmerge-ts | overrides `3.22.6` / `8.0.2` | generate/validate PASS |
| brace-expansion | override `1.1.21` | Safe |
| vitest/tinypool | Hostinger build prune via `TFRC_PRUNE_DEV=1` | Lockfile `dev: true`; no `src/` imports; removed after prune |
| Public Zod DoS surface | Inquiry 64 KiB + events `.max(100)`; store events 16 KiB + field maxima | Addresses rejected-CVE scenario |

## Residual finding — zod (high GHSA, rejected CVE)

| Field | Value |
|-------|-------|
| Package | zod **3.25.76** (pinned) |
| Advisory | GHSA-mrhx-c7xc-m3w5 |
| CVE | CVE-2023-54404 — **Rejected** (VulnCheck): expected validator behaviour when unbounded input reaches Zod without an application size limit |
| Patched npm line | 4.6.6+ only (major). No Zod 3 backport (maintainer closed 3.25.77) |
| Production reachability | Public inquiry + store event routes (capped); login-approval schemas already bounded |
| Why not Zod 4 | Breaking change across schemas / `@hookform/resolvers`; upgrade does not fix unbounded arrays without `.max()` / body limits |
| Mitigation | Request byte caps + array/field maxima on public routes |
| Owner decision | Acknowledge residual `npm audit` high exit code **or** fund a separate Zod 4 migration project |

**This audit does not auto-accept residual risk for the business owner.** For local release, the finding is treated as **mitigated + CVE-rejected**, not as an unpatched exploitable SheetJS-class defect.

## Application controls (final)

| Control | Status |
|---------|--------|
| Webhook HMAC + size limit (512 KiB) | PASS |
| WA_BOT_ENABLED fail-closed | PASS |
| Test recipient allowlist when enabled | PASS |
| Staff messaging default off / mocked | PASS |
| Marketing dispatch | PASS (prep only; no send path) |
| Admin session + user id for mutations | PASS |
| Eligibility fail-closed + content hash | PASS |
| Cart / inquiry / repeat-order isolation | PASS |
| Checkout idempotency | PASS (isolated PG) |
| Secret omission from readiness | PASS |

## Overrides still in force

```json
"overrides": {
  "brace-expansion": "1.1.21",
  "nodemailer": "10.6.4",
  "next": { "postcss": "8.5.34" },
  "@prisma/config": { "effect": "3.22.6", "deepmerge-ts": "8.0.2" }
}
```

## Verdict

| Question | Answer |
|----------|--------|
| Unresolved exploitable critical in pruned production tree? | **No** |
| Unresolved exploitable high (xlsx)? | **Remediated** (CE 0.20.3) |
| Residual high GHSA (zod)? | **Yes — mitigated; CVE rejected; owner acknowledgment required for audit purity** |
| Production security release without external gates? | **NOT APPROVED** (schema/migrate/Meta/deploy still external) |
