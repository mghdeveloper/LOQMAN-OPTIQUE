-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "salesEmployeeId" UUID;

-- CreateTable
CREATE TABLE "Budget" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "plannedAmount" DECIMAL(14,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    "createdById" UUID NOT NULL,
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesTarget" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "employeeId" UUID,
    "title" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "revenueTarget" DECIMAL(14,2) NOT NULL,
    "salesCountTarget" INTEGER NOT NULL DEFAULT 0,
    "commissionRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesTarget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingCampaign" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'IN_STORE',
    "budgetAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingCoupon" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "campaignId" UUID,
    "code" TEXT NOT NULL,
    "discountType" TEXT NOT NULL,
    "discountValue" DECIMAL(14,2) NOT NULL,
    "usageLimit" INTEGER,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingCoupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyLedgerEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "points" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "saleId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "carrier" TEXT NOT NULL,
    "trackingNumber" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "recipientName" TEXT NOT NULL,
    "recipientPhone" TEXT,
    "destination" TEXT NOT NULL,
    "transportCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PREPARING',
    "expectedAt" TIMESTAMP(3),
    "shippedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowRule" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "thresholdAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "approverPermission" TEXT NOT NULL,
    "branchId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowRequest" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID,
    "ruleId" UUID,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "title" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "approverPermission" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedById" UUID NOT NULL,
    "decidedById" UUID,
    "decisionNote" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "WorkflowRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "customerId" UUID,
    "ticketNumber" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToId" UUID,
    "satisfaction" INTEGER,
    "resolution" TEXT,
    "createdById" UUID NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicketMessage" (
    "id" UUID NOT NULL,
    "ticketId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportTicketMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WarehouseLocation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'BIN',
    "capacityUnits" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WarehouseLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLocationBalance" (
    "id" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "inventoryBalanceId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryLocationBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WarehouseLocationMovement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "warehouseId" UUID NOT NULL,
    "inventoryBalanceId" UUID NOT NULL,
    "fromLocationId" UUID,
    "toLocationId" UUID,
    "quantity" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WarehouseLocationMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Budget_organizationId_branchId_periodStart_periodEnd_idx" ON "Budget"("organizationId", "branchId", "periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "Budget_organizationId_status_createdAt_idx" ON "Budget"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SalesTarget_organizationId_branchId_periodStart_periodEnd_idx" ON "SalesTarget"("organizationId", "branchId", "periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "SalesTarget_employeeId_periodStart_periodEnd_idx" ON "SalesTarget"("employeeId", "periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "MarketingCampaign_organizationId_status_startsAt_endsAt_idx" ON "MarketingCampaign"("organizationId", "status", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "MarketingCoupon_organizationId_status_startsAt_endsAt_idx" ON "MarketingCoupon"("organizationId", "status", "startsAt", "endsAt");

-- CreateIndex
CREATE INDEX "MarketingCoupon_campaignId_idx" ON "MarketingCoupon"("campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCoupon_organizationId_code_key" ON "MarketingCoupon"("organizationId", "code");

-- CreateIndex
CREATE INDEX "LoyaltyLedgerEntry_organizationId_customerId_createdAt_idx" ON "LoyaltyLedgerEntry"("organizationId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyLedgerEntry_branchId_createdAt_idx" ON "LoyaltyLedgerEntry"("branchId", "createdAt");

-- CreateIndex
CREATE INDEX "Shipment_organizationId_status_createdAt_idx" ON "Shipment"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Shipment_branchId_status_createdAt_idx" ON "Shipment"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Shipment_organizationId_trackingNumber_idx" ON "Shipment"("organizationId", "trackingNumber");

-- CreateIndex
CREATE INDEX "Shipment_referenceType_referenceId_idx" ON "Shipment"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "WorkflowRule_organizationId_entityType_isActive_thresholdAm_idx" ON "WorkflowRule"("organizationId", "entityType", "isActive", "thresholdAmount");

-- CreateIndex
CREATE INDEX "WorkflowRule_branchId_isActive_idx" ON "WorkflowRule"("branchId", "isActive");

-- CreateIndex
CREATE INDEX "WorkflowRequest_organizationId_status_requestedAt_idx" ON "WorkflowRequest"("organizationId", "status", "requestedAt");

-- CreateIndex
CREATE INDEX "WorkflowRequest_branchId_status_requestedAt_idx" ON "WorkflowRequest"("branchId", "status", "requestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupportTicket_ticketNumber_key" ON "SupportTicket"("ticketNumber");

-- CreateIndex
CREATE INDEX "SupportTicket_organizationId_status_priority_createdAt_idx" ON "SupportTicket"("organizationId", "status", "priority", "createdAt");

-- CreateIndex
CREATE INDEX "SupportTicket_branchId_status_createdAt_idx" ON "SupportTicket"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "SupportTicket_customerId_createdAt_idx" ON "SupportTicket"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "SupportTicket_assignedToId_status_idx" ON "SupportTicket"("assignedToId", "status");

-- CreateIndex
CREATE INDEX "SupportTicketMessage_ticketId_createdAt_idx" ON "SupportTicketMessage"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "WarehouseLocation_organizationId_warehouseId_isActive_idx" ON "WarehouseLocation"("organizationId", "warehouseId", "isActive");

-- CreateIndex
CREATE INDEX "WarehouseLocation_branchId_isActive_idx" ON "WarehouseLocation"("branchId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "WarehouseLocation_warehouseId_code_key" ON "WarehouseLocation"("warehouseId", "code");

-- CreateIndex
CREATE INDEX "InventoryLocationBalance_inventoryBalanceId_idx" ON "InventoryLocationBalance"("inventoryBalanceId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryLocationBalance_locationId_inventoryBalanceId_key" ON "InventoryLocationBalance"("locationId", "inventoryBalanceId");

-- CreateIndex
CREATE INDEX "WarehouseLocationMovement_organizationId_warehouseId_create_idx" ON "WarehouseLocationMovement"("organizationId", "warehouseId", "createdAt");

-- CreateIndex
CREATE INDEX "WarehouseLocationMovement_inventoryBalanceId_createdAt_idx" ON "WarehouseLocationMovement"("inventoryBalanceId", "createdAt");
