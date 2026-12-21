-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "balance" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "InventoryBalance" ADD COLUMN     "currentCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "totalValue" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "InventoryMovement" ADD COLUMN     "totalCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "unitCost" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "baseCurrencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "inventoryValuationMethod" TEXT NOT NULL DEFAULT 'MOVING_WEIGHTED_AVERAGE';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "countryOfOrigin" TEXT,
ADD COLUMN     "productKind" TEXT NOT NULL DEFAULT 'PHYSICAL',
ADD COLUMN     "supplierId" UUID,
ADD COLUMN     "warranty" TEXT;

-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN     "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "customsCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "exchangeRate" DECIMAL(18,8) NOT NULL DEFAULT 1,
ADD COLUMN     "freightCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "insuranceCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "otherCost" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PurchaseOrderItem" ADD COLUMN     "landedUnitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "originalCurrencyAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "quantityDamaged" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "quantityRejected" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "supplierUnitCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "variantId" UUID;

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN     "balanceAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "costAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "exchangeRate" DECIMAL(18,8) NOT NULL DEFAULT 1,
ADD COLUMN     "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SaleItem" ADD COLUMN     "costSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "originalUnitPrice" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "unitCostSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SupplierInvoice" ADD COLUMN     "baseCurrencyTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "exchangeRate" DECIMAL(18,8) NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "SupplierPayment" ADD COLUMN     "baseCurrencyAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "exchangeRate" DECIMAL(18,8) NOT NULL DEFAULT 1;

-- Preserve historical transaction values while introducing the new snapshots.
UPDATE "PurchaseOrderItem"
SET "supplierUnitCost" = "unitCost",
    "landedUnitCost" = "unitCost",
    "originalCurrencyAmount" = "unitCost" * "quantityOrdered";

UPDATE "SaleItem"
SET "originalUnitPrice" = "unitPrice";

UPDATE "Sale" s
SET "paidAmount" = COALESCE((SELECT SUM(p."amount") FROM "SalePayment" p WHERE p."saleId" = s."id"), 0),
    "balanceAmount" = GREATEST(s."total" - COALESCE((SELECT SUM(p."amount") FROM "SalePayment" p WHERE p."saleId" = s."id"), 0), 0);

UPDATE "SupplierInvoice" SET "baseCurrencyTotal" = "total";
UPDATE "SupplierPayment" SET "baseCurrencyAmount" = "amount";

UPDATE "InventoryBalance" b
SET "currentCost" = COALESCE(
      (SELECT v."purchaseCost" FROM "ProductVariant" v WHERE v."id" = b."variantId"),
      (SELECT p."purchaseCost" FROM "Product" p WHERE p."id" = b."productId"),
      0
    ),
    "totalValue" = "onHand" * COALESCE(
      (SELECT v."purchaseCost" FROM "ProductVariant" v WHERE v."id" = b."variantId"),
      (SELECT p."purchaseCost" FROM "Product" p WHERE p."id" = b."productId"),
      0
    );

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
