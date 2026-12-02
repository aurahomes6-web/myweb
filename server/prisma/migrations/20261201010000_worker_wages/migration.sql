-- Worker work completion, wage snapshots and payroll settlement.
--
-- Additive only: no existing booking, Airbnb, payment, coupon, checklist
-- completion or property row is altered or dropped. Apply manually with
-- `npx prisma migrate deploy` (this project never auto-applies migrations).
-- Never run `prisma migrate reset`.

-- CreateEnum
CREATE TYPE "WageScopeType" AS ENUM ('INDIVIDUAL', 'ALL_THREE');

-- CreateEnum
CREATE TYPE "WorkStatus" AS ENUM ('INCOMPLETE', 'COMPLETE');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('UNSETTLED', 'SETTLED');

-- CreateTable
CREATE TABLE "Worker" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WageCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WageCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyWageSetting" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "scopeType" "WageScopeType" NOT NULL,
    "propertyId" TEXT,
    "wageCategoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyWageSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkAssignment" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "workDate" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "scopeType" "WageScopeType" NOT NULL,
    "propertyId" TEXT,
    "status" "WorkStatus" NOT NULL DEFAULT 'INCOMPLETE',
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkWageEntry" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "workDate" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "scopeType" "WageScopeType" NOT NULL,
    "propertyId" TEXT,
    "wageCategoryId" TEXT NOT NULL,
    "wageCategoryName" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "checklistRef" TEXT NOT NULL,
    "completedItemIds" TEXT[] NOT NULL,
    "taskCount" INTEGER NOT NULL,
    "completedTaskCount" INTEGER NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "settlementStatus" "SettlementStatus" NOT NULL DEFAULT 'UNSETTLED',
    "settlementId" TEXT,
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkWageEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WageSettlement" (
    "id" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "paymentDate" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "referenceNote" TEXT,
    "entryCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WageSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Worker_isActive_idx" ON "Worker"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "WageCategory_name_key" ON "WageCategory"("name");

-- CreateIndex
CREATE INDEX "WageCategory_isActive_idx" ON "WageCategory"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PropertyWageSetting_scopeKey_key" ON "PropertyWageSetting"("scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "PropertyWageSetting_propertyId_key" ON "PropertyWageSetting"("propertyId");

-- CreateIndex
CREATE INDEX "PropertyWageSetting_scopeType_idx" ON "PropertyWageSetting"("scopeType");

-- CreateIndex
CREATE UNIQUE INDEX "WorkAssignment_workDate_scopeKey_key" ON "WorkAssignment"("workDate", "scopeKey");

-- CreateIndex
CREATE INDEX "WorkAssignment_status_workDate_idx" ON "WorkAssignment"("status", "workDate");

-- CreateIndex
CREATE INDEX "WorkAssignment_workerId_workDate_idx" ON "WorkAssignment"("workerId", "workDate");

-- CreateIndex
CREATE UNIQUE INDEX "WorkWageEntry_workDate_scopeKey_key" ON "WorkWageEntry"("workDate", "scopeKey");

-- CreateIndex
CREATE INDEX "WorkWageEntry_workerId_workDate_idx" ON "WorkWageEntry"("workerId", "workDate");

-- CreateIndex
CREATE INDEX "WorkWageEntry_settlementStatus_workDate_idx" ON "WorkWageEntry"("settlementStatus", "workDate");

-- CreateIndex
CREATE INDEX "WorkWageEntry_propertyId_workDate_idx" ON "WorkWageEntry"("propertyId", "workDate");

-- CreateIndex
CREATE INDEX "WageSettlement_paymentDate_idx" ON "WageSettlement"("paymentDate");

-- AddForeignKey
ALTER TABLE "PropertyWageSetting" ADD CONSTRAINT "PropertyWageSetting_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyWageSetting" ADD CONSTRAINT "PropertyWageSetting_wageCategoryId_fkey" FOREIGN KEY ("wageCategoryId") REFERENCES "WageCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAssignment" ADD CONSTRAINT "WorkAssignment_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "ManagerUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAssignment" ADD CONSTRAINT "WorkAssignment_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkAssignment" ADD CONSTRAINT "WorkAssignment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkWageEntry" ADD CONSTRAINT "WorkWageEntry_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkWageEntry" ADD CONSTRAINT "WorkWageEntry_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkWageEntry" ADD CONSTRAINT "WorkWageEntry_wageCategoryId_fkey" FOREIGN KEY ("wageCategoryId") REFERENCES "WageCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkWageEntry" ADD CONSTRAINT "WorkWageEntry_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "WageSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
