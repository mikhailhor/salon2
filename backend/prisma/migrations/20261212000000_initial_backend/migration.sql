CREATE TYPE "DepositType" AS ENUM ('fixed', 'percent');
CREATE TYPE "BookingStatus" AS ENUM ('pending', 'awaiting_payment', 'confirmed', 'completed', 'cancelled', 'rejected', 'no_show');
CREATE TYPE "PaymentStatus" AS ENUM ('unpaid', 'deposit_paid', 'paid', 'refunded');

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
  CONSTRAINT "ServiceCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ServiceCategory_slug_key" UNIQUE ("slug"),
  CONSTRAINT "ServiceCategory_priceToman_check" CHECK ("priceToman" IS NULL OR "priceToman" >= 0),
  CONSTRAINT "ServiceCategory_priceMaxToman_check" CHECK ("priceMaxToman" IS NULL OR "priceMaxToman" >= 0),
  CONSTRAINT "ServiceCategory_durationMinutes_check" CHECK ("durationMinutes" IS NULL OR "durationMinutes" > 0),
  CONSTRAINT "ServiceCategory_depositValue_check" CHECK ("depositValue" >= 0)
);
CREATE INDEX "ServiceCategory_parentId_isActive_sortOrder_idx" ON "ServiceCategory"("parentId", "isActive", "sortOrder");
CREATE INDEX "ServiceCategory_isActive_sortOrder_idx" ON "ServiceCategory"("isActive", "sortOrder");
ALTER TABLE "ServiceCategory" ADD CONSTRAINT "ServiceCategory_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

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
  CONSTRAINT "Specialist_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Specialist_capacityPerSlot_check" CHECK ("capacityPerSlot" > 0)
);

CREATE TABLE "SpecialistCategory" (
  "specialistId" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  CONSTRAINT "SpecialistCategory_pkey" PRIMARY KEY ("specialistId", "categoryId")
);
CREATE INDEX "SpecialistCategory_categoryId_idx" ON "SpecialistCategory"("categoryId");
ALTER TABLE "SpecialistCategory" ADD CONSTRAINT "SpecialistCategory_specialistId_fkey"
  FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpecialistCategory" ADD CONSTRAINT "SpecialistCategory_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WorkingHour" (
  "id" TEXT NOT NULL,
  "specialistId" TEXT NOT NULL,
  "dayOfWeek" INTEGER NOT NULL,
  "isWorking" BOOLEAN NOT NULL DEFAULT false,
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  CONSTRAINT "WorkingHour_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkingHour_specialistId_dayOfWeek_key" UNIQUE ("specialistId", "dayOfWeek"),
  CONSTRAINT "WorkingHour_dayOfWeek_check" CHECK ("dayOfWeek" BETWEEN 0 AND 6),
  CONSTRAINT "WorkingHour_start_end_check" CHECK ("startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute")
);
CREATE INDEX "WorkingHour_specialistId_idx" ON "WorkingHour"("specialistId");
ALTER TABLE "WorkingHour" ADD CONSTRAINT "WorkingHour_specialistId_fkey"
  FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WorkingBreak" (
  "id" TEXT NOT NULL,
  "workingHourId" TEXT NOT NULL,
  "startMinute" INTEGER NOT NULL,
  "endMinute" INTEGER NOT NULL,
  CONSTRAINT "WorkingBreak_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkingBreak_range_check" CHECK ("startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute")
);
CREATE INDEX "WorkingBreak_workingHourId_idx" ON "WorkingBreak"("workingHourId");
ALTER TABLE "WorkingBreak" ADD CONSTRAINT "WorkingBreak_workingHourId_fkey"
  FOREIGN KEY ("workingHourId") REFERENCES "WorkingHour"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SpecialistDayOff" (
  "id" TEXT NOT NULL,
  "specialistId" TEXT NOT NULL,
  "date" DATE NOT NULL,
  CONSTRAINT "SpecialistDayOff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SpecialistDayOff_specialistId_date_key" UNIQUE ("specialistId", "date")
);
CREATE INDEX "SpecialistDayOff_date_idx" ON "SpecialistDayOff"("date");
ALTER TABLE "SpecialistDayOff" ADD CONSTRAINT "SpecialistDayOff_specialistId_fkey"
  FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Holiday" (
  "date" DATE NOT NULL,
  "label" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Holiday_pkey" PRIMARY KEY ("date")
);

CREATE TABLE "SalonSettings" (
  "id" TEXT NOT NULL DEFAULT 'salon',
  "depositGlobalEnabled" BOOLEAN NOT NULL DEFAULT false,
  "depositGlobalType" "DepositType" NOT NULL DEFAULT 'percent',
  "depositGlobalValue" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "SalonSettings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SalonSettings_depositGlobalValue_check" CHECK ("depositGlobalValue" >= 0)
);

CREATE TABLE "Booking" (
  "id" TEXT NOT NULL,
  "customerId" TEXT,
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
  CONSTRAINT "Booking_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Booking_start_range_check" CHECK ("startMinute" BETWEEN 0 AND 1439),
  CONSTRAINT "Booking_duration_check" CHECK ("durationMinutes" > 0),
  CONSTRAINT "Booking_amounts_check" CHECK (
    "totalPriceToman" >= 0 AND "depositAmountToman" >= 0 AND
    "remainingToman" >= 0 AND "depositAmountToman" <= "totalPriceToman" AND
    "remainingToman" = "totalPriceToman" - "depositAmountToman"
  )
);
CREATE INDEX "Booking_specialistId_date_status_idx" ON "Booking"("specialistId", "date", "status");
CREATE INDEX "Booking_serviceId_date_idx" ON "Booking"("serviceId", "date");
CREATE INDEX "Booking_customerId_createdAt_idx" ON "Booking"("customerId", "createdAt");
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_subCategoryId_fkey"
  FOREIGN KEY ("subCategoryId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_serviceId_fkey"
  FOREIGN KEY ("serviceId") REFERENCES "ServiceCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_specialistId_fkey"
  FOREIGN KEY ("specialistId") REFERENCES "Specialist"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
