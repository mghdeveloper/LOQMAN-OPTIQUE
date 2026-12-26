-- CreateTable
CREATE TABLE "OpticalTaskWorkSession" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "orderId" UUID,
    "taskId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "startedById" UUID NOT NULL,
    "endedById" UUID,
    "sessionType" TEXT NOT NULL DEFAULT 'ACTIVE_WORK',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "note" TEXT,

    CONSTRAINT "OpticalTaskWorkSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrderCostRecord" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "orderId" UUID,
    "taskId" UUID,
    "supplierId" UUID,
    "createdById" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'COST',
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "originalAmount" DECIMAL(14,2) NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "exchangeRate" DECIMAL(14,6) NOT NULL DEFAULT 1,
    "baseAmount" DECIMAL(14,2) NOT NULL,
    "baseCurrencyCode" VARCHAR(3) NOT NULL,
    "isEstimate" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpticalOrderCostRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpticalTaskWorkSession_organizationId_branchId_taskId_start_idx" ON "OpticalTaskWorkSession"("organizationId", "branchId", "taskId", "startedAt");

-- CreateIndex
CREATE INDEX "OpticalTaskWorkSession_employeeId_endedAt_startedAt_idx" ON "OpticalTaskWorkSession"("employeeId", "endedAt", "startedAt");

-- CreateIndex
CREATE INDEX "OpticalTaskWorkSession_orderId_sessionType_startedAt_idx" ON "OpticalTaskWorkSession"("orderId", "sessionType", "startedAt");

-- CreateIndex
CREATE INDEX "OpticalOrderCostRecord_organizationId_branchId_occurredAt_idx" ON "OpticalOrderCostRecord"("organizationId", "branchId", "occurredAt");

-- CreateIndex
CREATE INDEX "OpticalOrderCostRecord_orderId_isEstimate_category_idx" ON "OpticalOrderCostRecord"("orderId", "isEstimate", "category");

-- CreateIndex
CREATE INDEX "OpticalOrderCostRecord_taskId_category_idx" ON "OpticalOrderCostRecord"("taskId", "category");

-- CreateIndex
CREATE INDEX "OpticalOrderCostRecord_supplierId_occurredAt_idx" ON "OpticalOrderCostRecord"("supplierId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "OpticalOrderCostRecord_organizationId_sourceType_sourceId_c_key" ON "OpticalOrderCostRecord"("organizationId", "sourceType", "sourceId", "category");

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OpticalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalTaskWorkSession" ADD CONSTRAINT "OpticalTaskWorkSession_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OpticalTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderCostRecord" ADD CONSTRAINT "OpticalOrderCostRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

