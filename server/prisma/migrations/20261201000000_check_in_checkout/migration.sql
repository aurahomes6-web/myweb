-- Post-booking paid early check-in / late checkout requests.
--
-- Additive only: no existing booking, payment, coupon, Airbnb or guest rows are
-- touched. Apply with `prisma migrate deploy` (this project never auto-applies
-- migrations). No duration or price options are seeded — admins create them.

-- CreateEnum
CREATE TYPE "CheckInCheckoutOptionType" AS ENUM ('EARLY_CHECK_IN', 'LATE_CHECKOUT');

-- CreateTable
CREATE TABLE "CheckInCheckoutSettings" (
    "id" TEXT NOT NULL DEFAULT 'single',
    "standardCheckInTime" TEXT NOT NULL DEFAULT '14:00',
    "standardCheckOutTime" TEXT NOT NULL DEFAULT '11:00',
    "earlyCheckInEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lateCheckoutEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckInCheckoutSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckInCheckoutOption" (
    "id" TEXT NOT NULL,
    "type" "CheckInCheckoutOptionType" NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckInCheckoutOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckInCheckoutRequest" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "earlyCheckInOptionId" TEXT,
    "earlyCheckInLabel" TEXT,
    "earlyCheckInDurationMinutes" INTEGER,
    "earlyCheckInPricePaise" INTEGER,
    "lateCheckoutOptionId" TEXT,
    "lateCheckoutLabel" TEXT,
    "lateCheckoutDurationMinutes" INTEGER,
    "lateCheckoutPricePaise" INTEGER,
    "totalPricePaise" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckInCheckoutRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckInCheckoutOption_type_sortOrder_idx" ON "CheckInCheckoutOption"("type", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CheckInCheckoutRequest_bookingId_key" ON "CheckInCheckoutRequest"("bookingId");

-- CreateIndex
CREATE INDEX "CheckInCheckoutRequest_createdAt_idx" ON "CheckInCheckoutRequest"("createdAt");

-- AddForeignKey
ALTER TABLE "CheckInCheckoutRequest" ADD CONSTRAINT "CheckInCheckoutRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
