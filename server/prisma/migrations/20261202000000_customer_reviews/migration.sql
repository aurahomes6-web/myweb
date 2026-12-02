-- Customer-submitted reviews shown on the public homepage.
--
-- Additive only: no existing table, row, booking, payment, coupon or
-- notification is altered or dropped. Apply manually with
-- `npx prisma migrate deploy`; this project never auto-applies migrations.
-- Never run `prisma migrate reset`.

CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "reviewText" TEXT NOT NULL,
    "adminReply" TEXT,
    "adminReplyUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Review_createdAt_idx" ON "Review"("createdAt");

-- Keep the same limits enforced by server/src/lib/reviewValidation.ts.
ALTER TABLE "Review"
ADD CONSTRAINT "Review_customerName_length_check"
CHECK (char_length(btrim("customerName")) BETWEEN 1 AND 80);

ALTER TABLE "Review"
ADD CONSTRAINT "Review_rating_check"
CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "Review"
ADD CONSTRAINT "Review_reviewText_length_check"
CHECK (char_length(btrim("reviewText")) BETWEEN 1 AND 2000);

ALTER TABLE "Review"
ADD CONSTRAINT "Review_adminReply_length_check"
CHECK ("adminReply" IS NULL OR char_length(btrim("adminReply")) BETWEEN 1 AND 1200);

-- A reply and its timestamp are always written or cleared together.
ALTER TABLE "Review"
ADD CONSTRAINT "Review_adminReply_date_pair_check"
CHECK (
    ("adminReply" IS NULL AND "adminReplyUpdatedAt" IS NULL)
    OR ("adminReply" IS NOT NULL AND "adminReplyUpdatedAt" IS NOT NULL)
);
