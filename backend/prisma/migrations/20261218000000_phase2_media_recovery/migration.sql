CREATE TYPE "QuarantinedMediaVisibilityStatus" AS ENUM ('unknown');
CREATE TYPE "QuarantinedMediaBytesStatus" AS ENUM ('stored', 'unavailable', 'overLimit');

CREATE TABLE "MediaRecoveryImport" (
  "id" TEXT NOT NULL,
  "sourceBackupSha256" TEXT NOT NULL,
  "recoveryStage" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "result" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "MediaRecoveryImport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaRecoveryImport_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MediaRecoveryImport_sourceBackupSha256_recoveryStage_key" ON "MediaRecoveryImport"("sourceBackupSha256", "recoveryStage");
CREATE INDEX "MediaRecoveryImport_adminId_createdAt_idx" ON "MediaRecoveryImport"("adminId", "createdAt" DESC);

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
  CONSTRAINT "QuarantinedMediaAsset_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "QuarantinedMediaAsset_storageKey_key" UNIQUE ("storageKey"),
  CONSTRAINT "QuarantinedMediaAsset_recoveryImportId_fkey" FOREIGN KEY ("recoveryImportId") REFERENCES "MediaRecoveryImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "QuarantinedMediaAsset_sourceBackupSha256_sourceOrdinal_key" ON "QuarantinedMediaAsset"("sourceBackupSha256", "sourceOrdinal");
CREATE INDEX "QuarantinedMediaAsset_sourceBackupSha256_originalSourceId_idx" ON "QuarantinedMediaAsset"("sourceBackupSha256", "originalSourceId");
CREATE INDEX "QuarantinedMediaAsset_createdAt_idx" ON "QuarantinedMediaAsset"("createdAt" DESC);
CREATE INDEX "QuarantinedMediaAsset_bytesStatus_visibilityStatus_idx" ON "QuarantinedMediaAsset"("bytesStatus", "visibilityStatus");
CREATE INDEX "QuarantinedMediaAsset_sha256_idx" ON "QuarantinedMediaAsset"("sha256");
