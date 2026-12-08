# Phase 4A.1 — Read-only production schema comparison plan

**Status:** NOT EXECUTED. Do not connect to production until explicitly authorized.

## Goal

Compare live Neon/Postgres **schema only** (no row data) to:

1. `prisma/schema.baseline.prisma` / `20260101000000_storefront_baseline`
2. Full `prisma/schema.prisma` after WhatsApp additive models

## Credentials and identity verification

1. Obtain a **read-only** Neon role (SELECT on `information_schema` / `pg_catalog` only; no DML/DDL).
2. Confirm the connection string host is the Neon endpoint intended for TFRC production (`samtfrc-projects/tfrc`), not a branch or personal project.
3. Before any introspection, run:

```sql
SELECT current_database(), current_user, inet_server_addr(), inet_server_port();
SELECT current_setting('transaction_read_only', true);
```

4. Abort unless:
   - database/user match the authorized production identifiers
   - session is read-only (or role cannot CREATE/ALTER/DROP)
5. Never export `auth."User"`, inquiries, phones, or product row payloads.

## Exact read-only procedure

On a secure workstation (not CI by default):

```bash
# Set READ-ONLY URL only after human authorization
export PROD_READONLY_URL='postgresql://...readonly...'

# Schema-only dump (no data)
pg_dump "$PROD_READONLY_URL" \
  --schema-only \
  --no-owner \
  --no-privileges \
  --schema=auth \
  --schema=catalog \
  --schema=activity \
  -f prod-schema-only.sql

# Or Prisma migrate diff without writing:
npx prisma migrate diff \
  --from-url "$PROD_READONLY_URL" \
  --to-schema-datamodel prisma/schema.baseline.prisma \
  --script > drift-vs-baseline.sql

npx prisma migrate diff \
  --from-url "$PROD_READONLY_URL" \
  --to-schema-datamodel prisma/schema.prisma \
  --script > drift-vs-full.sql
```

Review SQL diffs for unexpected DROP/ALTER on existing storefront tables. WhatsApp objects should appear only in the full-schema diff as additive CREATE statements.

## Pass criteria

- No destructive diffs against baseline storefront tables
- WhatsApp additive objects absent in production until migration is approved
- Comparison marked PASS only after this procedure is actually run under authorization

Until then: **NOT TESTED**.
