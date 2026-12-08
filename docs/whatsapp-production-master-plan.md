# TFRC WhatsApp production master plan

## Objective

Ship a secure WhatsApp Cloud API shopping assistant for TFRC Wholesale (Qatar) integrated with the existing Next.js storefront and admin panel, without disrupting live website, PDF WhatsApp sender, or the original business number until explicitly approved.

## Configuration (confirmed)

| Item | Value |
|------|--------|
| Repo | `samtfrc-projects/tfrc` (Git remote `samtfrc`) |
| Branch | `main` |
| Framework | Next.js 15 App Router + TypeScript |
| ORM | Prisma 6.19.3 |
| DB | Neon PostgreSQL |
| Host | Hostinger Node 22.x |
| Build / start | `TFRC_PRUNE_DEV=1 npm run build:release` / `npm run start:release` |
| Local release | **READY** (2026-12-08) — external gates remain |
| Bot env namespace | `WA_BOT_*` (never overwrite `WHATSAPP_*`) |
| Webhook | `https://tfrcwholesale.com/api/whatsapp/webhook` |

## Architecture (local implementation)

```
Meta webhook → signature verify → receipt lease/fence → session lease
  → handlers (discovery / cart / checkout / support)
  → Prisma discovery (APPROVED + content hash)
  → Graph send (SENDING → success | UNCERTAIN)
Admin: eligibility review, customers/ops, marketing drafts
Checkout → CustomerInquiry (WHATSAPP_CHECKOUT_INQUIRY) + idempotency table
```

## Phase gates

- **Local phases 4C–10:** implement + test locally; production automation stays disabled.
- **Phases 11–15:** preparation only until explicit owner approval.
- Fail closed: missing eligibility ⇒ UNREVIEWED ⇒ not exposed.

## Safety rules (non-negotiable)

Keep production `WA_BOT_ENABLED=false` until launch approval. No production Neon writes, no Meta subscription changes, no push/deploy, no original-number migration without written approval.
