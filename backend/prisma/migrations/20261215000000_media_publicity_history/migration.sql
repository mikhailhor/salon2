ALTER TABLE "MediaAsset"
  ADD COLUMN "everPublic" BOOLEAN NOT NULL DEFAULT false;

UPDATE "MediaAsset"
SET "everPublic" = true
WHERE "isPublic" = true;
