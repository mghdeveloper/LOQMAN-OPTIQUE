-- AlterTable
ALTER TABLE "MarketingCampaign" ADD COLUMN     "audienceSegment" TEXT NOT NULL DEFAULT 'ALL_CUSTOMERS';

-- CreateTable
CREATE TABLE "CommissionPayout" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "salesRevenue" DECIMAL(14,2) NOT NULL,
    "salesCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "paidById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentEvent" (
    "id" UUID NOT NULL,
    "shipmentId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "location" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommissionPayout_targetId_key" ON "CommissionPayout"("targetId");

-- CreateIndex
CREATE INDEX "CommissionPayout_organizationId_branchId_status_createdAt_idx" ON "CommissionPayout"("organizationId", "branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CommissionPayout_employeeId_createdAt_idx" ON "CommissionPayout"("employeeId", "createdAt");

-- CreateIndex
CREATE INDEX "ShipmentEvent_shipmentId_createdAt_idx" ON "ShipmentEvent"("shipmentId", "createdAt");
