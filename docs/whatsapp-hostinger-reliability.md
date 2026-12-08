# Hostinger process reliability (Phase 10 / Task 9)

## Observed hosting constraint

Hostinger managed Node.js may stop the process after inactivity (on-demand). Work must not rely on:

- Unawaited promises after the HTTP response
- In-memory background queues
- A permanently running worker on the same host

## Current architecture (verified in code)

- WhatsApp webhook processing is **fully awaited** inside the request lifecycle.
- Sessions, receipts, carts, checkout attempts, and support rows are **database-backed** when `WA_BOT_SESSION_BACKEND=database`.
- Customer and receipt leases use PostgreSQL with fence tokens.
- Outbound Graph calls are attempted only after SENDING is persisted; expired SENDING becomes **UNCERTAIN** (no blind resend).

## Initial controlled rollout recommendation

Synchronous awaited webhook handling is **sufficient for the initial allowlisted test rollout**, provided:

1. Meta webhook timeout budgets are respected (keep handler work bounded).
2. Automation remains allowlisted / disabled for the general public until capacity is proven.
3. Cold starts are acceptable (DB + Prisma client warm-up).

## Unresolved hosting limitation

A same-host durable worker **cannot** be claimed reliable on Hostinger without verified always-on process support. If volume grows beyond synchronous webhook capacity, options requiring **owner approval** include:

- Verified always-on Node plan / process policy from Hostinger
- External worker host (paid) consuming a DB outbox

No additional paid infrastructure was purchased or enabled in this local phase.

## Safe cold-start behavior

- Disabled automation (`WA_BOT_ENABLED=false`) returns quickly without Graph calls.
- Missing tables / credentials fail closed without crashing unrelated storefront routes.
