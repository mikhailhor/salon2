-- Additive persistence for customer accounts, customer history, CMS, lookbook, media and audit.
-- Existing catalog, specialist, booking, schedule, settings and administrator rows are preserved.
CREATE TYPE "LookbookMediaType" AS ENUM ('single', 'beforeAfter', 'video');
CREATE TYPE "CmsDisplayMode" AS ENUM ('both', 'cinematic', 'standard');
CREATE TYPE "CustomerHistoryStatus" AS ENUM ('completed', 'in_progress');
CREATE TYPE "NotificationType" AS ENUM ('booking', 'system', 'promotion');
CREATE TYPE "MediaEntityType" AS ENUM ('lookbook', 'cmsSection', 'cmsHero', 'customerHistory');
CREATE TYPE "CustomerPreferenceKey" AS ENUM ('cinematic', 'performance');

-- Account association is intentionally nullable; existing guest bookings are not guessed or migrated.
ALTER TABLE "Booking" ADD COLUMN "customerProfileId" TEXT;
CREATE INDEX "Booking_customerProfileId_createdAt_idx" ON "Booking"("customerProfileId", "createdAt");

CREATE TABLE "CustomerProfile" (
  "id" TEXT NOT NULL,
  "fullName" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "familyName" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL,
  "email" TEXT,
  "avatarUrl" TEXT,
  "notes" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerProfile_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerProfile_phone_key" UNIQUE ("phone"),
  CONSTRAINT "CustomerProfile_email_key" UNIQUE ("email")
);
CREATE INDEX "CustomerProfile_createdAt_idx" ON "CustomerProfile"("createdAt");
CREATE INDEX "CustomerProfile_isActive_fullName_idx" ON "CustomerProfile"("isActive", "fullName");
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_customerProfileId_fkey"
  FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CustomerCredential" (
  "customerId" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerCredential_pkey" PRIMARY KEY ("customerId"),
  CONSTRAINT "CustomerCredential_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CustomerSession" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerSession_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "CustomerSession_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CustomerSession_customerId_expiresAt_idx" ON "CustomerSession"("customerId", "expiresAt");
CREATE INDEX "CustomerSession_expiresAt_idx" ON "CustomerSession"("expiresAt");

CREATE TABLE "CustomerPreference" (
  "customerId" TEXT NOT NULL,
  "key" "CustomerPreferenceKey" NOT NULL,
  "value" TEXT NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerPreference_pkey" PRIMARY KEY ("customerId", "key"),
  CONSTRAINT "CustomerPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "MediaAsset" (
  "id" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "byteSize" BIGINT NOT NULL,
  "sha256" TEXT NOT NULL,
  "altText" TEXT NOT NULL DEFAULT '',
  "isPublic" BOOLEAN NOT NULL DEFAULT false,
  "uploadedByAdminId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaAsset_storageKey_key" UNIQUE ("storageKey"),
  CONSTRAINT "MediaAsset_byteSize_check" CHECK ("byteSize" > 0)
);
CREATE INDEX "MediaAsset_createdAt_idx" ON "MediaAsset"("createdAt" DESC);
CREATE INDEX "MediaAsset_mimeType_createdAt_idx" ON "MediaAsset"("mimeType", "createdAt" DESC);
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_uploadedByAdminId_fkey"
  FOREIGN KEY ("uploadedByAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CustomerServiceHistory" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "bookingId" TEXT,
  "categoryId" TEXT NOT NULL,
  "specialistId" TEXT,
  "date" DATE NOT NULL,
  "jalaliDate" TEXT NOT NULL,
  "specialistName" TEXT NOT NULL,
  "serviceName" TEXT NOT NULL,
  "description" TEXT,
  "pricePaidToman" INTEGER NOT NULL DEFAULT 0,
  "status" "CustomerHistoryStatus" NOT NULL DEFAULT 'completed',
  "beforeImageUrl" TEXT,
  "afterImageUrl" TEXT,
  "beforeMediaId" TEXT,
  "afterMediaId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CustomerServiceHistory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerServiceHistory_bookingId_key" UNIQUE ("bookingId"),
  CONSTRAINT "CustomerServiceHistory_pricePaidToman_check" CHECK ("pricePaidToman" >= 0),
  CONSTRAINT "CustomerServiceHistory_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerServiceHistory_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CustomerServiceHistory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerServiceHistory_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CustomerServiceHistory_beforeMediaId_fkey" FOREIGN KEY ("beforeMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerServiceHistory_afterMediaId_fkey" FOREIGN KEY ("afterMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CustomerServiceHistory_customerId_date_idx" ON "CustomerServiceHistory"("customerId", "date" DESC);
CREATE INDEX "CustomerServiceHistory_bookingId_idx" ON "CustomerServiceHistory"("bookingId");

CREATE TABLE "CustomerNotification" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "read" BOOLEAN NOT NULL DEFAULT false,
  "type" "NotificationType" NOT NULL DEFAULT 'system',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerNotification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerNotification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CustomerNotification_customerId_createdAt_idx" ON "CustomerNotification"("customerId", "createdAt" DESC);
CREATE INDEX "CustomerNotification_customerId_read_createdAt_idx" ON "CustomerNotification"("customerId", "read", "createdAt" DESC);

CREATE TABLE "SiteConfiguration" (
  "id" TEXT NOT NULL DEFAULT 'site',
  "brandName" TEXT NOT NULL DEFAULT '',
  "brandShort" TEXT NOT NULL DEFAULT '',
  "tagline" TEXT NOT NULL DEFAULT '',
  "statement" TEXT NOT NULL DEFAULT '',
  "city" TEXT NOT NULL DEFAULT '',
  "location" TEXT NOT NULL DEFAULT '',
  "locationShort" TEXT NOT NULL DEFAULT '',
  "whatsapp" TEXT NOT NULL DEFAULT '',
  "whatsappDisplay" TEXT NOT NULL DEFAULT '',
  "mapsQuery" TEXT NOT NULL DEFAULT '',
  "currency" TEXT NOT NULL DEFAULT 'TOMAN',
  "workingHoursNote" TEXT NOT NULL DEFAULT '',
  "seoTitle" TEXT NOT NULL DEFAULT '',
  "seoDescription" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "SiteConfiguration_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "SitePhone" (
  "id" TEXT NOT NULL,
  "siteConfigurationId" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "telephone" TEXT NOT NULL,
  "whatsapp" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "SitePhone_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SitePhone_siteConfigurationId_fkey" FOREIGN KEY ("siteConfigurationId") REFERENCES "SiteConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SitePhone_siteConfigurationId_sortOrder_idx" ON "SitePhone"("siteConfigurationId", "sortOrder");
CREATE TABLE "SiteSocialLink" (
  "id" TEXT NOT NULL,
  "siteConfigurationId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "icon" TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "SiteSocialLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SiteSocialLink_siteConfigurationId_fkey" FOREIGN KEY ("siteConfigurationId") REFERENCES "SiteConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SiteSocialLink_siteConfigurationId_sortOrder_idx" ON "SiteSocialLink"("siteConfigurationId", "sortOrder");

CREATE TABLE "CmsSection" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "titleFa" TEXT NOT NULL,
  "titleEn" TEXT,
  "subtitle" TEXT,
  "description" TEXT,
  "imageUrl" TEXT,
  "videoUrl" TEXT,
  "imageMediaId" TEXT,
  "videoMediaId" TEXT,
  "buttonText" TEXT,
  "buttonLink" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "mode" "CmsDisplayMode" NOT NULL DEFAULT 'both',
  "bgColor" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CmsSection_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CmsSection_key_key" UNIQUE ("key"),
  CONSTRAINT "CmsSection_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CmsSection_videoMediaId_fkey" FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CmsSection_isActive_sortOrder_idx" ON "CmsSection"("isActive", "sortOrder");

CREATE TABLE "CmsHero" (
  "id" TEXT NOT NULL DEFAULT 'hero',
  "titleFa" TEXT NOT NULL DEFAULT '',
  "titleEn" TEXT,
  "subtitle" TEXT NOT NULL DEFAULT '',
  "description" TEXT NOT NULL DEFAULT '',
  "imageUrl" TEXT NOT NULL DEFAULT '',
  "videoUrl" TEXT NOT NULL DEFAULT '',
  "imageMediaId" TEXT,
  "videoMediaId" TEXT,
  "ctaPrimary" TEXT NOT NULL DEFAULT '',
  "ctaSecondary" TEXT NOT NULL DEFAULT '',
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "CmsHero_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CmsHero_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CmsHero_videoMediaId_fkey" FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "LookbookEntry" (
  "id" TEXT NOT NULL,
  "titleFa" TEXT NOT NULL,
  "titleEn" TEXT,
  "description" TEXT NOT NULL DEFAULT '',
  "categoryId" TEXT NOT NULL,
  "subCategoryId" TEXT,
  "mediaType" "LookbookMediaType" NOT NULL DEFAULT 'single',
  "imageUrl" TEXT,
  "beforeImageUrl" TEXT,
  "afterImageUrl" TEXT,
  "videoUrl" TEXT,
  "videoThumbnailUrl" TEXT,
  "imageMediaId" TEXT,
  "beforeMediaId" TEXT,
  "afterMediaId" TEXT,
  "thumbnailMediaId" TEXT,
  "featured" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LookbookEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LookbookEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LookbookEntry_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LookbookEntry_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LookbookEntry_beforeMediaId_fkey" FOREIGN KEY ("beforeMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LookbookEntry_afterMediaId_fkey" FOREIGN KEY ("afterMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "LookbookEntry_thumbnailMediaId_fkey" FOREIGN KEY ("thumbnailMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "LookbookEntry_isActive_sortOrder_createdAt_idx" ON "LookbookEntry"("isActive", "sortOrder", "createdAt");
CREATE INDEX "LookbookEntry_categoryId_subCategoryId_isActive_idx" ON "LookbookEntry"("categoryId", "subCategoryId", "isActive");

CREATE TABLE "MediaUsage" (
  "id" TEXT NOT NULL,
  "mediaId" TEXT NOT NULL,
  "entityType" "MediaEntityType" NOT NULL,
  "entityId" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaUsage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaUsage_mediaId_entityType_entityId_field_key" UNIQUE ("mediaId", "entityType", "entityId", "field"),
  CONSTRAINT "MediaUsage_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "MediaUsage_entityType_entityId_idx" ON "MediaUsage"("entityType", "entityId");

CREATE TABLE "ActivityLog" (
  "id" TEXT NOT NULL,
  "actorType" TEXT NOT NULL DEFAULT 'system',
  "actorAdminId" TEXT,
  "actorCustomerId" TEXT,
  "action" TEXT NOT NULL,
  "entity" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "detail" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ActivityLog_actorAdminId_fkey" FOREIGN KEY ("actorAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "ActivityLog_actorCustomerId_fkey" FOREIGN KEY ("actorCustomerId") REFERENCES "CustomerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt" DESC);
CREATE INDEX "ActivityLog_entity_entityId_createdAt_idx" ON "ActivityLog"("entity", "entityId", "createdAt" DESC);
CREATE INDEX "ActivityLog_actorAdminId_createdAt_idx" ON "ActivityLog"("actorAdminId", "createdAt" DESC);
CREATE INDEX "ActivityLog_actorCustomerId_createdAt_idx" ON "ActivityLog"("actorCustomerId", "createdAt" DESC);
