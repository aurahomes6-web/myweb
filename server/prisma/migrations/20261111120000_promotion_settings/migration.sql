-- Admin-managed promotional banner (payment, confirmation, booking-tracking
-- pages). Single singleton row (`id` = 'single'); defaults are general-purpose
-- and the banner is enabled on first migration. Apply with `prisma migrate
-- deploy` (this project never auto-applies migrations).
CREATE TABLE "PromotionSettings" (
    "id" TEXT NOT NULL DEFAULT 'single',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "heading" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT NOT NULL DEFAULT '',
    "imageAlt" TEXT NOT NULL DEFAULT '',
    "websiteUrl" TEXT NOT NULL DEFAULT 'https://aura-homes-bay.vercel.app/',
    "showVisit" BOOLEAN NOT NULL DEFAULT true,
    "showCopy" BOOLEAN NOT NULL DEFAULT true,
    "showBookmark" BOOLEAN NOT NULL DEFAULT true,
    "showOnPayment" BOOLEAN NOT NULL DEFAULT true,
    "showOnConfirmation" BOOLEAN NOT NULL DEFAULT true,
    "showOnTracking" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromotionSettings_pkey" PRIMARY KEY ("id")
);
