# TFRC WhatsApp — final production execution checklist

Use this only after **LOCAL RELEASE READY**. Do not skip order. Stop before any step that lacks explicit approval.

## Milestone legend

| Milestone | Meaning |
|-----------|---------|
| LOCAL RELEASE READY | Local code, tests, migrations, and docs are complete |
| PRODUCTION DEPLOYMENT READY | Schema compared, migrate approved/applied, Hostinger env set, code deployed with bot **disabled** |
| LIVE WHATSAPP VERIFIED | Allowlisted real WhatsApp tests passed on the Meta test number |
| FINAL PRODUCTION LIVE | Owner approved activation on the intended business number / WABA |

---

## A. Pre-push (developer)

1. [ ] Confirm remotes unchanged: production push target is **`samtfrc`** → `samtfrc-projects/tfrc` `main` (not `origin`, not `hostinger`).
2. [ ] Confirm no secrets in the commit (no `.env`, no real tokens, no customer exports).
3. [ ] Confirm `vendor/xlsx-0.20.3.tgz` is included (SheetJS CE Apache-2.0).
4. [ ] Confirm residual **zod** GHSA risk acknowledged by owner (CVE-2023-54404 rejected; body limits in place) — see `docs/whatsapp-security-audit.md`.
5. [ ] Confirm Hostinger build will use `TFRC_PRUNE_DEV=1 npm run build:release`.

## B. Production schema compare — PENDING EXTERNAL APPROVAL

1. [ ] Obtain read-only Neon connection string.
2. [ ] Verify database identity (host/name) before any query.
3. [ ] Run metadata-only compare (commands in deployment runbook).
4. [ ] Decide baseline registration safety. **Never** mark a mismatched baseline applied.

## C. Controlled migrate — PENDING EXTERNAL APPROVAL

1. [ ] Confirm backup / PITR.
2. [ ] Confirm `WA_BOT_ENABLED=false` remains.
3. [ ] Apply approved additive migrations only (`migrate deploy`, never `db push` / `reset`).
4. [ ] Verify products, inquiries, and new WhatsApp tables.

## D. Hostinger env + deploy — PENDING EXTERNAL APPROVAL

1. [ ] Set `WA_BOT_*` variables (bot disabled; staff messaging disabled; session backend unchanged until migrate+pepper verified).
2. [ ] Preserve `DATABASE_URL`, `WHATSAPP_*`, `NEXT_PUBLIC_WHATSAPP_PHONE`.
3. [ ] Push approved commit to `samtfrc` `main` (may auto-deploy — coordinate).
4. [ ] Build: `TFRC_PRUNE_DEV=1 npm run build:release`
5. [ ] Start: `npm run start:release`
6. [ ] Smoke: homepage, catalogues, admin, legal pages, webhook (disabled bot), PDF path.

## E. Meta token / WABA — PENDING EXTERNAL APPROVAL

1. [ ] Generate long-lived system-user token (least privilege).
2. [ ] Verify app, WABA, phone-number ID, subscribed_apps, callback URL.
3. [ ] Distinguish **test** WABA/number from production business number.

## F. Allowlisted live WhatsApp test — PENDING EXTERNAL APPROVAL

1. [ ] Enable test-only automation for one allowlisted handset on the Meta test number.
2. [ ] Execute the live checklist in the deployment runbook.
3. [ ] Disable automation after testing.

## G. Original TFRC number onboarding — PENDING EXTERNAL APPROVAL

1. [ ] Business-owner approved coexistence / Cloud API plan only.
2. [ ] No deregister / history wipe / OTP handling by automation.
3. [ ] Rollback plan verified before cutover.

## H. Final activation — PENDING EXTERNAL APPROVAL

1. [ ] Owner launch approval recorded.
2. [ ] Staged rollout restrictions in place (not “open to all” by deleting allowlist alone).
3. [ ] Marketing and staff Graph messaging remain independently disabled until separately approved.
4. [ ] Emergency disable procedure confirmed (`WA_BOT_ENABLED=false`).
