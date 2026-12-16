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

CREATE UNIQUE INDEX "GuestPaymentAccess_bookingId_key" ON "GuestPaymentAccess"("bookingId");
CREATE UNIQUE INDEX "GuestPaymentAccess_tokenHash_key" ON "GuestPaymentAccess"("tokenHash");
CREATE INDEX "GuestPaymentAccess_expiresAt_revokedAt_idx" ON "GuestPaymentAccess"("expiresAt", "revokedAt");

ALTER TABLE "GuestPaymentAccess" ADD CONSTRAINT "GuestPaymentAccess_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PaymentSubmission" ALTER COLUMN "customerProfileId" DROP NOT NULL;
ALTER TABLE "PaymentSubmission" ADD COLUMN "guestPaymentAccessId" TEXT;
CREATE INDEX "PaymentSubmission_guestPaymentAccessId_submittedAt_idx" ON "PaymentSubmission"("guestPaymentAccessId", "submittedAt" DESC);
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_guestPaymentAccessId_fkey" FOREIGN KEY ("guestPaymentAccessId") REFERENCES "GuestPaymentAccess"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_exactly_one_submitter_check" CHECK (("customerProfileId" IS NOT NULL) <> ("guestPaymentAccessId" IS NOT NULL));
