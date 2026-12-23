CREATE TYPE "OpticalFrameProcurementStatus" AS ENUM (
  'PENDING_APPROVAL',
  'ORDERED',
  'RECEIVED',
  'REJECTED',
  'CANCELLED'
);

CREATE TABLE "OpticalFrameProcurementRequest" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "opticalOrderId" UUID NOT NULL,
  "productId" UUID NOT NULL,
  "variantId" UUID,
  "supplierId" UUID NOT NULL,
  "purchaseOrderId" UUID,
  "purchaseOrderItemId" UUID,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "supplierUnitCost" DECIMAL(14,2) NOT NULL,
  "exchangeRate" DECIMAL(18,8) NOT NULL DEFAULT 1,
  "status" "OpticalFrameProcurementStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "createdById" UUID NOT NULL,
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalFrameProcurementRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OpticalFrameProcurementRequest_quantity_check" CHECK ("quantity" BETWEEN 1 AND 100),
  CONSTRAINT "OpticalFrameProcurementRequest_supplierUnitCost_check" CHECK ("supplierUnitCost" > 0),
  CONSTRAINT "OpticalFrameProcurementRequest_exchangeRate_check" CHECK ("exchangeRate" > 0)
);

CREATE UNIQUE INDEX "OpticalFrameProcurementRequest_purchaseOrderItemId_key"
  ON "OpticalFrameProcurementRequest"("purchaseOrderItemId");
CREATE INDEX "OpticalFrameProcurementRequest_organizationId_branchId_status_createdAt_idx"
  ON "OpticalFrameProcurementRequest"("organizationId", "branchId", "status", "createdAt");
CREATE INDEX "OpticalFrameProcurementRequest_opticalOrderId_status_idx"
  ON "OpticalFrameProcurementRequest"("opticalOrderId", "status");
CREATE INDEX "OpticalFrameProcurementRequest_purchaseOrderId_idx"
  ON "OpticalFrameProcurementRequest"("purchaseOrderId");
CREATE UNIQUE INDEX "OpticalFrameProcurementRequest_one_open_per_order_key"
  ON "OpticalFrameProcurementRequest"("opticalOrderId")
  WHERE "status" IN ('PENDING_APPROVAL', 'ORDERED');

ALTER TABLE "OpticalFrameProcurementRequest"
  ADD CONSTRAINT "OpticalFrameProcurementRequest_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_opticalOrderId_fkey"
    FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_variantId_fkey"
    FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_purchaseOrderId_fkey"
    FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_purchaseOrderItemId_fkey"
    FOREIGN KEY ("purchaseOrderItemId") REFERENCES "PurchaseOrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalFrameProcurementRequest_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
