# WhatsApp production test report

Updated: 2026-12-08 (local release freeze)

## Totals

| Suite | Result |
|-------|--------|
| Vitest (complete) | **PASS 179/179** |
| Vitest WhatsApp | **PASS 89/89** |
| TypeScript | **PASS** |
| Prisma validate + generate | **PASS** |
| Isolated PG migrate / cart / checkout / concurrency / 5k perf | **PASS** |
| Excel regression (catalog-parser, brand-image, worker rebuild) | **PASS** |
| Office-report PDF Vitest | **PASS 12/12** |
| Authenticated admin smoke | **PASS** |
| Release build + start + HTTP smoke | **PASS** |
| WhatsApp PDF smoke | **PASS** |
| Prod dep exclusion (vitest/tinypool pruned) | **PASS** |
| `npm audit` (pruned production tree) | **FAIL exit** — 1 residual high (zod GHSA; CVE rejected) |
| Live Meta / production Neon | **NOT TESTED** |

## Office-report pagination failures — resolution

**Cause:** Outdated test regex `/class="sheet"/` does not match final pages rendered as `class="sheet sheet--final"`. Footers already showed correct `Page X of Y`.

**Fix:** Count `<section class="sheet…` opens. Not a rendering redesign.

**Business impact if unfixed:** None for customers (PDF pagination worked). CI noise only.

## Performance (local disposable PostgreSQL)

| Metric | Value |
|--------|-------|
| Products | 5002 |
| Search avg | ~12.6 ms |
| Search p95 / max | ~62.7 ms |
| Graph API | Mocked — **NOT TESTED** for real latency |
| Hostinger capacity under Meta load | **NOT TESTED** (launch risk) |

## Security tests

Webhook HMAC, disabled-bot no-send, size limits, admin 401, authenticated mutations, staff reply mocked, eligibility fail-closed — covered by Vitest + admin smoke + phase5 PG suite.

## Decision linkage

LOCAL RELEASE READY — see `docs/whatsapp-production-progress.md` and `docs/whatsapp-final-release-checklist.md`.
