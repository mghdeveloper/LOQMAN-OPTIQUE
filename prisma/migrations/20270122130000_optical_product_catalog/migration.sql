/*
  Warnings:

  - Added the required column `updatedAt` to the `Brand` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `ProductCategory` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('UNCLASSIFIED', 'OPTICAL_FRAME', 'OPHTHALMIC_LENS', 'SUNGLASSES', 'COMPLETE_PRESCRIPTION_GLASSES', 'CONTACT_LENSES', 'OPTICAL_ACCESSORY', 'OPTICAL_SERVICE');

-- CreateEnum
CREATE TYPE "ProductMasterDataKind" AS ENUM ('MANUFACTURER', 'FRAME_SHAPE', 'FRAME_MATERIAL', 'FRAME_COLOR', 'FRAME_SIZE', 'RIM_TYPE', 'FRAME_COLLECTION', 'GENDER_STYLE', 'LENS_TYPE', 'LENS_MATERIAL', 'LENS_INDEX', 'LENS_DESIGN', 'LENS_COATING', 'LENS_COLOR', 'LENS_DIAMETER', 'UV_CATEGORY', 'LENS_TECHNOLOGY', 'CONTACT_LENS_TYPE', 'REPLACEMENT_SCHEDULE', 'ACCESSORY_TYPE', 'PRODUCT_SIZE', 'COUNTRY', 'WARRANTY', 'SERVICE_CATEGORY', 'CURRENCY', 'TAX_CONFIGURATION', 'PRICING_POLICY');

-- CreateEnum
CREATE TYPE "ProductComponentRole" AS ENUM ('FRAME', 'LENS');

-- AlterTable
ALTER TABLE "Brand" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "nameAr" TEXT,
ADD COLUMN     "nameFr" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Brand" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "inventoryTracked" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
ADD COLUMN     "manufacturerMasterDataId" UUID,
ADD COLUMN     "productType" "ProductType" NOT NULL DEFAULT 'UNCLASSIFIED';

ALTER TABLE "ProductVariant"
ADD COLUMN "sph" DECIMAL(8,2),
ADD COLUMN "cyl" DECIMAL(8,2),
ADD COLUMN "axis" INTEGER,
ADD COLUMN "addPower" DECIMAL(8,2),
ADD COLUMN "baseCurve" DECIMAL(8,2),
ADD COLUMN "diameter" DECIMAL(8,2),
ADD COLUMN "packQuantity" INTEGER;

-- AlterTable
ALTER TABLE "ProductCategory" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdById" UUID,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "nameAr" TEXT,
ADD COLUMN     "nameFr" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ProductCategory" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "ProductMasterData" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "kind" "ProductMasterDataKind" NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "nameAr" TEXT,
    "nameFr" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductMasterData_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAttribute" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "textValue" TEXT,
    "numberValue" DECIMAL(14,4),
    "booleanValue" BOOLEAN,
    "masterDataId" UUID,

    CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductComponent" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "componentProductId" UUID,
    "role" "ProductComponentRole" NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL DEFAULT 1,
    "costOverride" DECIMAL(14,2),

    CONSTRAINT "ProductComponent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductMasterData_organizationId_kind_isActive_name_idx" ON "ProductMasterData"("organizationId", "kind", "isActive", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ProductMasterData_organizationId_kind_normalizedName_key" ON "ProductMasterData"("organizationId", "kind", "normalizedName");

-- CreateIndex
CREATE INDEX "ProductAttribute_key_textValue_idx" ON "ProductAttribute"("key", "textValue");

-- CreateIndex
CREATE INDEX "ProductAttribute_key_numberValue_idx" ON "ProductAttribute"("key", "numberValue");

-- CreateIndex
CREATE INDEX "ProductAttribute_masterDataId_idx" ON "ProductAttribute"("masterDataId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAttribute_productId_key_key" ON "ProductAttribute"("productId", "key");

-- CreateIndex
CREATE INDEX "ProductComponent_componentProductId_idx" ON "ProductComponent"("componentProductId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductComponent_productId_role_key" ON "ProductComponent"("productId", "role");

-- CreateIndex
CREATE INDEX "Brand_organizationId_isActive_name_idx" ON "Brand"("organizationId", "isActive", "name");

-- CreateIndex
CREATE INDEX "Product_organizationId_productType_status_idx" ON "Product"("organizationId", "productType", "status");

-- CreateIndex
CREATE INDEX "ProductCategory_organizationId_isActive_name_idx" ON "ProductCategory"("organizationId", "isActive", "name");

-- AddForeignKey
ALTER TABLE "ProductCategory" ADD CONSTRAINT "ProductCategory_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Brand" ADD CONSTRAINT "Brand_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMasterData" ADD CONSTRAINT "ProductMasterData_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductMasterData" ADD CONSTRAINT "ProductMasterData_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_manufacturerMasterDataId_fkey" FOREIGN KEY ("manufacturerMasterDataId") REFERENCES "ProductMasterData"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_masterDataId_fkey" FOREIGN KEY ("masterDataId") REFERENCES "ProductMasterData"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductComponent" ADD CONSTRAINT "ProductComponent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductComponent" ADD CONSTRAINT "ProductComponent_componentProductId_fkey" FOREIGN KEY ("componentProductId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Preserve legacy product classifications and optical data in queryable attributes.
UPDATE "Product"
SET "productType" = CASE
    WHEN nullif(btrim("opticalSpecs" ->> 'lensType'), '') IS NOT NULL
      OR nullif(btrim("opticalSpecs" ->> 'lensMaterial'), '') IS NOT NULL
      OR nullif(btrim("opticalSpecs" ->> 'lensIndex'), '') IS NOT NULL THEN 'OPHTHALMIC_LENS'::"ProductType"
    WHEN nullif(btrim("opticalSpecs" ->> 'shape'), '') IS NOT NULL
      OR nullif(btrim("opticalSpecs" ->> 'frameMaterial'), '') IS NOT NULL
      OR nullif(btrim("opticalSpecs" ->> 'size'), '') IS NOT NULL THEN 'OPTICAL_FRAME'::"ProductType"
    ELSE 'UNCLASSIFIED'::"ProductType"
END
WHERE "opticalSpecs" IS NOT NULL;

UPDATE "Product"
SET "productType" = 'OPTICAL_SERVICE'::"ProductType", "inventoryTracked" = false
WHERE "productKind" = 'SERVICE';

UPDATE "Product" product
SET "currencyCode" = organization."baseCurrencyCode"
FROM "Organization" organization
WHERE organization."id" = product."organizationId";

INSERT INTO "ProductCategory" ("id", "organizationId", "name", "nameAr", "nameFr", "updatedAt")
SELECT gen_random_uuid(), organization."id", defaults."name", defaults."nameAr", defaults."nameFr", CURRENT_TIMESTAMP
FROM "Organization" organization
CROSS JOIN (VALUES
    ('Optical Frames', 'إطارات بصرية', 'Montures optiques'),
    ('Ophthalmic Lenses', 'عدسات طبية', 'Verres ophtalmiques'),
    ('Sunglasses', 'نظارات شمسية', 'Lunettes de soleil'),
    ('Contact Lenses', 'عدسات لاصقة', 'Lentilles de contact'),
    ('Accessories', 'إكسسوارات', 'Accessoires'),
    ('Complete Eyewear', 'نظارات كاملة', 'Lunettes complètes'),
    ('Optical Services', 'خدمات بصرية', 'Services optiques')
) AS defaults("name", "nameAr", "nameFr")
ON CONFLICT ("organizationId", "name") DO NOTHING;

INSERT INTO "ProductMasterData" ("id", "organizationId", "kind", "name", "normalizedName", "createdAt", "updatedAt")
SELECT gen_random_uuid(), product."organizationId", 'MANUFACTURER'::"ProductMasterDataKind",
       btrim(product."manufacturer"), lower(btrim(product."manufacturer")), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" product
WHERE nullif(btrim(product."manufacturer"), '') IS NOT NULL
GROUP BY product."organizationId", btrim(product."manufacturer"), lower(btrim(product."manufacturer"))
ON CONFLICT ("organizationId", "kind", "normalizedName") DO NOTHING;

UPDATE "Product" product
SET "manufacturerMasterDataId" = master."id"
FROM "ProductMasterData" master
WHERE product."manufacturerMasterDataId" IS NULL
  AND nullif(btrim(product."manufacturer"), '') IS NOT NULL
  AND master."organizationId" = product."organizationId"
  AND master."kind" = 'MANUFACTURER'::"ProductMasterDataKind"
  AND master."normalizedName" = lower(btrim(product."manufacturer"));

-- Seed standard dropdown values and values already present in legacy opticalSpecs.
INSERT INTO "ProductMasterData" ("id", "organizationId", "kind", "name", "normalizedName", "createdAt", "updatedAt")
SELECT gen_random_uuid(), organization."id", defaults."kind"::"ProductMasterDataKind", defaults."name",
       lower(btrim(defaults."name")), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organization" organization
CROSS JOIN (VALUES
    ('FRAME_SHAPE', 'Round'), ('FRAME_SHAPE', 'Aviator'), ('FRAME_SHAPE', 'Square'), ('FRAME_SHAPE', 'Cat-eye'),
    ('FRAME_MATERIAL', 'Acetate'), ('FRAME_MATERIAL', 'Titanium'), ('FRAME_MATERIAL', 'Stainless steel'),
    ('LENS_TYPE', 'Single Vision'), ('LENS_TYPE', 'Bifocal'), ('LENS_TYPE', 'Progressive'), ('LENS_TYPE', 'Occupational'),
    ('LENS_INDEX', '1.50'), ('LENS_INDEX', '1.56'), ('LENS_INDEX', '1.60'), ('LENS_INDEX', '1.67'), ('LENS_INDEX', '1.74'),
    ('LENS_COATING', 'Anti-reflective'), ('LENS_COATING', 'Blue-light filter'), ('LENS_COATING', 'UV protection'),
    ('COUNTRY', 'Morocco'), ('WARRANTY', '12 months'), ('CURRENCY', 'MAD'), ('PRICING_POLICY', 'Standard')
) AS defaults("kind", "name")
ON CONFLICT ("organizationId", "kind", "normalizedName") DO NOTHING;

INSERT INTO "ProductMasterData" ("id", "organizationId", "kind", "name", "normalizedName", "createdAt", "updatedAt")
SELECT gen_random_uuid(), product."organizationId", legacy."kind"::"ProductMasterDataKind",
       btrim(legacy."value"), lower(btrim(legacy."value")), CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" product
CROSS JOIN LATERAL (VALUES
    ('COUNTRY', product."countryOfOrigin"),
    ('WARRANTY', product."warranty")
) AS legacy("kind", "value")
WHERE nullif(btrim(legacy."value"), '') IS NOT NULL
GROUP BY product."organizationId", legacy."kind", btrim(legacy."value"), lower(btrim(legacy."value"))
ON CONFLICT ("organizationId", "kind", "normalizedName") DO NOTHING;

INSERT INTO "ProductMasterData" ("id", "organizationId", "kind", "name", "normalizedName", "createdAt", "updatedAt")
SELECT gen_random_uuid(), product."organizationId", legacy."kind"::"ProductMasterDataKind",
       btrim(product."opticalSpecs" ->> legacy."legacyKey"), lower(btrim(product."opticalSpecs" ->> legacy."legacyKey")),
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Product" product
CROSS JOIN (VALUES
    ('FRAME_SHAPE', 'shape'),
    ('FRAME_MATERIAL', 'frameMaterial'),
    ('FRAME_COLOR', 'color'),
    ('FRAME_SIZE', 'size'),
    ('LENS_TYPE', 'lensType'),
    ('LENS_MATERIAL', 'lensMaterial'),
    ('LENS_INDEX', 'lensIndex'),
    ('LENS_COATING', 'coatings')
) AS legacy("kind", "legacyKey")
WHERE nullif(btrim(product."opticalSpecs" ->> legacy."legacyKey"), '') IS NOT NULL
GROUP BY product."organizationId", legacy."kind", btrim(product."opticalSpecs" ->> legacy."legacyKey"),
         lower(btrim(product."opticalSpecs" ->> legacy."legacyKey"))
ON CONFLICT ("organizationId", "kind", "normalizedName") DO NOTHING;

INSERT INTO "ProductAttribute" ("id", "productId", "key", "masterDataId")
SELECT gen_random_uuid(), product."id", legacy."attributeKey", master."id"
FROM "Product" product
CROSS JOIN (VALUES
    ('FRAME_SHAPE', 'shape', 'frameShape'),
    ('FRAME_MATERIAL', 'frameMaterial', 'frameMaterial'),
    ('FRAME_COLOR', 'color', 'frameColor'),
    ('FRAME_SIZE', 'size', 'frameSize'),
    ('LENS_TYPE', 'lensType', 'lensType'),
    ('LENS_MATERIAL', 'lensMaterial', 'lensMaterial'),
    ('LENS_INDEX', 'lensIndex', 'lensIndex'),
    ('LENS_COATING', 'coatings', 'lensCoating')
) AS legacy("kind", "legacyKey", "attributeKey")
JOIN "ProductMasterData" master
  ON master."organizationId" = product."organizationId"
 AND master."kind" = legacy."kind"::"ProductMasterDataKind"
 AND master."normalizedName" = lower(btrim(product."opticalSpecs" ->> legacy."legacyKey"))
WHERE nullif(btrim(product."opticalSpecs" ->> legacy."legacyKey"), '') IS NOT NULL
ON CONFLICT ("productId", "key") DO NOTHING;

INSERT INTO "ProductAttribute" ("id", "productId", "key", "masterDataId")
SELECT gen_random_uuid(), product."id", legacy."attributeKey", master."id"
FROM "Product" product
CROSS JOIN LATERAL (VALUES
    ('COUNTRY', product."countryOfOrigin", 'countryOfOrigin'),
    ('WARRANTY', product."warranty", 'warranty')
) AS legacy("kind", "value", "attributeKey")
JOIN "ProductMasterData" master
  ON master."organizationId" = product."organizationId"
 AND master."kind" = legacy."kind"::"ProductMasterDataKind"
 AND master."normalizedName" = lower(btrim(legacy."value"))
WHERE nullif(btrim(legacy."value"), '') IS NOT NULL
ON CONFLICT ("productId", "key") DO NOTHING;
