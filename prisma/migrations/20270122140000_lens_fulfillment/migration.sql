-- CreateEnum
CREATE TYPE "LensSourcingType" AS ENUM ('FINISHED_STOCK', 'SEMI_FINISHED', 'CUSTOM_MADE');

-- CreateEnum
CREATE TYPE "LensEyeSide" AS ENUM ('RIGHT', 'LEFT', 'PAIR');

-- CreateEnum
CREATE TYPE "LensStockUnit" AS ENUM ('LENS', 'PAIR', 'PACK');

-- CreateEnum
CREATE TYPE "LensReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

-- CreateEnum
CREATE TYPE "LensProcurementStatus" AS ENUM ('OPEN', 'APPROVED', 'ORDERED', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OpticalOrderReservationStatus" AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

-- AlterTable
ALTER TABLE "LabJob" ADD COLUMN     "fittingMeasurements" JSONB,
ADD COLUMN     "frameMeasurements" JSONB,
ADD COLUMN     "leftLensSpecifications" JSONB,
ADD COLUMN     "lensSourcingType" "LensSourcingType",
ADD COLUMN     "qualityCheck" JSONB,
ADD COLUMN     "qualityCheckedAt" TIMESTAMP(3),
ADD COLUMN     "qualityCheckedById" UUID,
ADD COLUMN     "rightLensSpecifications" JSONB;

-- AlterTable
ALTER TABLE "OpticalOrder" ADD COLUMN     "lensOrderDetails" JSONB,
ADD COLUMN     "lensOrderRequestKey" TEXT;

-- AlterTable
ALTER TABLE "OpticalOrderItem" ADD COLUMN     "costSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "unitCostSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "lensProcessingCost" DECIMAL(14,2),
ADD COLUMN     "lensProcessingFee" DECIMAL(14,2),
ADD COLUMN     "lensSourcingType" "LensSourcingType";

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "leftAddPower" DECIMAL(8,2),
ADD COLUMN     "leftAxis" INTEGER,
ADD COLUMN     "leftCyl" DECIMAL(8,2),
ADD COLUMN     "leftSph" DECIMAL(8,2),
ADD COLUMN     "lensEyeSide" "LensEyeSide",
ADD COLUMN     "manufacturerParameters" JSONB,
ADD COLUMN     "rightAddPower" DECIMAL(8,2),
ADD COLUMN     "rightAxis" INTEGER,
ADD COLUMN     "rightCyl" DECIMAL(8,2),
ADD COLUMN     "rightSph" DECIMAL(8,2),
ADD COLUMN     "stockUnit" "LensStockUnit" NOT NULL DEFAULT 'LENS',
ADD COLUMN     "unitsPerStockUnit" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "LensReservation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "opticalOrderId" UUID NOT NULL,
    "inventoryBalanceId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "eye" "LensEyeSide" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCostSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "consumedCost" DECIMAL(14,2),
    "status" "LensReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "LensReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalOrderStockReservation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "opticalOrderId" UUID NOT NULL,
    "inventoryBalanceId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "variantId" UUID,
    "quantity" INTEGER NOT NULL,
    "unitCostSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "consumedCost" DECIMAL(14,2),
    "status" "OpticalOrderReservationStatus" NOT NULL DEFAULT 'RESERVED',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "OpticalOrderStockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LensProcurementRequirement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "opticalOrderId" UUID NOT NULL,
    "labJobId" UUID,
    "productId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "eye" "LensEyeSide" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "expectedCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "quotedCost" DECIMAL(14,2),
    "expectedLeadTimeDays" INTEGER,
    "supplierReference" TEXT,
    "status" "LensProcurementStatus" NOT NULL DEFAULT 'OPEN',
    "expectedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "verifiedSpecifications" JSONB,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LensProcurementRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LensReservation_organizationId_status_createdAt_idx" ON "LensReservation"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "LensReservation_opticalOrderId_status_idx" ON "LensReservation"("opticalOrderId", "status");

-- CreateIndex
CREATE INDEX "LensReservation_inventoryBalanceId_status_idx" ON "LensReservation"("inventoryBalanceId", "status");

-- CreateIndex
CREATE INDEX "OpticalOrderStockReservation_organizationId_status_createdA_idx" ON "OpticalOrderStockReservation"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OpticalOrderStockReservation_opticalOrderId_status_idx" ON "OpticalOrderStockReservation"("opticalOrderId", "status");

-- CreateIndex
CREATE INDEX "OpticalOrderStockReservation_inventoryBalanceId_status_idx" ON "OpticalOrderStockReservation"("inventoryBalanceId", "status");

-- CreateIndex
CREATE INDEX "LensProcurementRequirement_organizationId_status_createdAt_idx" ON "LensProcurementRequirement"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "LensProcurementRequirement_opticalOrderId_status_idx" ON "LensProcurementRequirement"("opticalOrderId", "status");

-- CreateIndex
CREATE INDEX "LensProcurementRequirement_supplierId_status_idx" ON "LensProcurementRequirement"("supplierId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OpticalOrder_lensOrderRequestKey_key" ON "OpticalOrder"("lensOrderRequestKey");

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_opticalOrderId_fkey" FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_inventoryBalanceId_fkey" FOREIGN KEY ("inventoryBalanceId") REFERENCES "InventoryBalance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensReservation" ADD CONSTRAINT "LensReservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_opticalOrderId_fkey" FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_inventoryBalanceId_fkey" FOREIGN KEY ("inventoryBalanceId") REFERENCES "InventoryBalance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalOrderStockReservation" ADD CONSTRAINT "OpticalOrderStockReservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_opticalOrderId_fkey" FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_labJobId_fkey" FOREIGN KEY ("labJobId") REFERENCES "LabJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LensProcurementRequirement" ADD CONSTRAINT "LensProcurementRequirement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
