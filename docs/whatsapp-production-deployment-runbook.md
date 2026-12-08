# WhatsApp production deployment runbook

**Do not execute production steps without explicit owner approval.**  
Companion: `docs/whatsapp-final-release-checklist.md`

## Pre-flight

1. Hostinger Git source: `https://github.com/samtfrc-projects/tfrc` branch `main` (remote name **`samtfrc`**). Do not use `origin` (`Pradev18/tfrc`) or `hostinger` (unrelated).
2. Node.js **22.x**.
3. Build: **`TFRC_PRUNE_DEV=1 npm run build`**
4. Start: **`npm start`** (Hostinger may launch standalone `server.js` itself; build stages that output)
5. First deploy: `WA_BOT_ENABLED=false`, `WA_BOT_STAFF_MESSAGING_ENABLED=false`.
6. Preserve `WHATSAPP_*` PDF sender variables and `NEXT_PUBLIC_WHATSAPP_PHONE`.
7. Owner acknowledgment of residual zod GHSA (CVE rejected) per security audit.

## Migration inventory (SHA-256 of SQL files)

| Migration | SHA-256 |
|-----------|---------|
| `20260101000000_storefront_baseline` | `3AB2404B4D6A7EE7B02D04064ADE7C4961F27A38F5221EE2E8938A262E8D50FD` |
| `20260308180000_whatsapp_phase4a_additive` | `78E8B64A4B76392E3F297EC7A2227DBBEF61FB97BBBDC76CB9D9E516F3BE48C5` |
| `20260310120000_whatsapp_phase5_cart_checkout` | `47841F6CC8C3745A139E5817FED1E87C127DC8AD05DB227B6A2633E713D4E15E` |

Prisma installed: **6.19.3**. Never `db push`, `migrate reset`, or production seed.

---

## Production schema compare — PREPARE ONLY

```bash
# 1) Identity check (READ ONLY) — confirm host + database name match Neon console
psql "$PROD_READONLY_URL" -c "SELECT current_database(), inet_server_addr(), current_user;"

# 2) List schemas / WhatsApp-related tables (metadata only)
psql "$PROD_READONLY_URL" -c "\dn"
psql "$PROD_READONLY_URL" -c "SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema IN ('auth','catalog','activity') ORDER BY 1,2;"

# 3) Local status against a disposable URL only — do NOT point migrate status at prod write creds
# After approval, with production write URL in a secured shell:
export DATABASE_URL="$PROD_WRITE_URL"   # approved window only
npx prisma migrate status
```

Never mark a mismatched baseline as applied. If drift exists, stop and write a reviewed reconciliation plan.

---

## Controlled migrate — PREPARE ONLY

```bash
# Confirm WA_BOT_ENABLED=false on Hostinger first.
export DATABASE_URL='postgresql://USER:PASSWORD@HOST/DB?sslmode=require'
npx prisma migrate status
# Review SQL under prisma/migrations/*/migration.sql
npx prisma migrate deploy
npx prisma migrate status
```

Verify existing products/inquiries still queryable; confirm new WhatsApp tables exist in `activity` / eligibility in `catalog`.

---

## Environment inventory

| Variable | Purpose | Required | Sensitive | Test | Production | When to change | Restart |
|----------|---------|----------|-----------|------|------------|----------------|---------|
| `DATABASE_URL` | Neon Postgres | Yes | Yes | Isolated PG only | Existing Neon | Never in chat logs | Yes |
| `AUTH_SECRET` | NextAuth | Yes | Yes | Local ≥32 chars | Unique prod | Rotate on incident | Yes |
| `WA_BOT_VERIFY_TOKEN` | Webhook verify | Yes for bot | Yes | Random | Random | Token rotate | Yes |
| `WA_BOT_APP_SECRET` | HMAC signature | Yes for bot | Yes | App secret | App secret | App rotate | Yes |
| `WA_BOT_ACCESS_TOKEN` | Graph send | Yes when enabled | Yes | System-user token | System-user token | Expiry/revoke | Yes |
| `WA_BOT_PHONE_NUMBER_ID` | Cloud number | Yes when enabled | No | Test ID `1533981729788854` | Prod phone ID | Number change | Yes |
| `WA_BOT_BUSINESS_ACCOUNT_ID` | WABA | Yes when enabled | No | Test `1152883940719859` | Prod WABA | WABA change | Yes |
| `WA_BOT_GRAPH_API_VERSION` | Graph path | No (default `v25.0`) | No | `v25.0` | `v25.0` (supported until Jul 2028) or verified newer | After Meta changelog review | Yes |
| `WA_BOT_ENABLED` | Master automation | Yes | No | `false` / test `true` | `false` until launch | Launch / emergency | Yes |
| `WA_BOT_STAFF_MESSAGING_ENABLED` | Admin Graph send | No | No | `false` | `false` | Separate approval | Yes |
| `WA_BOT_TEST_RECIPIENTS` | Allowlist digits | Yes while staged | No | Test handset | Staged allowlist | Rollout widen | Yes |
| `WA_BOT_SESSION_BACKEND` | `file` / `database` | Yes | No | `file` or `database` | Keep current until migrate+pepper | After migrate | Yes |
| `WA_BOT_CUSTOMER_PEPPER` | HMAC customer keys | Yes for `database` | Yes | Local only | Generated secret | Pepper rotation doc | Yes |
| `TFRC_DATA_DIR` | Persistent files | Recommended | No | Local path | `../tfrc-persistent` | Host path change | Yes |
| `WHATSAPP_CLOUD_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` | PDF sender | Existing | Yes | Unchanged | **Preserve** | PDF module only | Yes |
| `NEXT_PUBLIC_WHATSAPP_PHONE` | Click-to-chat | Existing | No | Unchanged | **Preserve** | Business number UX | Rebuild |

Generate pepper locally (do not commit):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

---

## Meta token / WABA — manual (approval only)

App ID (documented): `1151547797764943`.  
Current **test** WABA: `1152883940719859`. Test phone-number ID: `1533981729788854`. Test number: `+1 555 642 8644`.  
Production WABA / business number may differ — verify before activation.

1. Open the correct Meta Business portfolio.
2. Confirm app ownership for App ID above.
3. Confirm WhatsApp Business Account ownership (test vs production).
4. Create/identify a **system user**; assign WhatsApp assets with least privilege.
5. Generate a supported **long-lived system user token**; store only in Hostinger as `WA_BOT_ACCESS_TOKEN`.
6. Verify token (Meta token debugger / Graph `debug_token`) — tokens can expire or be revoked.
7. Verify phone-number ID and WABA ID match Hostinger env.
8. `GET /{WABA_ID}/subscribed_apps` — confirm app subscription.
9. Confirm webhook callback `https://tfrcwholesale.com/api/whatsapp/webhook` and `messages` field.
10. Correct subscription only if absent — do not automate from this repo.

Temporary test tokens for the test number are separate from production credentials.

---

## Git release (do not push without approval)

```bash
git status
git remote -v   # expect samtfrc → samtfrc-projects/tfrc
git checkout main
# stage approved files only — include vendor/xlsx-0.20.3.tgz; exclude .env
git add -A   # review carefully; unstage secrets
git commit -m "$(cat <<'EOF'
Release WhatsApp shopping automation with hardened dependencies.

EOF
)"
# Coordinate Hostinger auto-deploy before pushing:
git push samtfrc main
```

Do not force-push. Do not change remotes. Do not push to `origin`.

---

## Hostinger deploy

| Setting | Value |
|---------|--------|
| Repo | `samtfrc-projects/tfrc` |
| Branch | `main` |
| Node | 22.x |
| Root | `./` |
| Output | `.next` |
| Build | `TFRC_PRUNE_DEV=1 npm run build` |
| Start | `npm start` |

Post-deploy smoke (bot disabled): homepage, PawMart, Pro Tools, Kitchen & Home, admin redirect, legal pages, webhook 403 without signature, PDF module still configured via `WHATSAPP_*`.

---

## Allowlisted live WhatsApp checklist (approval only)

Use Meta **test** number only. One allowlisted handset. Label inquiries as TEST.

1. Webhook delivery + signature OK  
2. Disabled bot → no auto reply  
3. Enable test-only automation  
4. Hi → welcome → three buttons  
5. Explore catalogues → category → product  
6. Search + SKU/item code  
7. Qty → cart → edit/remove → multi-item  
8. Checkout → confirm → inquiry reference (no payment language)  
9. Duplicate confirm → no duplicate inquiry  
10. Arabic + English  
11. Past inquiries → reorder  
12. Support → takeover → resume  
13. Restricted products absent  
14. STOP / opt-out  
15. Invalid input recovery  
16. Disable automation  

---

## Original TFRC number — safe onboarding (approval only)

Assess Business App usage, WABA ownership, Cloud API registration, PDF-sender relationship, coexistence eligibility.  
Do not deregister, delete the Business App, migrate history automatically, or handle OTPs in this automation.  
Require written owner approval and a rollback that restores staff messaging before cutover.
