-- Additive Add-ons system. Creates new enums/tables only; no existing table,
-- column, index or row is dropped, truncated or rewritten.

CREATE TYPE "AddOnPaymentStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');
CREATE TYPE "AddOnServiceStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'COMPLETED');
CREATE TYPE "AddOnQuoteStatus" AS ENUM ('NOT_REQUESTED', 'REQUESTED', 'QUOTED', 'ACCEPTED', 'REJECTED');
CREATE TYPE "AddOnItemKind" AS ENUM ('CATALOGUE', 'EARLY_CHECK_IN', 'LATE_CHECKOUT');

CREATE TABLE "AddOn" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT,
    "pricePaise" INTEGER NOT NULL,
    "imageUrl" TEXT NOT NULL DEFAULT '',
    "imageStorageKey" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "maxQuantity" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AddOn_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AddOnOrder" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "bookingCode" TEXT NOT NULL,
    "primaryPhone" TEXT NOT NULL,
    "propertyName" TEXT NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "guestName" TEXT,
    "itemsTotalPaise" INTEGER NOT NULL DEFAULT 0,
    "quoteAmountPaise" INTEGER NOT NULL DEFAULT 0,
    "totalPaise" INTEGER NOT NULL DEFAULT 0,
    "paymentStatus" "AddOnPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "utr" TEXT,
    "paymentSubmittedAt" TIMESTAMP(3),
    "paymentAcceptedAt" TIMESTAMP(3),
    "paymentRejectedAt" TIMESTAMP(3),
    "paymentRejectionMessage" TEXT,
    "serviceStatus" "AddOnServiceStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "serviceNote" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "customRequirements" TEXT,
    "requiresQuotation" BOOLEAN NOT NULL DEFAULT false,
    "quoteStatus" "AddOnQuoteStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "quoteMessage" TEXT,
    "quotedAt" TIMESTAMP(3),
    "quoteAcceptedAt" TIMESTAMP(3),
    "quoteRejectedAt" TIMESTAMP(3),
    "quoteUtr" TEXT,
    "quotePaymentStatus" "AddOnPaymentStatus",
    "quotePaymentSubmittedAt" TIMESTAMP(3),
    "quotePaymentAcceptedAt" TIMESTAMP(3),
    "quotePaymentRejectedAt" TIMESTAMP(3),
    "quotePaymentRejectionMessage" TEXT,
    "whatsAppMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AddOnOrder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AddOnOrder_amounts_non_negative" CHECK (
        "itemsTotalPaise" >= 0 AND "quoteAmountPaise" >= 0 AND "totalPaise" >= 0
    )
);

CREATE TABLE "AddOnOrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "addOnId" TEXT,
    "kind" "AddOnItemKind" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "unitPricePaise" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "lineTotalPaise" INTEGER NOT NULL,
    "durationMinutes" INTEGER,
    "sourceOptionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AddOnOrderItem_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AddOnOrderItem_amounts_valid" CHECK (
        "unitPricePaise" >= 0 AND "quantity" >= 1 AND "lineTotalPaise" >= 0
    )
);

CREATE UNIQUE INDEX "AddOnOrder_reference_key" ON "AddOnOrder"("reference");
CREATE UNIQUE INDEX "AddOnOrder_bookingId_key" ON "AddOnOrder"("bookingId");
CREATE INDEX "AddOn_isActive_sortOrder_idx" ON "AddOn"("isActive", "sortOrder");
CREATE INDEX "AddOn_deletedAt_idx" ON "AddOn"("deletedAt");
CREATE INDEX "AddOnOrder_paymentStatus_idx" ON "AddOnOrder"("paymentStatus");
CREATE INDEX "AddOnOrder_serviceStatus_idx" ON "AddOnOrder"("serviceStatus");
CREATE INDEX "AddOnOrder_quoteStatus_idx" ON "AddOnOrder"("quoteStatus");
CREATE INDEX "AddOnOrder_createdAt_idx" ON "AddOnOrder"("createdAt");
CREATE INDEX "AddOnOrderItem_orderId_idx" ON "AddOnOrderItem"("orderId");
CREATE INDEX "AddOnOrderItem_addOnId_idx" ON "AddOnOrderItem"("addOnId");

ALTER TABLE "AddOnOrder"
    ADD CONSTRAINT "AddOnOrder_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AddOnOrderItem"
    ADD CONSTRAINT "AddOnOrderItem_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "AddOnOrder"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AddOnOrderItem"
    ADD CONSTRAINT "AddOnOrderItem_addOnId_fkey"
    FOREIGN KEY ("addOnId") REFERENCES "AddOn"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
