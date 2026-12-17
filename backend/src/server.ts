import { buildApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { PrismaSalonRepository } from "./repositories/prismaSalonRepository.js";
import { PrismaAdminAuthRepository } from "./repositories/prismaAdminAuthRepository.js";
import { PrismaAdminCategoryRepository } from "./repositories/prismaAdminCategoryRepository.js";
import { PrismaAdminSpecialistRepository } from "./repositories/prismaAdminSpecialistRepository.js";
import { PrismaAdminSettingsRepository } from "./repositories/prismaAdminSettingsRepository.js";
import { PrismaAdminBookingRepository } from "./repositories/prismaAdminBookingRepository.js";
import { PrismaAdminReportRepository } from "./repositories/prismaAdminReportRepository.js";
import { AdminAuthService } from "./services/adminAuthService.js";
import { AdminCategoryService } from "./services/adminCategoryService.js";
import { AdminSpecialistService } from "./services/adminSpecialistService.js";
import { AdminSettingsService } from "./services/adminSettingsService.js";
import { AdminBookingService } from "./services/adminBookingService.js";
import { AdminReportService } from "./services/adminReportService.js";
import { SalonService } from "./services/salonService.js";
import { CustomerAuthService } from "./services/customerAuthService.js";
import { LocalMediaStorageService } from "./services/mediaStorageService.js";
import { PersistentDataService } from "./services/persistentDataService.js";
import { BrowserBackupPreviewService, PrismaBrowserBackupPreviewRepository } from "./services/browserBackupPreviewService.js";
import { BrowserBackupMediaAuditService, PrismaBrowserBackupMediaAuditRepository } from "./services/browserBackupMediaAuditService.js";
import { BrowserBackupFieldCompletionService } from "./services/browserBackupFieldCompletionService.js";
import { BrowserBackupImportService } from "./services/browserBackupImportService.js";
import { BrowserBackupMediaRecoveryService } from "./services/browserBackupMediaRecoveryService.js";
import { parseTrustedProxyCidrs } from "./trustedProxyConfig.js";

// Validate proxy trust before initializing Prisma or attempting admin bootstrap.
const trustedProxyCidrs = parseTrustedProxyCidrs(process.env.TRUSTED_PROXY_CIDRS);
const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("PORT must be an integer between 1 and 65535");

const prisma = await createPrismaClient();
const repository = new PrismaSalonRepository(prisma);
const salonService = new SalonService(repository);
const adminAuth = new AdminAuthService(new PrismaAdminAuthRepository(prisma));
const adminCategories = new AdminCategoryService(new PrismaAdminCategoryRepository(prisma));
const adminSpecialists = new AdminSpecialistService(new PrismaAdminSpecialistRepository(prisma));
const adminSettings = new AdminSettingsService(new PrismaAdminSettingsRepository(prisma));
const adminBookings = new AdminBookingService(new PrismaAdminBookingRepository(prisma));
const adminReports = new AdminReportService(new PrismaAdminReportRepository(prisma));
const customerAuth = new CustomerAuthService(prisma);
const mediaStorage = new LocalMediaStorageService();
const persistentData = new PersistentDataService(prisma, mediaStorage);
const browserBackupPreview = new BrowserBackupPreviewService(new PrismaBrowserBackupPreviewRepository(prisma));
const browserBackupMediaAudit = new BrowserBackupMediaAuditService(new PrismaBrowserBackupMediaAuditRepository(prisma), mediaStorage);
const browserBackupFieldCompletion = new BrowserBackupFieldCompletionService(prisma);
const browserBackupImporter = new BrowserBackupImportService(prisma, () => new Date(), mediaStorage);
const browserBackupMediaRecovery = new BrowserBackupMediaRecoveryService(prisma, mediaStorage);
let bootstrapUsername = process.env.ADMIN_BOOTSTRAP_USERNAME;
let bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
if (Boolean(bootstrapUsername) !== Boolean(bootstrapPassword)) {
  throw new Error("Set both ADMIN_BOOTSTRAP_USERNAME and ADMIN_BOOTSTRAP_PASSWORD for one-time admin bootstrap");
}
if (bootstrapUsername && bootstrapPassword) {
  try {
    await adminAuth.bootstrap(bootstrapUsername, bootstrapPassword);
  } finally {
    delete process.env.ADMIN_BOOTSTRAP_USERNAME;
    delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
    bootstrapUsername = undefined;
    bootstrapPassword = undefined;
  }
}
const allowedAdminOrigins = (process.env.ADMIN_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
const allowedCustomerOrigins = (process.env.CUSTOMER_ALLOWED_ORIGINS ?? process.env.ADMIN_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
const app = buildApp(salonService, {
  logger: { redact: ["req.headers.cookie", "req.headers.authorization", "req.headers.x-csrf-token", "req.body.password", "req.body", "res.headers.set-cookie"] },
  adminAuth,
  adminCategories,
  adminSpecialists,
  adminSettings,
  adminBookings,
  adminReports,
  customerAuth,
  persistentData,
  browserBackupPreview,
  browserBackupMediaAudit,
  browserBackupFieldCompletion,
  browserBackupImporter,
  browserBackupMediaRecovery,
  allowedAdminOrigins,
  allowedCustomerOrigins,
  trustedProxyCidrs,
});

async function shutdown(signal: string) {
  app.log.info({ signal }, "Shutting down");
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error({ err: error }, "Failed to start backend");
  await prisma.$disconnect();
  process.exitCode = 1;
}
