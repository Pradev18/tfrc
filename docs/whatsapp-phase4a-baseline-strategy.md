# WhatsApp Phase 4A / 4A.1 — Migration baseline strategy

**Prisma installed:** 6.19.3 (`prisma` / `@prisma/client`).  
**Status:** baseline + additive prepared and validated on disposable local Postgres only. **Do not run against production Neon.**

## Migration history layout

```
prisma/migrations/migration_lock.toml
prisma/migrations/20260101000000_storefront_baseline/migration.sql
prisma/migrations/20260308180000_whatsapp_phase4a_additive/migration.sql
prisma/schema.baseline.prisma   # pre-WhatsApp datamodel used to generate baseline SQL
```

Baseline excludes:

- `WhatsAppCommerceStatus` / `WhatsAppReceiptStatus`
- `WhatsAppProductEligibility`
- `WhatsAppBotSession`
- `WhatsAppMessageReceipt`

(`WhatsAppSetting` for the existing PDF sender remains in the baseline.)

## Empty database

```bash
npx prisma migrate deploy
```

Applies baseline, then WhatsApp additive, and records both in `_prisma_migrations`.

## Existing schema without migration history (adoption)

1. Verify disposable DB identity (`inet_server_addr`, db name, port).
2. Ensure storefront tables already match baseline (or apply baseline SQL once via `psql -f`).
3. Mark baseline applied without re-running SQL:

```bash
npx prisma migrate resolve --applied 20260101000000_storefront_baseline
npx prisma migrate deploy
```

`migrate deploy` then applies only `20260308180000_whatsapp_phase4a_additive`.

## Risk: WhatsApp migration alone

Applying only the WhatsApp SQL (or only that migration folder) on an empty database **fails** because `WhatsAppProductEligibility.productId` references `catalog.Product`. A proper baseline (or existing storefront schema) is required.

## Hostinger

Use `npm run build` / `npm start` (safe release path; aliases `build:release` / `start:release`). Do **not** run `npm run hostinger:setup` / `ensure-prod-db.mjs` against Neon during routine deploys — that still runs `prisma db push`.

## Explicit non-actions

- No production `migrate resolve` / `migrate deploy` / `db push`
- No automatic Neon branch creation
