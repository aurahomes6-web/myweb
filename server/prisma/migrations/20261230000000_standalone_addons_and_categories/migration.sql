-- Additive migration: dynamic Add-on categories + standalone Add-on orders.
-- Preserves all existing add-ons, orders, order items and booking records.
-- No existing table or column is dropped or truncated.

CREATE TABLE "AddOnCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AddOnCategory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AddOnCategory_name_key" ON "AddOnCategory"("name");
CREATE INDEX "AddOnCategory_sortOrder_idx" ON "AddOnCategory"("sortOrder");

ALTER TABLE "AddOn" ADD COLUMN "categoryId" TEXT;
CREATE INDEX "AddOn_categoryId_idx" ON "AddOn"("categoryId");

ALTER TABLE "AddOn"
    ADD CONSTRAINT "AddOn_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "AddOnCategory"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill a mandatory customer name for historical booking-linked orders
-- before enforcing NOT NULL. Guest name snapshots are preferred, with a safe
-- fallback for older rows that had no primary guest record.
ALTER TABLE "AddOnOrder" ADD COLUMN "customerName" TEXT;
UPDATE "AddOnOrder"
    SET "customerName" = COALESCE(NULLIF(BTRIM("guestName"), ''), 'Guest')
    WHERE "customerName" IS NULL;
ALTER TABLE "AddOnOrder" ALTER COLUMN "customerName" SET NOT NULL;

-- Standalone orders have no associated website booking. The unique index on
-- "bookingId" is kept: PostgreSQL permits multiple NULLs, so unlimited
-- standalone orders remain possible while existing bookings stay one-order.
ALTER TABLE "AddOnOrder" ALTER COLUMN "bookingId" DROP NOT NULL;
ALTER TABLE "AddOnOrder" ALTER COLUMN "bookingCode" DROP NOT NULL;
ALTER TABLE "AddOnOrder" ALTER COLUMN "propertyName" DROP NOT NULL;
ALTER TABLE "AddOnOrder" ALTER COLUMN "checkIn" DROP NOT NULL;
ALTER TABLE "AddOnOrder" ALTER COLUMN "checkOut" DROP NOT NULL;

-- Deleting a booking must not delete a historical add-on order.
ALTER TABLE "AddOnOrder" DROP CONSTRAINT "AddOnOrder_bookingId_fkey";
ALTER TABLE "AddOnOrder"
    ADD CONSTRAINT "AddOnOrder_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
