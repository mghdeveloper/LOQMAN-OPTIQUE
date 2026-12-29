CREATE TYPE "UnregisteredLensProcurementStatus" AS ENUM (
  'OPEN',
  'REQUESTED',
  'QUOTED',
  'ORDERED',
  'RECEIVED',
  'CANCELLED'
);

CREATE TABLE "UnregisteredLensProcurementRequest" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "opticalOrderId" UUID NOT NULL,
  "labJobId" UUID NOT NULL,
  "saleId" UUID NOT NULL,
  "saleItemId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "requestedById" UUID,
  "quoteSubmittedById" UUID,
  "orderedById" UUID,
  "receivedById" UUID,
  "supplierId" UUID,
  "status" "UnregisteredLensProcurementStatus" NOT NULL DEFAULT 'OPEN',
  "lensName" TEXT NOT NULL,
  "manufacturer" TEXT,
  "specifications" JSONB NOT NULL,
  "prescriptionSnapshot" JSONB NOT NULL,
  "minimumDiameter" DECIMAL(6,2),
  "requestReference" TEXT,
  "requestSentAt" TIMESTAMP(3),
  "supplierQuoteReference" TEXT,
  "quotedCost" DECIMAL(14,2),
  "quotedExchangeRate" DECIMAL(19,8) NOT NULL DEFAULT 1,
  "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
  "quotedAt" TIMESTAMP(3),
  "expectedLeadTimeDays" INTEGER,
  "expectedAt" TIMESTAMP(3),
  "supplierOrderReference" TEXT,
  "orderedAt" TIMESTAMP(3),
  "deliveryReference" TEXT,
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "UnregisteredLensProcurementRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "UnregisteredLensProcurementRequest_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_opticalOrderId_fkey"
    FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_labJobId_fkey"
    FOREIGN KEY ("labJobId") REFERENCES "LabJob"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_saleId_fkey"
    FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_saleItemId_fkey"
    FOREIGN KEY ("saleItemId") REFERENCES "SaleItem"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_quoteSubmittedById_fkey"
    FOREIGN KEY ("quoteSubmittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_orderedById_fkey"
    FOREIGN KEY ("orderedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_receivedById_fkey"
    FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "UnregisteredLensProcurementRequest_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "UnregisteredLensProcurementRequest_opticalOrderId_key"
  ON "UnregisteredLensProcurementRequest"("opticalOrderId");
CREATE UNIQUE INDEX "UnregisteredLensProcurementRequest_labJobId_key"
  ON "UnregisteredLensProcurementRequest"("labJobId");
CREATE UNIQUE INDEX "UnregisteredLensProcurementRequest_saleId_key"
  ON "UnregisteredLensProcurementRequest"("saleId");
CREATE UNIQUE INDEX "UnregisteredLensProcurementRequest_saleItemId_key"
  ON "UnregisteredLensProcurementRequest"("saleItemId");
CREATE INDEX "UnregisteredLensProcurementRequest_organizationId_status_createdAt_idx"
  ON "UnregisteredLensProcurementRequest"("organizationId", "status", "createdAt");
CREATE INDEX "UnregisteredLensProcurementRequest_supplierId_status_idx"
  ON "UnregisteredLensProcurementRequest"("supplierId", "status");
