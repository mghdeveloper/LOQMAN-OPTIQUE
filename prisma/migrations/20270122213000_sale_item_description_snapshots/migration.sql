ALTER TABLE "SaleItem"
  ALTER COLUMN "productId" DROP NOT NULL,
  ADD COLUMN "descriptionSnapshot" TEXT,
  ADD COLUMN "skuSnapshot" TEXT;

UPDATE "SaleItem" AS item
SET
  "descriptionSnapshot" = product."name",
  "skuSnapshot" = product."sku"
FROM "Product" AS product
WHERE item."productId" = product."id"
  AND (item."descriptionSnapshot" IS NULL OR item."skuSnapshot" IS NULL);
