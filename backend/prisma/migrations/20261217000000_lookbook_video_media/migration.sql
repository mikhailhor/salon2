-- Preserve the original uploaded video asset as a relational media reference.
ALTER TABLE "LookbookEntry" ADD COLUMN "videoMediaId" TEXT;
ALTER TABLE "LookbookEntry" ADD CONSTRAINT "LookbookEntry_videoMediaId_fkey"
  FOREIGN KEY ("videoMediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
