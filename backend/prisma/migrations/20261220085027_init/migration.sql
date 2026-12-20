/*
  Warnings:

  - You are about to drop the `ActivityLog` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `AdminAccount` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `AdminSession` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Booking` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `BrowserDataImport` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CmsHero` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CmsSection` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerCredential` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerNotification` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerPreference` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerProfile` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerServiceHistory` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `CustomerSession` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `GuestPaymentAccess` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Holiday` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `LegacyService` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `LookbookEntry` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `MediaAsset` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `MediaRecoveryImport` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `MediaUsage` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PaymentCardSettings` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PaymentSubmission` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `QuarantinedMediaAsset` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SalonSettings` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ServiceCategory` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SiteConfiguration` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SitePhone` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SiteSocialLink` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Specialist` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SpecialistCategory` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `SpecialistDayOff` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `WorkingBreak` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `WorkingHour` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "ActivityLog" DROP CONSTRAINT "ActivityLog_actorAdminId_fkey";

-- DropForeignKey
ALTER TABLE "ActivityLog" DROP CONSTRAINT "ActivityLog_actorCustomerId_fkey";

-- DropForeignKey
ALTER TABLE "AdminSession" DROP CONSTRAINT "AdminSession_adminId_fkey";

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_customerProfileId_fkey";

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_serviceId_fkey";

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_specialistId_fkey";

-- DropForeignKey
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_subCategoryId_fkey";

-- DropForeignKey
ALTER TABLE "BrowserDataImport" DROP CONSTRAINT "BrowserDataImport_adminId_fkey";

-- DropForeignKey
ALTER TABLE "CmsHero" DROP CONSTRAINT "CmsHero_imageMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CmsHero" DROP CONSTRAINT "CmsHero_videoMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CmsSection" DROP CONSTRAINT "CmsSection_imageMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CmsSection" DROP CONSTRAINT "CmsSection_videoMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerCredential" DROP CONSTRAINT "CustomerCredential_customerId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerNotification" DROP CONSTRAINT "CustomerNotification_customerId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerPreference" DROP CONSTRAINT "CustomerPreference_customerId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_afterMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_beforeMediaId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_customerId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerServiceHistory" DROP CONSTRAINT "CustomerServiceHistory_specialistId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerSession" DROP CONSTRAINT "CustomerSession_customerId_fkey";

-- DropForeignKey
ALTER TABLE "GuestPaymentAccess" DROP CONSTRAINT "GuestPaymentAccess_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "LegacyService" DROP CONSTRAINT "LegacyService_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_afterMediaId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_beforeMediaId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_imageMediaId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_subCategoryId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_thumbnailMediaId_fkey";

-- DropForeignKey
ALTER TABLE "LookbookEntry" DROP CONSTRAINT "LookbookEntry_videoMediaId_fkey";

-- DropForeignKey
ALTER TABLE "MediaAsset" DROP CONSTRAINT "MediaAsset_uploadedByAdminId_fkey";

-- DropForeignKey
ALTER TABLE "MediaRecoveryImport" DROP CONSTRAINT "MediaRecoveryImport_adminId_fkey";

-- DropForeignKey
ALTER TABLE "MediaUsage" DROP CONSTRAINT "MediaUsage_mediaId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentSubmission" DROP CONSTRAINT "PaymentSubmission_bookingId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentSubmission" DROP CONSTRAINT "PaymentSubmission_customerProfileId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentSubmission" DROP CONSTRAINT "PaymentSubmission_guestPaymentAccessId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentSubmission" DROP CONSTRAINT "PaymentSubmission_reviewedByAdminId_fkey";

-- DropForeignKey
ALTER TABLE "QuarantinedMediaAsset" DROP CONSTRAINT "QuarantinedMediaAsset_recoveryImportId_fkey";

-- DropForeignKey
ALTER TABLE "ServiceCategory" DROP CONSTRAINT "ServiceCategory_parentId_fkey";

-- DropForeignKey
ALTER TABLE "SitePhone" DROP CONSTRAINT "SitePhone_siteConfigurationId_fkey";

-- DropForeignKey
ALTER TABLE "SiteSocialLink" DROP CONSTRAINT "SiteSocialLink_siteConfigurationId_fkey";

-- DropForeignKey
ALTER TABLE "SpecialistCategory" DROP CONSTRAINT "SpecialistCategory_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "SpecialistCategory" DROP CONSTRAINT "SpecialistCategory_specialistId_fkey";

-- DropForeignKey
ALTER TABLE "SpecialistDayOff" DROP CONSTRAINT "SpecialistDayOff_specialistId_fkey";

-- DropForeignKey
ALTER TABLE "WorkingBreak" DROP CONSTRAINT "WorkingBreak_workingHourId_fkey";

-- DropForeignKey
ALTER TABLE "WorkingHour" DROP CONSTRAINT "WorkingHour_specialistId_fkey";

-- DropTable
DROP TABLE "ActivityLog";

-- DropTable
DROP TABLE "AdminAccount";

-- DropTable
DROP TABLE "AdminSession";

-- DropTable
DROP TABLE "Booking";

-- DropTable
DROP TABLE "BrowserDataImport";

-- DropTable
DROP TABLE "CmsHero";

-- DropTable
DROP TABLE "CmsSection";

-- DropTable
DROP TABLE "CustomerCredential";

-- DropTable
DROP TABLE "CustomerNotification";

-- DropTable
DROP TABLE "CustomerPreference";

-- DropTable
DROP TABLE "CustomerProfile";

-- DropTable
DROP TABLE "CustomerServiceHistory";

-- DropTable
DROP TABLE "CustomerSession";

-- DropTable
DROP TABLE "GuestPaymentAccess";

-- DropTable
DROP TABLE "Holiday";

-- DropTable
DROP TABLE "LegacyService";

-- DropTable
DROP TABLE "LookbookEntry";

-- DropTable
DROP TABLE "MediaAsset";

-- DropTable
DROP TABLE "MediaRecoveryImport";

-- DropTable
DROP TABLE "MediaUsage";

-- DropTable
DROP TABLE "PaymentCardSettings";

-- DropTable
DROP TABLE "PaymentSubmission";

-- DropTable
DROP TABLE "QuarantinedMediaAsset";

-- DropTable
DROP TABLE "SalonSettings";

-- DropTable
DROP TABLE "ServiceCategory";

-- DropTable
DROP TABLE "SiteConfiguration";

-- DropTable
DROP TABLE "SitePhone";

-- DropTable
DROP TABLE "SiteSocialLink";

-- DropTable
DROP TABLE "Specialist";

-- DropTable
DROP TABLE "SpecialistCategory";

-- DropTable
DROP TABLE "SpecialistDayOff";

-- DropTable
DROP TABLE "WorkingBreak";

-- DropTable
DROP TABLE "WorkingHour";

-- DropEnum
DROP TYPE "BookingStatus";

-- DropEnum
DROP TYPE "CmsDisplayMode";

-- DropEnum
DROP TYPE "CustomerHistoryStatus";

-- DropEnum
DROP TYPE "CustomerPreferenceKey";

-- DropEnum
DROP TYPE "LookbookMediaType";

-- DropEnum
DROP TYPE "MediaEntityType";

-- DropEnum
DROP TYPE "NotificationType";

-- DropEnum
DROP TYPE "PaymentStatus";

-- DropEnum
DROP TYPE "PaymentSubmissionStatus";

-- DropEnum
DROP TYPE "QuarantinedMediaBytesStatus";

-- DropEnum
DROP TYPE "QuarantinedMediaVisibilityStatus";
