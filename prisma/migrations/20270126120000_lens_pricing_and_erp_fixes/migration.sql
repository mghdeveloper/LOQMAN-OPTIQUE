-- Create enums for lens pricing, structured stock adjustments, and payroll runs
CREATE TYPE "LensPricingCategory" AS ENUM (
  'BASE_TYPE',
  'MATERIAL',
  'INDEX',
  'COATING',
  'TINT',
  'SPH_RANGE',
  'CYL_RANGE',
  'ADD_RANGE',
  'CUSTOM_OPTION',
  'FITTING_FEE'
);

CREATE TYPE "InventoryAdjustmentReason" AS ENUM (
  'OPENING_STOCK',
  'FROM_SUPPLIER',
  'LINKED_PURCHASE_ORDER',
  'COUNT_CORRECTION',
  'DAMAGE',
  'LOSS',
  'RETURN_TO_STOCK',
  'OTHER'
);

CREATE TYPE "PayrollRunStatus" AS ENUM (
  'DRAFT',
  'APPROVED',
  'PAID',
  'CANCELLED'
);

-- Make product category optional
ALTER TABLE "Product"
  ALTER COLUMN "categoryId" DROP NOT NULL;

ALTER TABLE "Product"
  DROP CONSTRAINT IF EXISTS "Product_categoryId_fkey";

ALTER TABLE "Product"
  ADD CONSTRAINT "Product_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "ProductCategory"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Supplier defaults & optional payment terms
ALTER TABLE "Supplier"
  ADD COLUMN "phoneDialCode" TEXT NOT NULL DEFAULT '+212',
  ALTER COLUMN "paymentTermsDays" DROP NOT NULL,
  ALTER COLUMN "paymentTermsDays" DROP DEFAULT;

-- Structured stock-in reasons & duplicate PO receipt guard
ALTER TABLE "InventoryMovement"
  ADD COLUMN "reasonCode" "InventoryAdjustmentReason",
  ADD COLUMN "sourceSupplierId" UUID,
  ADD COLUMN "sourcePurchaseOrderId" UUID,
  ADD COLUMN "sourcePurchaseOrderItemId" UUID;

CREATE INDEX "InventoryMovement_sourcePurchaseOrderId_idx"
  ON "InventoryMovement"("sourcePurchaseOrderId");
CREATE INDEX "InventoryMovement_sourcePurchaseOrderItemId_idx"
  ON "InventoryMovement"("sourcePurchaseOrderItemId");

-- Prevent adding the exact same purchase order line to stock twice via manual stock-in
CREATE UNIQUE INDEX "InventoryMovement_sourcePurchaseOrderItemId_unique_po_receipt"
  ON "InventoryMovement"("sourcePurchaseOrderItemId")
  WHERE "sourcePurchaseOrderItemId" IS NOT NULL AND "reasonCode" = 'LINKED_PURCHASE_ORDER';

-- Pricing snapshots and custom pending details queue on SaleItem & OpticalOrderItem
ALTER TABLE "SaleItem"
  ADD COLUMN "pricingSnapshot" JSONB,
  ADD COLUMN "isCustomPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingSupplierId" UUID,
  ADD COLUMN "pendingCategory" TEXT,
  ADD COLUMN "pendingResolvedAt" TIMESTAMP(3),
  ADD COLUMN "pendingResolvedById" UUID;

ALTER TABLE "SaleItem"
  ADD CONSTRAINT "SaleItem_pendingSupplierId_fkey"
  FOREIGN KEY ("pendingSupplierId") REFERENCES "Supplier"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "SaleItem_isCustomPending_idx" ON "SaleItem"("isCustomPending");

ALTER TABLE "OpticalOrderItem"
  ADD COLUMN "pricingSnapshot" JSONB,
  ADD COLUMN "isCustomPending" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pendingSupplierId" UUID,
  ADD COLUMN "pendingCategory" TEXT,
  ADD COLUMN "pendingResolvedAt" TIMESTAMP(3),
  ADD COLUMN "pendingResolvedById" UUID;

ALTER TABLE "OpticalOrderItem"
  ADD CONSTRAINT "OpticalOrderItem_pendingSupplierId_fkey"
  FOREIGN KEY ("pendingSupplierId") REFERENCES "Supplier"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "OpticalOrderItem_isCustomPending_idx" ON "OpticalOrderItem"("isCustomPending");

-- Lens pricing matrix rules per supplier/product
CREATE TABLE "LensPricingRule" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "supplierId" UUID,
  "productId" UUID,
  "category" "LensPricingCategory" NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "minValue" DECIMAL(8, 2),
  "maxValue" DECIMAL(8, 2),
  "costAmount" DECIMAL(14, 2) NOT NULL,
  "sellingAmount" DECIMAL(14, 2) NOT NULL,
  "perEye" BOOLEAN NOT NULL DEFAULT true,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LensPricingRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LensPricingRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LensPricingRule_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "LensPricingRule_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LensPricingRule_organizationId_category_isActive_idx"
  ON "LensPricingRule"("organizationId", "category", "isActive");
CREATE INDEX "LensPricingRule_organizationId_supplierId_category_isActive_idx"
  ON "LensPricingRule"("organizationId", "supplierId", "category", "isActive");
CREATE INDEX "LensPricingRule_productId_category_isActive_idx"
  ON "LensPricingRule"("productId", "category", "isActive");

-- Audited payroll runs & entries (salaries, bonuses, commissions, deductions)
CREATE TABLE "PayrollRun" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "branchId" UUID,
  "label" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
  "totalGross" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "totalNet" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "status" "PayrollRunStatus" NOT NULL DEFAULT 'DRAFT',
  "notes" TEXT,
  "createdById" UUID NOT NULL,
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "paidById" UUID,
  "paidAt" TIMESTAMP(3),
  "financeEntryId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PayrollRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "PayrollRun_organizationId_status_periodStart_idx"
  ON "PayrollRun"("organizationId", "status", "periodStart");

CREATE TABLE "PayrollEntry" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "payrollRunId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "employeeNameSnapshot" TEXT NOT NULL,
  "baseSalary" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "bonusAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "commissionAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "deductionAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "netPay" DECIMAL(14, 2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  CONSTRAINT "PayrollEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PayrollEntry_payrollRunId_fkey" FOREIGN KEY ("payrollRunId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PayrollEntry_payrollRunId_employeeId_key"
  ON "PayrollEntry"("payrollRunId", "employeeId");
CREATE INDEX "PayrollEntry_employeeId_idx" ON "PayrollEntry"("employeeId");

-- Commission reversal / adjustment ledger (idempotent per return + employee)
CREATE TABLE "CommissionAdjustment" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "employeeId" UUID NOT NULL,
  "saleId" UUID,
  "returnId" UUID,
  "amount" DECIMAL(14, 2) NOT NULL,
  "reason" TEXT NOT NULL,
  "createdById" UUID NOT NULL,
  "settledRunId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CommissionAdjustment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CommissionAdjustment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CommissionAdjustment_returnId_employeeId_key"
  ON "CommissionAdjustment"("returnId", "employeeId")
  WHERE "returnId" IS NOT NULL;
CREATE INDEX "CommissionAdjustment_organizationId_employeeId_createdAt_idx"
  ON "CommissionAdjustment"("organizationId", "employeeId", "createdAt");
CREATE INDEX "CommissionAdjustment_settledRunId_idx"
  ON "CommissionAdjustment"("settledRunId");

-- Permission for reassigning employee attribution on sales & orders
INSERT INTO "Permission" ("id", "code", "description")
VALUES (gen_random_uuid(), 'reassign_attribution', 'Change the attributed employee on sales and optical orders with audit logging')
ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description";

WITH role_permissions("roleName", "permissionCode") AS (
  VALUES
    ('Super Administrator', 'reassign_attribution'),
    ('Company Administrator', 'reassign_attribution'),
    ('Branch Manager', 'reassign_attribution'),
    ('Sales Manager', 'reassign_attribution')
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM role_permissions rp
JOIN "Role" r ON r."name" = rp."roleName"
JOIN "Permission" p ON p."code" = rp."permissionCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
