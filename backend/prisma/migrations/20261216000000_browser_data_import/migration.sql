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

CREATE UNIQUE INDEX "BrowserDataImport_backupSha256_key" ON "BrowserDataImport"("backupSha256");
CREATE INDEX "BrowserDataImport_adminId_createdAt_idx" ON "BrowserDataImport"("adminId", "createdAt" DESC);
CREATE INDEX "LegacyService_categoryId_idx" ON "LegacyService"("categoryId");
ALTER TABLE "BrowserDataImport" ADD CONSTRAINT "BrowserDataImport_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LegacyService" ADD CONSTRAINT "LegacyService_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MediaAsset" ADD COLUMN "legacyUsedIn" JSONB;
ALTER TABLE "MediaAsset" ADD COLUMN "legacySizeLabel" TEXT;
ALTER TABLE "ActivityLog" ADD COLUMN "legacyActorId" TEXT;
