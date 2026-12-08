-- Phase 5–9 additive WhatsApp shopping / support / consent / analytics tables.
-- Safe for empty or existing storefront schemas. No destructive changes.

CREATE TABLE "activity"."WhatsAppCart" (
  "id" TEXT NOT NULL,
  "customerKey" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'en',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppCart_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppCart_customerKey_key" ON "activity"."WhatsAppCart"("customerKey");
CREATE INDEX "WhatsAppCart_expiresAt_idx" ON "activity"."WhatsAppCart"("expiresAt");
CREATE INDEX "WhatsAppCart_updatedAt_idx" ON "activity"."WhatsAppCart"("updatedAt");

CREATE TABLE "activity"."WhatsAppCartItem" (
  "id" TEXT NOT NULL,
  "cartId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productCode" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "sku" TEXT,
  "environmentId" TEXT NOT NULL,
  "environmentSlug" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPriceMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'QAR',
  "priceConfirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppCartItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppCartItem_cartId_productId_key"
  ON "activity"."WhatsAppCartItem"("cartId", "productId");
CREATE INDEX "WhatsAppCartItem_cartId_idx" ON "activity"."WhatsAppCartItem"("cartId");
CREATE INDEX "WhatsAppCartItem_productId_idx" ON "activity"."WhatsAppCartItem"("productId");

ALTER TABLE "activity"."WhatsAppCartItem"
  ADD CONSTRAINT "WhatsAppCartItem_cartId_fkey"
  FOREIGN KEY ("cartId") REFERENCES "activity"."WhatsAppCart"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "activity"."WhatsAppCheckoutAttempt" (
  "id" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "customerKey" TEXT NOT NULL,
  "inquiryId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "payloadHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppCheckoutAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppCheckoutAttempt_idempotencyKey_key"
  ON "activity"."WhatsAppCheckoutAttempt"("idempotencyKey");
CREATE INDEX "WhatsAppCheckoutAttempt_customerKey_createdAt_idx"
  ON "activity"."WhatsAppCheckoutAttempt"("customerKey", "createdAt");
CREATE INDEX "WhatsAppCheckoutAttempt_inquiryId_idx"
  ON "activity"."WhatsAppCheckoutAttempt"("inquiryId");

CREATE TABLE "activity"."WhatsAppSupportRequest" (
  "id" TEXT NOT NULL,
  "customerKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "locale" TEXT NOT NULL DEFAULT 'en',
  "notes" TEXT,
  "assignedTo" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "WhatsAppSupportRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WhatsAppSupportRequest_customerKey_createdAt_idx"
  ON "activity"."WhatsAppSupportRequest"("customerKey", "createdAt");
CREATE INDEX "WhatsAppSupportRequest_status_updatedAt_idx"
  ON "activity"."WhatsAppSupportRequest"("status", "updatedAt");

CREATE TABLE "activity"."WhatsAppMarketingConsent" (
  "id" TEXT NOT NULL,
  "customerKey" TEXT NOT NULL,
  "optedIn" BOOLEAN NOT NULL DEFAULT false,
  "scope" TEXT NOT NULL DEFAULT 'marketing',
  "source" TEXT,
  "consentedAt" TIMESTAMP(3),
  "optedOutAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppMarketingConsent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WhatsAppMarketingConsent_customerKey_key"
  ON "activity"."WhatsAppMarketingConsent"("customerKey");
CREATE INDEX "WhatsAppMarketingConsent_optedIn_idx"
  ON "activity"."WhatsAppMarketingConsent"("optedIn");

CREATE TABLE "activity"."WhatsAppAnalyticsEvent" (
  "id" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "customerKey" TEXT,
  "meta" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppAnalyticsEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WhatsAppAnalyticsEvent_eventType_createdAt_idx"
  ON "activity"."WhatsAppAnalyticsEvent"("eventType", "createdAt");
CREATE INDEX "WhatsAppAnalyticsEvent_createdAt_idx"
  ON "activity"."WhatsAppAnalyticsEvent"("createdAt");

-- Human takeover + checkout draft fields on existing session table (additive).
ALTER TABLE "activity"."WhatsAppBotSession"
  ADD COLUMN IF NOT EXISTS "humanTakeover" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "activity"."WhatsAppBotSession"
  ADD COLUMN IF NOT EXISTS "checkoutName" TEXT;
ALTER TABLE "activity"."WhatsAppBotSession"
  ADD COLUMN IF NOT EXISTS "checkoutLocality" TEXT;
ALTER TABLE "activity"."WhatsAppBotSession"
  ADD COLUMN IF NOT EXISTS "checkoutFulfillment" TEXT;
ALTER TABLE "activity"."WhatsAppBotSession"
  ADD COLUMN IF NOT EXISTS "checkoutIdempotencyKey" TEXT;
