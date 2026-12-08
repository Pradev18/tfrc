# WhatsApp Phase 3.1 — Proposed Neon schema (NOT APPLIED)

Status: **proposal only**. Do not run against production until approved.

Current runtime:

- File receipts: `{TFRC_DATA_DIR}/whatsapp-bot/processed-messages.json`
- File sessions: `{TFRC_DATA_DIR}/whatsapp-bot/sessions/{phone}.json`
- Product discovery remains fail-closed until review columns exist

Production rule after Phase 4: `WA_BOT_SESSION_BACKEND=database`.  
If the database is unavailable, webhooks return retryable failure. **No silent file fallback.**

---

## Proposed Prisma (additive)

```prisma
enum WhatsAppCommerceStatus {
  UNREVIEWED
  APPROVED
  RESTRICTED
  @@schema("catalog")
}

// Additive columns on existing Product (catalog schema) — proposed only
// whatsappCommerceStatus  WhatsAppCommerceStatus @default(UNREVIEWED)
// whatsappCommerceReviewedAt DateTime?
// whatsappCommerceReviewedBy String?
// whatsappCommerceNotes String?

enum WhatsAppReceiptStatus {
  PENDING
  SENT
  FAILED
  @@schema("activity")
}

model WhatsAppBotSession {
  id                 String   @id @default(cuid())
  customerKey        String   @unique
  locale             String   @default("en")
  screen             String   @default("main")
  environmentId      String?
  environmentSlug    String?
  shopCategorySlug   String?
  searchQuery        String?
  page               Int      @default(1)
  lastInboundMessageId String?
  version            Int      @default(1)
  expiresAt          DateTime
  createdAt          DateTime @default(now())
  updatedAt          DateTime @updatedAt

  @@index([expiresAt])
  @@index([updatedAt])
  @@schema("activity")
}

model WhatsAppMessageReceipt {
  id              String               @id @default(cuid())
  messageId       String               @unique
  customerKey     String?
  status          WhatsAppReceiptStatus @default(PENDING)
  attemptCount    Int                  @default(0)
  leaseOwner      String?
  leaseExpiresAt  DateTime?
  lastErrorCode   String?
  expiresAt       DateTime
  createdAt       DateTime             @default(now())
  updatedAt       DateTime             @updatedAt

  @@index([status, leaseExpiresAt])
  @@index([expiresAt])
  @@index([customerKey, createdAt])
  @@schema("activity")
}
```

## Proposed SQL migration (PostgreSQL / Neon)

```sql
-- Additive only. Does not alter existing product/catalogue/inquiry/auth/report rows' meaning
-- beyond new nullable/defaulted WhatsApp review columns.

CREATE TYPE catalog."WhatsAppCommerceStatus" AS ENUM ('UNREVIEWED', 'APPROVED', 'RESTRICTED');

ALTER TABLE catalog."Product"
  ADD COLUMN IF NOT EXISTS "whatsappCommerceStatus" catalog."WhatsAppCommerceStatus"
    NOT NULL DEFAULT 'UNREVIEWED',
  ADD COLUMN IF NOT EXISTS "whatsappCommerceReviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "whatsappCommerceReviewedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappCommerceNotes" TEXT;

CREATE INDEX IF NOT EXISTS "Product_whatsappCommerceStatus_idx"
  ON catalog."Product" ("whatsappCommerceStatus");

CREATE INDEX IF NOT EXISTS "Product_env_status_wa_shop_idx"
  ON catalog."Product" ("environmentId", status, "whatsappCommerceStatus", "shopCategorySlug")
  WHERE "deletedAt" IS NULL AND "isVariantPrimary" = true;

CREATE TYPE activity."WhatsAppReceiptStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

CREATE TABLE IF NOT EXISTS activity."WhatsAppBotSession" (
  id TEXT PRIMARY KEY,
  "customerKey" TEXT NOT NULL UNIQUE,
  locale TEXT NOT NULL DEFAULT 'en',
  screen TEXT NOT NULL DEFAULT 'main',
  "environmentId" TEXT,
  "environmentSlug" TEXT,
  "shopCategorySlug" TEXT,
  "searchQuery" TEXT,
  page INTEGER NOT NULL DEFAULT 1,
  "lastInboundMessageId" TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "WhatsAppBotSession_expiresAt_idx"
  ON activity."WhatsAppBotSession" ("expiresAt");
CREATE INDEX IF NOT EXISTS "WhatsAppBotSession_updatedAt_idx"
  ON activity."WhatsAppBotSession" ("updatedAt");

CREATE TABLE IF NOT EXISTS activity."WhatsAppMessageReceipt" (
  id TEXT PRIMARY KEY,
  "messageId" TEXT NOT NULL UNIQUE,
  "customerKey" TEXT,
  status activity."WhatsAppReceiptStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "WhatsAppMessageReceipt_status_lease_idx"
  ON activity."WhatsAppMessageReceipt" (status, "leaseExpiresAt");
CREATE INDEX IF NOT EXISTS "WhatsAppMessageReceipt_expiresAt_idx"
  ON activity."WhatsAppMessageReceipt" ("expiresAt");
CREATE INDEX IF NOT EXISTS "WhatsAppMessageReceipt_customer_created_idx"
  ON activity."WhatsAppMessageReceipt" ("customerKey", "createdAt");
```

## Rollback considerations

```sql
DROP TABLE IF EXISTS activity."WhatsAppMessageReceipt";
DROP TABLE IF EXISTS activity."WhatsAppBotSession";
DROP TYPE IF EXISTS activity."WhatsAppReceiptStatus";

ALTER TABLE catalog."Product"
  DROP COLUMN IF EXISTS "whatsappCommerceNotes",
  DROP COLUMN IF EXISTS "whatsappCommerceReviewedBy",
  DROP COLUMN IF EXISTS "whatsappCommerceReviewedAt",
  DROP COLUMN IF EXISTS "whatsappCommerceStatus";
DROP INDEX IF EXISTS catalog."Product_whatsappCommerceStatus_idx";
DROP INDEX IF EXISTS catalog."Product_env_status_wa_shop_idx";
DROP TYPE IF EXISTS catalog."WhatsAppCommerceStatus";
```

Dropping review columns reverts WhatsApp product exposure to fail-closed empty discovery. Website catalogue browsing is unaffected because storefront queries do not use these columns today.

## Delivery semantics

Exactly-once outbound delivery across Meta + Neon is **not** claimed.  
Inbound `messageId` uniqueness + lease gives **at-most-once processing attempt ownership** and **at-least-once webhook acceptance** under Meta retries.

Ambiguous Graph timeout: release lease (or keep PENDING with elevated attemptCount), return HTTP 500 so Meta retries, never mark SENT without a successful Graph response body.
