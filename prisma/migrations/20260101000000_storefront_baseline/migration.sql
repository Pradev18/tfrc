-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "activity";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "auth";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "catalog";

-- CreateEnum
CREATE TYPE "catalog"."EnvironmentStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'COMING_SOON');

-- CreateEnum
CREATE TYPE "catalog"."ProductStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "catalog"."PriceType" AS ENUM ('REGULAR', 'SALE');

-- CreateEnum
CREATE TYPE "catalog"."InventoryTxType" AS ENUM ('SET', 'INCREASE', 'DECREASE', 'ADJUST');

-- CreateEnum
CREATE TYPE "catalog"."ImportStatus" AS ENUM ('PENDING', 'PREVIEW', 'VALIDATING', 'IMPORTING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "activity"."OfficeReportImportStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "auth"."User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "passwordHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."LoginApproval" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestTokenHash" TEXT NOT NULL,
    "pollTokenHash" TEXT NOT NULL,
    "grantTokenHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requesterIp" TEXT,
    "userAgent" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "approvedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."LoginThrottle" (
    "id" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."Role" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."Permission" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth"."UserRole" (
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "auth"."RolePermission" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "auth"."AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "resourceId" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Environment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "tagline" TEXT,
    "icon" TEXT,
    "logoUrl" TEXT,
    "status" "catalog"."EnvironmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "departmentSource" TEXT,
    "theme" TEXT NOT NULL DEFAULT '{}',
    "seo" TEXT NOT NULL DEFAULT '{}',
    "navigation" TEXT NOT NULL DEFAULT '[]',
    "homepage" TEXT NOT NULL DEFAULT '{}',
    "settings" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Environment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ShopCategory" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keywords" TEXT NOT NULL DEFAULT '[]',
    "imageUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShopCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "parentId" TEXT,
    "environmentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "googlePath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Brand" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "logoUrl" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Tag" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Product" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "itemNo" INTEGER,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "shortDescription" TEXT,
    "description" TEXT,
    "environmentId" TEXT,
    "categoryId" TEXT,
    "subcategoryId" TEXT,
    "brandId" TEXT,
    "status" "catalog"."ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "condition" TEXT NOT NULL DEFAULT 'new',
    "gtin" TEXT,
    "weight" TEXT,
    "dimensions" TEXT,
    "shippingInfo" TEXT,
    "isFeatured" BOOLEAN NOT NULL DEFAULT false,
    "isBestseller" BOOLEAN NOT NULL DEFAULT false,
    "isNew" BOOLEAN NOT NULL DEFAULT false,
    "googleCategory" TEXT,
    "fbCategory" TEXT,
    "departmentSource" TEXT,
    "shopCategorySlug" TEXT,
    "variantGroupKey" TEXT,
    "variantLabel" TEXT,
    "isVariantPrimary" BOOLEAN NOT NULL DEFAULT true,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ProductImage" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "altText" TEXT,
    "title" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ProductVideo" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tag" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductVideo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ProductTag" (
    "productId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "ProductTag_pkey" PRIMARY KEY ("productId","tagId")
);

-- CreateTable
CREATE TABLE "catalog"."ProductVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gtin" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Price" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'QAR',
    "type" "catalog"."PriceType" NOT NULL,
    "saleStart" TIMESTAMP(3),
    "saleEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."PriceHistory" (
    "id" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "oldAmount" DOUBLE PRECISION NOT NULL,
    "newAmount" DOUBLE PRECISION NOT NULL,
    "changedBy" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Inventory" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
    "isInStock" BOOLEAN NOT NULL DEFAULT true,
    "locationId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."InventoryTransaction" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "type" "catalog"."InventoryTxType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "previousQty" INTEGER NOT NULL,
    "newQty" INTEGER NOT NULL,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Promotion" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL DEFAULT 'PERCENTAGE',
    "value" DOUBLE PRECISION,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."PromotionProduct" (
    "promotionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "PromotionProduct_pkey" PRIMARY KEY ("promotionId","productId")
);

-- CreateTable
CREATE TABLE "catalog"."Banner" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subtitle" TEXT,
    "imageUrl" TEXT,
    "ctaText" TEXT,
    "ctaUrl" TEXT,
    "environmentId" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Banner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."HomepageSection" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT,
    "subtitle" TEXT,
    "config" TEXT NOT NULL DEFAULT '{}',
    "environmentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HomepageSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Media" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "altText" TEXT,
    "title" TEXT,
    "mimeType" TEXT,
    "fileSize" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."StoredMedia" (
    "filename" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoredMedia_pkey" PRIMARY KEY ("filename")
);

-- CreateTable
CREATE TABLE "catalog"."Redirect" (
    "id" TEXT NOT NULL,
    "fromPath" TEXT NOT NULL,
    "toPath" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL DEFAULT 301,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Redirect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Page" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "content" TEXT,
    "heroImage" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."Faq" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "context" TEXT NOT NULL DEFAULT 'general',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Faq_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."SiteSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "group" TEXT NOT NULL DEFAULT 'general',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."WhatsAppSetting" (
    "id" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "defaultGreeting" TEXT NOT NULL DEFAULT 'Hello TFRC team,',
    "orderIntro" TEXT NOT NULL DEFAULT 'I''d like to place the following order:',
    "productTemplate" TEXT NOT NULL DEFAULT '{{index}}. {{name}}
   Ref: {{productId}} | Qty: {{quantity}}
   {{sizeLine}}{{lineTotal}}',
    "closingMessage" TEXT NOT NULL DEFAULT 'Please confirm availability and delivery details. Thank you.',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."SocialLink" (
    "id" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SocialLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."DeliverySetting" (
    "id" TEXT NOT NULL,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "message" TEXT,
    "fee" DOUBLE PRECISION,
    "freeDeliveryThreshold" DOUBLE PRECISION,
    "deliveryTime" TEXT,
    "coverage" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliverySetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ImportJob" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" "catalog"."ImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "invalidRows" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "warnings" INTEGER NOT NULL DEFAULT 0,
    "stats" TEXT NOT NULL DEFAULT '{}',
    "userId" TEXT,
    "environmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."ImportError" (
    "id" TEXT NOT NULL,
    "importJobId" TEXT NOT NULL,
    "row" INTEGER NOT NULL,
    "field" TEXT,
    "message" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'error',

    CONSTRAINT "ImportError_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."CustomerInquiry" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "sessionId" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "environmentSlug" TEXT,
    "environmentName" TEXT,
    "pagePath" TEXT,
    "referrer" TEXT,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "city" TEXT,
    "region" TEXT,
    "country" TEXT,
    "timezone" TEXT,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "estimatedTotal" DOUBLE PRECISION,
    "currency" TEXT NOT NULL DEFAULT 'QAR',
    "whatsappMessage" TEXT,
    "whatsappUrl" TEXT,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerInquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."CustomerInquiryItem" (
    "id" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "size" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'QAR',
    "environmentSlug" TEXT,
    "environmentName" TEXT,

    CONSTRAINT "CustomerInquiryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."OfficeReportImport" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL DEFAULT 0,
    "status" "activity"."OfficeReportImportStatus" NOT NULL DEFAULT 'PENDING',
    "errorMessage" TEXT,
    "inventorySheetName" TEXT,
    "imageSheetName" TEXT,
    "iqsSheetName" TEXT,
    "inventoryHeaders" TEXT NOT NULL DEFAULT '[]',
    "columnMap" TEXT NOT NULL DEFAULT '{}',
    "inventoryRowCount" INTEGER NOT NULL DEFAULT 0,
    "imageLinkCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateItemCodes" TEXT NOT NULL DEFAULT '[]',
    "uniqueItemCount" INTEGER NOT NULL DEFAULT 0,
    "seedProgress" INTEGER NOT NULL DEFAULT 0,
    "iqsWholesaleByCode" TEXT NOT NULL DEFAULT '{}',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeReportImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."OfficeReportInventoryItem" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OfficeReportInventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."OfficeReportImageLink" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "fileName" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "OfficeReportImageLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."OfficeReport" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Inventory Availability & Price Check',
    "customerName" TEXT NOT NULL DEFAULT '',
    "requestedBy" TEXT NOT NULL DEFAULT '',
    "shopBranch" TEXT NOT NULL DEFAULT '',
    "tfrcLabel" TEXT NOT NULL DEFAULT 'TFRC',
    "notes" TEXT NOT NULL DEFAULT '',
    "reportDate" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."OfficeReportLine" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "itemCode" TEXT NOT NULL,
    "imageLink" TEXT NOT NULL DEFAULT '',
    "itemName" TEXT NOT NULL DEFAULT '',
    "supplierName" TEXT NOT NULL DEFAULT '',
    "onHand" TEXT NOT NULL DEFAULT '',
    "itemCost" TEXT NOT NULL DEFAULT '',
    "sellingPrice" TEXT NOT NULL DEFAULT '',
    "wholesalePriceApproval" TEXT NOT NULL DEFAULT '',
    "lookupStatus" TEXT NOT NULL DEFAULT 'ok',
    "lookupWarning" TEXT,

    CONSTRAINT "OfficeReportLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity"."StoreEvent" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "environmentSlug" TEXT,
    "path" TEXT,
    "productId" TEXT,
    "sessionId" TEXT,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "auth"."User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "LoginApproval_requestTokenHash_key" ON "auth"."LoginApproval"("requestTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "LoginApproval_grantTokenHash_key" ON "auth"."LoginApproval"("grantTokenHash");

-- CreateIndex
CREATE INDEX "LoginApproval_userId_status_createdAt_idx" ON "auth"."LoginApproval"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "LoginApproval_expiresAt_idx" ON "auth"."LoginApproval"("expiresAt");

-- CreateIndex
CREATE INDEX "LoginThrottle_lockedUntil_idx" ON "auth"."LoginThrottle"("lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "Role_name_key" ON "auth"."Role"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Permission_action_resource_key" ON "auth"."Permission"("action", "resource");

-- CreateIndex
CREATE INDEX "AuditLog_resource_resourceId_idx" ON "auth"."AuditLog"("resource", "resourceId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "auth"."AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Environment_slug_key" ON "catalog"."Environment"("slug");

-- CreateIndex
CREATE INDEX "Environment_status_sortOrder_idx" ON "catalog"."Environment"("status", "sortOrder");

-- CreateIndex
CREATE INDEX "ShopCategory_environmentId_sortOrder_idx" ON "catalog"."ShopCategory"("environmentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ShopCategory_environmentId_slug_key" ON "catalog"."ShopCategory"("environmentId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "catalog"."Category"("slug");

-- CreateIndex
CREATE INDEX "Category_parentId_idx" ON "catalog"."Category"("parentId");

-- CreateIndex
CREATE INDEX "Category_environmentId_idx" ON "catalog"."Category"("environmentId");

-- CreateIndex
CREATE INDEX "Category_isActive_sortOrder_idx" ON "catalog"."Category"("isActive", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Brand_slug_key" ON "catalog"."Brand"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_name_key" ON "catalog"."Tag"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Tag_slug_key" ON "catalog"."Tag"("slug");

-- CreateIndex
CREATE INDEX "Product_status_idx" ON "catalog"."Product"("status");

-- CreateIndex
CREATE INDEX "Product_environmentId_idx" ON "catalog"."Product"("environmentId");

-- CreateIndex
CREATE INDEX "Product_categoryId_idx" ON "catalog"."Product"("categoryId");

-- CreateIndex
CREATE INDEX "Product_brandId_idx" ON "catalog"."Product"("brandId");

-- CreateIndex
CREATE INDEX "Product_isFeatured_idx" ON "catalog"."Product"("isFeatured");

-- CreateIndex
CREATE INDEX "Product_isBestseller_idx" ON "catalog"."Product"("isBestseller");

-- CreateIndex
CREATE INDEX "Product_isNew_idx" ON "catalog"."Product"("isNew");

-- CreateIndex
CREATE INDEX "Product_createdAt_idx" ON "catalog"."Product"("createdAt");

-- CreateIndex
CREATE INDEX "Product_environmentId_shopCategorySlug_idx" ON "catalog"."Product"("environmentId", "shopCategorySlug");

-- CreateIndex
CREATE INDEX "Product_environmentId_variantGroupKey_isVariantPrimary_idx" ON "catalog"."Product"("environmentId", "variantGroupKey", "isVariantPrimary");

-- CreateIndex
CREATE INDEX "Product_environmentId_status_isVariantPrimary_deletedAt_idx" ON "catalog"."Product"("environmentId", "status", "isVariantPrimary", "deletedAt");

-- CreateIndex
CREATE INDEX "Product_productId_idx" ON "catalog"."Product"("productId");

-- CreateIndex
CREATE INDEX "Product_slug_idx" ON "catalog"."Product"("slug");

-- CreateIndex
CREATE INDEX "Product_environmentId_itemNo_idx" ON "catalog"."Product"("environmentId", "itemNo");

-- CreateIndex
CREATE UNIQUE INDEX "Product_environmentId_productId_key" ON "catalog"."Product"("environmentId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_environmentId_sku_key" ON "catalog"."Product"("environmentId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "Product_environmentId_slug_key" ON "catalog"."Product"("environmentId", "slug");

-- CreateIndex
CREATE INDEX "ProductImage_productId_sortOrder_idx" ON "catalog"."ProductImage"("productId", "sortOrder");

-- CreateIndex
CREATE INDEX "ProductVideo_productId_idx" ON "catalog"."ProductVideo"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_sku_key" ON "catalog"."ProductVariant"("sku");

-- CreateIndex
CREATE INDEX "ProductVariant_productId_idx" ON "catalog"."ProductVariant"("productId");

-- CreateIndex
CREATE INDEX "Price_productId_type_idx" ON "catalog"."Price"("productId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Inventory_productId_key" ON "catalog"."Inventory"("productId");

-- CreateIndex
CREATE INDEX "InventoryTransaction_productId_createdAt_idx" ON "catalog"."InventoryTransaction"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "Banner_environmentId_idx" ON "catalog"."Banner"("environmentId");

-- CreateIndex
CREATE INDEX "HomepageSection_environmentId_idx" ON "catalog"."HomepageSection"("environmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Redirect_fromPath_key" ON "catalog"."Redirect"("fromPath");

-- CreateIndex
CREATE UNIQUE INDEX "Page_slug_key" ON "catalog"."Page"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "SiteSetting_key_key" ON "catalog"."SiteSetting"("key");

-- CreateIndex
CREATE INDEX "ImportJob_environmentId_idx" ON "catalog"."ImportJob"("environmentId");

-- CreateIndex
CREATE INDEX "CustomerInquiry_createdAt_idx" ON "activity"."CustomerInquiry"("createdAt");

-- CreateIndex
CREATE INDEX "CustomerInquiry_eventType_idx" ON "activity"."CustomerInquiry"("eventType");

-- CreateIndex
CREATE INDEX "CustomerInquiry_sessionId_idx" ON "activity"."CustomerInquiry"("sessionId");

-- CreateIndex
CREATE INDEX "CustomerInquiry_customerPhone_idx" ON "activity"."CustomerInquiry"("customerPhone");

-- CreateIndex
CREATE INDEX "CustomerInquiry_environmentSlug_idx" ON "activity"."CustomerInquiry"("environmentSlug");

-- CreateIndex
CREATE INDEX "CustomerInquiryItem_inquiryId_idx" ON "activity"."CustomerInquiryItem"("inquiryId");

-- CreateIndex
CREATE INDEX "CustomerInquiryItem_productId_idx" ON "activity"."CustomerInquiryItem"("productId");

-- CreateIndex
CREATE INDEX "OfficeReportImport_createdAt_idx" ON "activity"."OfficeReportImport"("createdAt");

-- CreateIndex
CREATE INDEX "OfficeReportImport_status_idx" ON "activity"."OfficeReportImport"("status");

-- CreateIndex
CREATE INDEX "OfficeReportInventoryItem_importId_itemCode_sortOrder_idx" ON "activity"."OfficeReportInventoryItem"("importId", "itemCode", "sortOrder");

-- CreateIndex
CREATE INDEX "OfficeReportInventoryItem_itemCode_idx" ON "activity"."OfficeReportInventoryItem"("itemCode");

-- CreateIndex
CREATE INDEX "OfficeReportImageLink_importId_itemCode_sortOrder_idx" ON "activity"."OfficeReportImageLink"("importId", "itemCode", "sortOrder");

-- CreateIndex
CREATE INDEX "OfficeReport_importId_idx" ON "activity"."OfficeReport"("importId");

-- CreateIndex
CREATE INDEX "OfficeReport_createdAt_idx" ON "activity"."OfficeReport"("createdAt");

-- CreateIndex
CREATE INDEX "OfficeReportLine_reportId_sortOrder_idx" ON "activity"."OfficeReportLine"("reportId", "sortOrder");

-- CreateIndex
CREATE INDEX "OfficeReportLine_itemCode_idx" ON "activity"."OfficeReportLine"("itemCode");

-- CreateIndex
CREATE INDEX "StoreEvent_createdAt_idx" ON "activity"."StoreEvent"("createdAt");

-- CreateIndex
CREATE INDEX "StoreEvent_eventType_idx" ON "activity"."StoreEvent"("eventType");

-- CreateIndex
CREATE INDEX "StoreEvent_environmentSlug_idx" ON "activity"."StoreEvent"("environmentSlug");

-- CreateIndex
CREATE INDEX "StoreEvent_sessionId_idx" ON "activity"."StoreEvent"("sessionId");

-- AddForeignKey
ALTER TABLE "auth"."LoginApproval" ADD CONSTRAINT "LoginApproval_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."UserRole" ADD CONSTRAINT "UserRole_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "auth"."Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "auth"."Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."RolePermission" ADD CONSTRAINT "RolePermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "auth"."Permission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth"."AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ShopCategory" ADD CONSTRAINT "ShopCategory_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Category" ADD CONSTRAINT "Category_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "catalog"."Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Category" ADD CONSTRAINT "Category_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Product" ADD CONSTRAINT "Product_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Product" ADD CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "catalog"."Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Product" ADD CONSTRAINT "Product_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "catalog"."Category"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Product" ADD CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "catalog"."Brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ProductImage" ADD CONSTRAINT "ProductImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ProductVideo" ADD CONSTRAINT "ProductVideo_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ProductTag" ADD CONSTRAINT "ProductTag_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ProductTag" ADD CONSTRAINT "ProductTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "catalog"."Tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Price" ADD CONSTRAINT "Price_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."PriceHistory" ADD CONSTRAINT "PriceHistory_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "catalog"."Price"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Inventory" ADD CONSTRAINT "Inventory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."InventoryTransaction" ADD CONSTRAINT "InventoryTransaction_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."PromotionProduct" ADD CONSTRAINT "PromotionProduct_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "catalog"."Promotion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."PromotionProduct" ADD CONSTRAINT "PromotionProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "catalog"."Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."Banner" ADD CONSTRAINT "Banner_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."HomepageSection" ADD CONSTRAINT "HomepageSection_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ImportJob" ADD CONSTRAINT "ImportJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ImportJob" ADD CONSTRAINT "ImportJob_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "catalog"."Environment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."ImportError" ADD CONSTRAINT "ImportError_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "catalog"."ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity"."CustomerInquiryItem" ADD CONSTRAINT "CustomerInquiryItem_inquiryId_fkey" FOREIGN KEY ("inquiryId") REFERENCES "activity"."CustomerInquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity"."OfficeReportInventoryItem" ADD CONSTRAINT "OfficeReportInventoryItem_importId_fkey" FOREIGN KEY ("importId") REFERENCES "activity"."OfficeReportImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity"."OfficeReportImageLink" ADD CONSTRAINT "OfficeReportImageLink_importId_fkey" FOREIGN KEY ("importId") REFERENCES "activity"."OfficeReportImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity"."OfficeReport" ADD CONSTRAINT "OfficeReport_importId_fkey" FOREIGN KEY ("importId") REFERENCES "activity"."OfficeReportImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity"."OfficeReportLine" ADD CONSTRAINT "OfficeReportLine_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "activity"."OfficeReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

