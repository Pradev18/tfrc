# WhatsApp Phase 4A — Final schema (additive)

**Status:** finalized for isolated validation. **Not approved for production apply.**  
**Prisma:** 6.19.3

## Eligibility storage decision

Use a **separate** `catalog.WhatsAppProductEligibility` table keyed by `productId`.

Why not columns on `Product`:

- `Product` is on the hot path for storefront, admin, import, PDF, cache refresh.
- Avoids `ALTER TABLE catalog."Product"` on the largest commerce table during deploy.
- Old app binaries ignore the new table; new app fail-closes when no eligibility row exists (missing row ⇒ **UNREVIEWED**).
- FK `ON DELETE CASCADE` keeps eligibility aligned when products are removed.
- Deploy coupling is lower: additive CREATE TABLE only; storefront queries that do not join eligibility keep working.

## Privacy and retention

| Item | Value |
|------|--------|
| Session TTL | 7 days (`SESSION_TTL_MS`) |
| Receipt retention | 7 days (`RECEIPT_RETENTION_MS`) |
| Customer lease | ≤ 45s (`CUSTOMER_LEASE_MS`) |
| Send lease after SENDING | ≤ 30s (`SEND_LEASE_MS`) |
| Max attempts | 5 |

- Cleanup never removes active leases.
- Cleanup never deletes `RETRYABLE` / `PROCESSING` / `SENDING` / `RECEIVED` receipts.
- Soft-deleted sessions are tombstones and are **not** hard-deleted (blocks recreation from old webhook retries).
- Do not store full conversation payloads; avoid logging personal identifiers.
- Access remains behind existing admin/auth; bot remains gated by `WA_BOT_ENABLED=false` until approved.

## Production comparison

No authorized read-only production Neon snapshot was available. Production schema drift comparison remains **pending**.

## Artifacts

- Models: `prisma/schema.prisma`
- SQL: `prisma/migrations/whatsapp_phase4a_additive/migration.sql`
- Baseline plan: `docs/whatsapp-phase4a-baseline-strategy.md`
- Isolated validator: `scripts/validate-whatsapp-phase4a-isolated.mjs`
