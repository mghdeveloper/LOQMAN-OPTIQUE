CREATE TYPE "LensPricingVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "LensPricingMatrix" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organizationId" UUID NOT NULL,
    "productId" UUID,
    "supplierId" UUID,
    "scopeKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LensPricingMatrix_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LensPricingMatrixVersion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "matrixId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "LensPricingVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "currencyCode" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdById" UUID,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LensPricingMatrixVersion_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "LensPricingRule" ADD COLUMN "versionId" UUID;

WITH scope_groups AS (
    SELECT
        r."organizationId",
        r."productId",
        CASE WHEN r."productId" IS NULL THEN r."supplierId" ELSE NULL END AS "matrixSupplierId",
        p."sku",
        p."name" AS "productName",
        CASE WHEN r."productId" IS NULL THEN s."name" ELSE NULL END AS "supplierName"
    FROM "LensPricingRule" r
    LEFT JOIN "Product" p ON p."id" = r."productId"
    LEFT JOIN "Supplier" s ON s."id" = r."supplierId"
    GROUP BY
        r."organizationId",
        r."productId",
        CASE WHEN r."productId" IS NULL THEN r."supplierId" ELSE NULL END,
        p."sku",
        p."name",
        CASE WHEN r."productId" IS NULL THEN s."name" ELSE NULL END
)
INSERT INTO "LensPricingMatrix" (
    "id", "organizationId", "productId", "supplierId", "scopeKey", "name", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid(),
    g."organizationId",
    g."productId",
    g."matrixSupplierId",
    CASE
      WHEN g."productId" IS NOT NULL THEN 'PRODUCT:' || g."productId"::TEXT
      WHEN g."matrixSupplierId" IS NOT NULL THEN 'SUPPLIER:' || g."matrixSupplierId"::TEXT
      ELSE 'GLOBAL'
    END,
    CASE
      WHEN g."productId" IS NOT NULL THEN g."sku" || ' · ' || g."productName"
      WHEN g."matrixSupplierId" IS NOT NULL THEN g."supplierName" || ' lens pricing'
      ELSE 'Global lens pricing'
    END,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM scope_groups g;

INSERT INTO "LensPricingMatrixVersion" (
    "id", "matrixId", "version", "status", "currencyCode", "effectiveFrom", "publishedAt"
)
SELECT
    gen_random_uuid(),
    m."id",
    1,
    'PUBLISHED',
    o."baseCurrencyCode",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "LensPricingMatrix" m
JOIN "Organization" o ON o."id" = m."organizationId";

UPDATE "LensPricingRule" r
SET "versionId" = v."id"
FROM "LensPricingMatrix" m
JOIN "LensPricingMatrixVersion" v ON v."matrixId" = m."id" AND v."version" = 1
WHERE m."organizationId" = r."organizationId"
  AND m."productId" IS NOT DISTINCT FROM r."productId"
  AND m."supplierId" IS NOT DISTINCT FROM (CASE WHEN r."productId" IS NULL THEN r."supplierId" ELSE NULL END);

ALTER TABLE "LensPricingRule" ALTER COLUMN "versionId" SET NOT NULL;

CREATE UNIQUE INDEX "LensPricingMatrixVersion_matrixId_version_key"
    ON "LensPricingMatrixVersion"("matrixId", "version");
CREATE UNIQUE INDEX "LensPricingMatrix_organizationId_scopeKey_key"
    ON "LensPricingMatrix"("organizationId", "scopeKey");
CREATE INDEX "LensPricingMatrix_organizationId_isActive_idx"
    ON "LensPricingMatrix"("organizationId", "isActive");
CREATE INDEX "LensPricingMatrix_organizationId_productId_isActive_idx"
    ON "LensPricingMatrix"("organizationId", "productId", "isActive");
CREATE INDEX "LensPricingMatrix_organizationId_supplierId_isActive_idx"
    ON "LensPricingMatrix"("organizationId", "supplierId", "isActive");
CREATE INDEX "LensPricingMatrixVersion_matrixId_status_effectiveFrom_effectiveTo_idx"
    ON "LensPricingMatrixVersion"("matrixId", "status", "effectiveFrom", "effectiveTo");
CREATE INDEX "LensPricingRule_versionId_category_isActive_idx"
    ON "LensPricingRule"("versionId", "category", "isActive");

ALTER TABLE "LensPricingMatrix"
    ADD CONSTRAINT "LensPricingMatrix_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "LensPricingMatrix_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT "LensPricingMatrix_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LensPricingMatrixVersion"
    ADD CONSTRAINT "LensPricingMatrixVersion_matrixId_fkey"
    FOREIGN KEY ("matrixId") REFERENCES "LensPricingMatrix"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LensPricingRule"
    ADD CONSTRAINT "LensPricingRule_versionId_fkey"
    FOREIGN KEY ("versionId") REFERENCES "LensPricingMatrixVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "LensOrderPricingSnapshot" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organizationId" UUID NOT NULL,
    "opticalOrderId" UUID NOT NULL,
    "currencyCode" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LensOrderPricingSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LensOrderPricingSnapshot_opticalOrderId_key"
    ON "LensOrderPricingSnapshot"("opticalOrderId");
CREATE INDEX "LensOrderPricingSnapshot_organizationId_createdAt_idx"
    ON "LensOrderPricingSnapshot"("organizationId", "createdAt");

ALTER TABLE "LensOrderPricingSnapshot"
    ADD CONSTRAINT "LensOrderPricingSnapshot_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT "LensOrderPricingSnapshot_opticalOrderId_fkey"
    FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
