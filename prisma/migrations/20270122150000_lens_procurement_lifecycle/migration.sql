ALTER TABLE "LensProcurementRequirement"
ADD COLUMN "purchaseOrderId" UUID,
ADD COLUMN "quotedExchangeRate" DECIMAL(18,8),
ADD COLUMN "quoteSubmittedById" UUID,
ADD COLUMN "quotedAt" TIMESTAMP(3);

CREATE INDEX "LensProcurementRequirement_purchaseOrderId_status_idx"
ON "LensProcurementRequirement"("purchaseOrderId", "status");

CREATE INDEX "LensProcurementRequirement_quoteSubmittedById_status_idx"
ON "LensProcurementRequirement"("quoteSubmittedById", "status");

ALTER TABLE "LensProcurementRequirement"
ADD CONSTRAINT "LensProcurementRequirement_purchaseOrderId_fkey"
FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LensProcurementRequirement"
ADD CONSTRAINT "LensProcurementRequirement_quoteSubmittedById_fkey"
FOREIGN KEY ("quoteSubmittedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
