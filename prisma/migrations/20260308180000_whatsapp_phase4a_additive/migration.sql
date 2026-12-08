-- WhatsApp Phase 4A additive migration (NOT for production until approved).
-- Creates new tables/enums only. Does not rewrite existing catalogue rows.

CREATE TYPE "catalog"."WhatsAppCommerceStatus" AS ENUM (
  'UNREVIEWED',
  'APPROVED',
  'RESTRICTED'
);

CREATE TABLE "catalog"."WhatsAppProductEligibility" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "status" "catalog"."WhatsAppCommerceStatus" NOT NULL DEFAULT 'UNREVIEWED',
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" TEXT,
  "notes" TEXT,
  "contentHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppProductEligibility_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppProductEligibility_productId_key"
  ON "catalog"."WhatsAppProductEligibility"("productId");
CREATE INDEX "WhatsAppProductEligibility_status_idx"
  ON "catalog"."WhatsAppProductEligibility"("status");
CREATE INDEX "WhatsAppProductEligibility_reviewedAt_idx"
  ON "catalog"."WhatsAppProductEligibility"("reviewedAt");

ALTER TABLE "catalog"."WhatsAppProductEligibility"
  ADD CONSTRAINT "WhatsAppProductEligibility_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TYPE "activity"."WhatsAppReceiptStatus" AS ENUM (
  'RECEIVED',
  'PROCESSING',
  'SENDING',
  'SENT',
  'RETRYABLE',
  'UNCERTAIN',
  'FAILED'
);

CREATE TABLE "activity"."WhatsAppBotSession" (
  "id" TEXT NOT NULL,
  "customerKey" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "screen" TEXT NOT NULL DEFAULT 'main',
  "environmentId" TEXT,
  "environmentSlug" TEXT,
  "shopCategorySlug" TEXT,
  "searchQuery" TEXT,
  "page" INTEGER NOT NULL DEFAULT 1,
  "lastInboundMessageId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "processingLeaseOwner" TEXT,
  "processingLeaseExpiresAt" TIMESTAMP(3),
  "processingFenceToken" TEXT,
  "deletedAt" TIMESTAMP(3),
  "deletionMarkerExpiresAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppBotSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppBotSession_page_positive" CHECK ("page" >= 1),
  CONSTRAINT "WhatsAppBotSession_version_positive" CHECK ("version" >= 1)
);

CREATE UNIQUE INDEX "WhatsAppBotSession_customerKey_key"
  ON "activity"."WhatsAppBotSession"("customerKey");
CREATE INDEX "WhatsAppBotSession_expiresAt_idx"
  ON "activity"."WhatsAppBotSession"("expiresAt");
CREATE INDEX "WhatsAppBotSession_updatedAt_idx"
  ON "activity"."WhatsAppBotSession"("updatedAt");
CREATE INDEX "WhatsAppBotSession_processingLeaseExpiresAt_idx"
  ON "activity"."WhatsAppBotSession"("processingLeaseExpiresAt");
CREATE INDEX "WhatsAppBotSession_deletedAt_idx"
  ON "activity"."WhatsAppBotSession"("deletedAt");
CREATE INDEX "WhatsAppBotSession_deletionMarkerExpiresAt_idx"
  ON "activity"."WhatsAppBotSession"("deletionMarkerExpiresAt");

CREATE TABLE "activity"."WhatsAppMessageReceipt" (
  "id" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "customerKey" TEXT,
  "status" "activity"."WhatsAppReceiptStatus" NOT NULL DEFAULT 'RECEIVED',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "fenceToken" TEXT,
  "lastErrorCode" TEXT,
  "outboundKind" TEXT,
  "graphMessageId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppMessageReceipt_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WhatsAppMessageReceipt_attempts_nonneg" CHECK ("attemptCount" >= 0),
  CONSTRAINT "WhatsAppMessageReceipt_maxAttempts_positive" CHECK ("maxAttempts" >= 1)
);

CREATE UNIQUE INDEX "WhatsAppMessageReceipt_messageId_key"
  ON "activity"."WhatsAppMessageReceipt"("messageId");
CREATE INDEX "WhatsAppMessageReceipt_status_leaseExpiresAt_idx"
  ON "activity"."WhatsAppMessageReceipt"("status", "leaseExpiresAt");
CREATE INDEX "WhatsAppMessageReceipt_expiresAt_idx"
  ON "activity"."WhatsAppMessageReceipt"("expiresAt");
CREATE INDEX "WhatsAppMessageReceipt_customerKey_createdAt_idx"
  ON "activity"."WhatsAppMessageReceipt"("customerKey", "createdAt");
CREATE INDEX "WhatsAppMessageReceipt_graphMessageId_idx"
  ON "activity"."WhatsAppMessageReceipt"("graphMessageId");
