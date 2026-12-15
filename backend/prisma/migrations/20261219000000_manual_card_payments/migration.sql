CREATE TYPE "PaymentSubmissionStatus" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "PaymentCardSettings" (
    "id" TEXT NOT NULL DEFAULT 'primary',
    "accountName" TEXT NOT NULL,
    "cardNumber" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "PaymentCardSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentSubmission" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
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

CREATE UNIQUE INDEX "PaymentSubmission_receiptStorageKey_key" ON "PaymentSubmission"("receiptStorageKey");
CREATE INDEX "PaymentSubmission_bookingId_submittedAt_idx" ON "PaymentSubmission"("bookingId", "submittedAt" DESC);
CREATE INDEX "PaymentSubmission_customerProfileId_submittedAt_idx" ON "PaymentSubmission"("customerProfileId", "submittedAt" DESC);
CREATE INDEX "PaymentSubmission_status_submittedAt_idx" ON "PaymentSubmission"("status", "submittedAt");

ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "CustomerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_reviewedByAdminId_fkey" FOREIGN KEY ("reviewedByAdminId") REFERENCES "AdminAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
