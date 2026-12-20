-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('pending', 'awaiting_payment', 'confirmed', 'completed', 'cancelled', 'rejected', 'no_show');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('unpaid', 'deposit_paid', 'paid', 'refunded');

-- CreateEnum
CREATE TYPE "LookbookMediaType" AS ENUM ('single', 'beforeAfter', 'video');

-- CreateEnum
CREATE TYPE "CmsDisplayMode" AS ENUM ('both', 'cinematic', 'standard');

-- CreateEnum
CREATE TYPE "CustomerHistoryStatus" AS ENUM ('completed', 'in_progress');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('booking', 'system', 'promotion');

-- CreateEnum
CREATE TYPE "MediaEntityType" AS ENUM ('lookbook', 'cmsSection', 'cmsHero', 'customerHistory');

-- CreateEnum
CREATE TYPE "CustomerPreferenceKey" AS ENUM ('cinematic', 'performance');

-- CreateEnum
CREATE TYPE "QuarantinedMediaVisibilityStatus" AS ENUM ('unknown');

-- CreateEnum
CREATE TYPE "QuarantinedMediaBytesStatus" AS ENUM ('stored', 'unavailable', 'overLimit');

-- CreateEnum
CREATE TYPE "PaymentSubmissionStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "ServiceCategory" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "nameFa" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "descriptionFa" TEXT NOT NULL DEFAULT '',
    "descriptionEn" TEXT NOT NULL DEFAULT '',
    "image" TEXT,
    "icon" TEXT,
    "parentId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "color" TEXT,
    "priceToman" INTEGER,
    "priceMaxToman" INTEGER,
    "durationMinutes" INTEGER,
    "depositEnabled" BOOLEAN NOT NULL DEFAULT false,
    "depositType" "DepositType" NOT NULL DEFAULT 'percent',
    "depositValue" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServiceCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegacyService" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "nameFa" TEXT NOT NULL DEFAULT '',
    "nameEn" TEXT NOT NULL DEFAULT '',
    "categoryId" TEXT,
    "price" INTEGER,
    "durationMinutes" INTEGER,

    CONSTRAINT "LegacyService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Specialist" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameEn" TEXT,
    "role" TEXT NOT NULL DEFAULT '',
    "bio" TEXT NOT NULL DEFAULT '',
    "image" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "capacityPerSlot" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Specialist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecialistCategory" (
    "specialistId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,

    CONSTRAINT "SpecialistCategory_pkey" PRIMARY KEY ("specialistId","categoryId")
);

-- CreateTable
CREATE TABLE "WorkingHour" (
    "id" TEXT NOT NULL,
    "specialistId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "isWorking" BOOLEAN NOT NULL DEFAULT false,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "WorkingHour_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkingBreak" (
    "id" TEXT NOT NULL,
    "workingHourId" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "WorkingBreak_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecialistDayOff" (
    "id" TEXT NOT NULL,
    "specialistId" TEXT NOT NULL,
    "date" DATE NOT NULL,

    CONSTRAINT "SpecialistDayOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Holiday" (
    "date" DATE NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "SalonSettings" (
    "id" TEXT NOT NULL DEFAULT 'salon',
    "depositGlobalEnabled" BOOLEAN NOT NULL DEFAULT false,
    "depositGlobalType" "DepositType" NOT NULL DEFAULT 'percent',
    "depositGlobalValue" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SalonSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAccount" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "customerProfileId" TEXT,
    "categoryId" TEXT NOT NULL,
    "subCategoryId" TEXT,
    "serviceId" TEXT NOT NULL,
    "specialistId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "jalaliDate" TEXT NOT NULL,
    "timeSlot" TEXT NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'pending',
    "totalPriceToman" INTEGER NOT NULL,
    "depositAmountToman" INTEGER NOT NULL DEFAULT 0,
    "remainingToman" INTEGER NOT NULL,
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'unpaid',
    "notes" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerEmail" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "CustomerProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerCredential" (
    "customerId" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerCredential_pkey" PRIMARY KEY ("customerId")
);

-- CreateTable
CREATE TABLE "CustomerSession" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerPreference" (
    "customerId" TEXT NOT NULL,
    "key" "CustomerPreferenceKey" NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CustomerPreference_pkey" PRIMARY KEY ("customerId","key")
);

-- CreateTable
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

    CONSTRAINT "CustomerServiceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerNotification" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "type" "NotificationType" NOT NULL DEFAULT 'system',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

-- CreateTable
CREATE TABLE "SitePhone" (
    "id" TEXT NOT NULL,
    "siteConfigurationId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "telephone" TEXT NOT NULL,
    "whatsapp" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SitePhone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SiteSocialLink" (
    "id" TEXT NOT NULL,
    "siteConfigurationId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteSocialLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "CmsSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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

    CONSTRAINT "CmsHero_pkey" PRIMARY KEY ("id")
);

-- CreateTable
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
    "videoMediaId" TEXT,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LookbookEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" BIGINT NOT NULL,
    "sha256" TEXT NOT NULL,
    "altText" TEXT NOT NULL DEFAULT '',
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "everPublic" BOOLEAN NOT NULL DEFAULT false,
    "legacyUsedIn" JSONB,
    "legacySizeLabel" TEXT,
    "uploadedByAdminId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaUsage" (
    "id" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "entityType" "MediaEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrowserDataImport" (
    "id" TEXT NOT NULL,
    "backupSha256" TEXT NOT NULL,
    "schemaVersion" INTEGER NOT NULL,
    "exportedAt" TIMESTAMPTZ(3) NOT NULL,
    "adminId" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrowserDataImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaRecoveryImport" (
    "id" TEXT NOT NULL,
    "sourceBackupSha256" TEXT NOT NULL,
    "recoveryStage" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MediaRecoveryImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuarantinedMediaAsset" (
    "id" TEXT NOT NULL,
    "originalSourceId" TEXT NOT NULL,
    "sourceBackupSha256" TEXT NOT NULL,
    "sourceOrdinal" INTEGER NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT,
    "byteSize" BIGINT,
    "sha256" TEXT,
    "storageKey" TEXT,
    "sourceReferenceHash" TEXT,
    "sourceReferenceKind" TEXT NOT NULL,
    "originalMetadata" JSONB NOT NULL,
    "legacyUsedIn" JSONB,
    "visibilityStatus" "QuarantinedMediaVisibilityStatus" NOT NULL DEFAULT 'unknown',
    "bytesStatus" "QuarantinedMediaBytesStatus" NOT NULL DEFAULT 'unavailable',
    "recoveryImportId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuarantinedMediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "actorType" TEXT NOT NULL DEFAULT 'system',
    "actorAdminId" TEXT,
    "actorCustomerId" TEXT,
    "legacyActorId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestPaymentAccess" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),
    "attemptWindowStartedAt" TIMESTAMPTZ(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestPaymentAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentCardSettings" (
    "id" TEXT NOT NULL DEFAULT 'primary',
    "accountName" TEXT NOT NULL,
    "cardNumber" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PaymentCardSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentSubmission" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "customerProfileId" TEXT,
    "guestPaymentAccessId" TEXT,
    "depositAmountToman" INTEGER NOT NULL,
    "receiptStorageKey" TEXT NOT NULL,
    "receiptMimeType" TEXT NOT NULL,
    "receiptByteSize" BIGINT NOT NULL,
    "receiptSha256" TEXT NOT NULL,
    "status" "PaymentSubmissionStatus" NOT NULL DEFAULT 'pending',
    "reviewReason" TEXT,
    "submittedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),
    "reviewedByAdminId" TEXT,

    CONSTRAINT "PaymentSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCategory_slug_key" ON "ServiceCategory"("slug");

-- CreateIndex
CREATE INDEX "ServiceCategory_parentId_isActive_sortOrder_idx" ON "ServiceCategory"("parentId", "isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "ServiceCategory_isActive_sortOrder_idx" ON "ServiceCategory"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "LegacyService_categoryId_idx" ON "LegacyService"("categoryId");

-- CreateIndex
CREATE INDEX "SpecialistCategory_categoryId_idx" ON "SpecialistCategory"("categoryId");

-- CreateIndex
CREATE INDEX "WorkingHour_specialistId_idx" ON "WorkingHour"("specialistId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkingHour_specialistId_dayOfWeek_key" ON "WorkingHour"("specialistId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "WorkingBreak_workingHourId_idx" ON "WorkingBreak"("workingHourId");

-- CreateIndex
CREATE INDEX "SpecialistDayOff_date_idx" ON "SpecialistDayOff"("date");

-- CreateIndex
CREATE UNIQUE INDEX "SpecialistDayOff_specialistId_date_key" ON "SpecialistDayOff"("specialistId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AdminAccount_username_key" ON "AdminAccount"("username");

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminSession_adminId_expiresAt_idx" ON "AdminSession"("adminId", "expiresAt");

-- CreateIndex
CREATE INDEX "AdminSession_expiresAt_idx" ON "AdminSession"("expiresAt");

-- CreateIndex
CREATE INDEX "Booking_customerProfileId_createdAt_idx" ON "Booking"("customerProfileId", "createdAt");

-- CreateIndex
CREATE INDEX "Booking_specialistId_date_status_idx" ON "Booking"("specialistId", "date", "status");

-- CreateIndex
CREATE INDEX "Booking_serviceId_date_idx" ON "Booking"("serviceId", "date");

-- CreateIndex
CREATE INDEX "Booking_customerId_createdAt_idx" ON "Booking"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerProfile_phone_key" ON "CustomerProfile"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerProfile_email_key" ON "CustomerProfile"("email");

-- CreateIndex
CREATE INDEX "CustomerProfile_createdAt_idx" ON "CustomerProfile"("createdAt");

-- CreateIndex
CREATE INDEX "CustomerProfile_isActive_fullName_idx" ON "CustomerProfile"("isActive", "fullName");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerSession_tokenHash_key" ON "CustomerSession"("tokenHash");

-- CreateIndex
CREATE INDEX "CustomerSession_customerId_expiresAt_idx" ON "CustomerSession"("customerId", "expiresAt");

-- CreateIndex
CREATE INDEX "CustomerSession_expiresAt_idx" ON "CustomerSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerServiceHistory_bookingId_key" ON "CustomerServiceHistory"("bookingId");

-- CreateIndex
CREATE INDEX "CustomerServiceHistory_customerId_date_idx" ON "CustomerServiceHistory"("customerId", "date" DESC);

-- CreateIndex
CREATE INDEX "CustomerServiceHistory_bookingId_idx" ON "CustomerServiceHistory"("bookingId");

-- CreateIndex
CREATE INDEX "CustomerNotification_customerId_createdAt_idx" ON "CustomerNotification"("customerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "CustomerNotification_customerId_read_createdAt_idx" ON "CustomerNotification"("customerId", "read", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "SitePhone_siteConfigurationId_sortOrder_idx" ON "SitePhone"("siteConfigurationId", "sortOrder");

-- CreateIndex
CREATE INDEX "SiteSocialLink_siteConfigurationId_sortOrder_idx" ON "SiteSocialLink"("siteConfigurationId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CmsSection_key_key" ON "CmsSection"("key");

-- CreateIndex
CREATE INDEX "CmsSection_isActive_sortOrder_idx" ON "CmsSection"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "LookbookEntry_isActive_sortOrder_createdAt_idx" ON "LookbookEntry"("isActive", "sortOrder", "createdAt");

-- CreateIndex
CREATE INDEX "LookbookEntry_categoryId_subCategoryId_isActive_idx" ON "LookbookEntry"("categoryId", "subCategoryId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_createdAt_idx" ON "MediaAsset"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "MediaAsset_mimeType_createdAt_idx" ON "MediaAsset"("mimeType", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "MediaUsage_entityType_entityId_idx" ON "MediaUsage"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaUsage_mediaId_entityType_entityId_field_key" ON "MediaUsage"("mediaId", "entityType", "entityId", "field");

-- CreateIndex
CREATE UNIQUE INDEX "BrowserDataImport_backupSha256_key" ON "BrowserDataImport"("backupSha256");

-- CreateIndex
CREATE INDEX "BrowserDataImport_adminId_createdAt_idx" ON "BrowserDataImport"("adminId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "MediaRecoveryImport_adminId_createdAt_idx" ON "MediaRecoveryImport"("adminId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "MediaRecoveryImport_sourceBackupSha256_recoveryStage_key" ON "MediaRecoveryImport"("sourceBackupSha256", "recoveryStage");

-- CreateIndex
CREATE UNIQUE INDEX "QuarantinedMediaAsset_storageKey_key" ON "QuarantinedMediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "QuarantinedMediaAsset_sourceBackupSha256_originalSourceId_idx" ON "QuarantinedMediaAsset"("sourceBackupSha256", "originalSourceId");

-- CreateIndex
CREATE INDEX "QuarantinedMediaAsset_createdAt_idx" ON "QuarantinedMediaAsset"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "QuarantinedMediaAsset_bytesStatus_visibilityStatus_idx" ON "QuarantinedMediaAsset"("bytesStatus", "visibilityStatus");

-- CreateIndex
CREATE INDEX "QuarantinedMediaAsset_sha256_idx" ON "QuarantinedMediaAsset"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "QuarantinedMediaAsset_sourceBackupSha256_sourceOrdinal_key" ON "QuarantinedMediaAsset"("sourceBackupSha256", "sourceOrdinal");

-- CreateIndex
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "ActivityLog_entity_entityId_createdAt_idx" ON "ActivityLog"("entity", "entityId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ActivityLog_actorAdminId_createdAt_idx" ON "ActivityLog"("actorAdminId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ActivityLog_actorCustomerId_createdAt_idx" ON "ActivityLog"("actorCustomerId", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "GuestPaymentAccess_bookingId_key" ON "GuestPaymentAccess"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "GuestPaymentAccess_tokenHash_key" ON "GuestPaymentAccess"("tokenHash");

-- CreateIndex
CREATE INDEX "GuestPaymentAccess_expiresAt_revokedAt_idx" ON "GuestPaymentAccess"("expiresAt", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSubmission_receiptStorageKey_key" ON "PaymentSubmission"("receiptStorageKey");

-- CreateIndex
CREATE INDEX "PaymentSubmission_bookingId_submittedAt_idx" ON "PaymentSubmission"("bookingId", "submittedAt" DESC);

-- CreateIndex
CREATE INDEX "PaymentSubmission_customerProfileId_submittedAt_idx" ON "PaymentSubmission"("customerProfileId", "submittedAt" DESC);

-- CreateIndex
CREATE INDEX "PaymentSubmission_status_submittedAt_idx" ON "PaymentSubmission"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "PaymentSubmission_guestPaymentAccessId_submittedAt_idx" ON "PaymentSubmission"("guestPaymentAccessId", "submittedAt" DESC);

-- AddForeignKey
ALTER TABLE "ServiceCategory" ADD CONSTRAINT "ServiceCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LegacyService" ADD CONSTRAINT "LegacyService_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialistCategory" ADD CONSTRAINT "SpecialistCategory_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialistCategory" ADD CONSTRAINT "SpecialistCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkingHour" ADD CONSTRAINT "WorkingHour_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkingBreak" ADD CONSTRAINT "WorkingBreak_workingHourId_fkey" FOREIGN KEY ("workingHourId") REFERENCES "WorkingHour"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecialistDayOff" ADD CONSTRAINT "SpecialistDayOff_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCredential" ADD CONSTRAINT "CustomerCredential_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerSession" ADD CONSTRAINT "CustomerSession_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerPreference" ADD CONSTRAINT "CustomerPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_specialistId_fkey" FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_beforeMediaId_fkey" FOREIGN KEY ("beforeMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerServiceHistory" ADD CONSTRAINT "CustomerServiceHistory_afterMediaId_fkey" FOREIGN KEY ("afterMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotification" ADD CONSTRAINT "CustomerNotification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SitePhone" ADD CONSTRAINT "SitePhone_siteConfigurationId_fkey" FOREIGN KEY ("siteConfigurationId") REFERENCES "SiteConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SiteSocialLink" ADD CONSTRAINT "SiteSocialLink_siteConfigurationId_fkey" FOREIGN KEY ("siteConfigurationId") REFERENCES "SiteConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsSection" ADD CONSTRAINT "CmsSection_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsSection" ADD CONSTRAINT "CmsSection_videoMediaId_fkey" FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsHero" ADD CONSTRAINT "CmsHero_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CmsHero" ADD CONSTRAINT "CmsHero_videoMediaId_fkey" FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_subCategoryId_fkey" FOREIGN KEY ("subCategoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_beforeMediaId_fkey" FOREIGN KEY ("beforeMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_afterMediaId_fkey" FOREIGN KEY ("afterMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_thumbnailMediaId_fkey" FOREIGN KEY ("thumbnailMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_videoMediaId_fkey" FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_uploadedByAdminId_fkey" FOREIGN KEY ("uploadedByAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaUsage" ADD CONSTRAINT "MediaUsage_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrowserDataImport" ADD CONSTRAINT "BrowserDataImport_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaRecoveryImport" ADD CONSTRAINT "MediaRecoveryImport_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuarantinedMediaAsset" ADD CONSTRAINT "QuarantinedMediaAsset_recoveryImportId_fkey" FOREIGN KEY ("recoveryImportId") REFERENCES "MediaRecoveryImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorAdminId_fkey" FOREIGN KEY ("actorAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorCustomerId_fkey" FOREIGN KEY ("actorCustomerId") REFERENCES "CustomerProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestPaymentAccess" ADD CONSTRAINT "GuestPaymentAccess_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_guestPaymentAccessId_fkey" FOREIGN KEY ("guestPaymentAccessId") REFERENCES "GuestPaymentAccess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_reviewedByAdminId_fkey" FOREIGN KEY ("reviewedByAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
