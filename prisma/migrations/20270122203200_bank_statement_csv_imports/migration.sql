CREATE TABLE "BankStatementImportBatch" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "bankAccountId" UUID NOT NULL,
  "importedById" UUID NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileHash" TEXT NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "importedCount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankStatementImportBatch_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "BankStatementLine"
  ADD COLUMN "importBatchId" UUID,
  ADD COLUMN "lineNumber" INTEGER;

CREATE UNIQUE INDEX "BankStatementImportBatch_bankAccountId_fileHash_key"
  ON "BankStatementImportBatch"("bankAccountId", "fileHash");
CREATE INDEX "BankStatementImportBatch_organizationId_createdAt_idx"
  ON "BankStatementImportBatch"("organizationId", "createdAt");
CREATE UNIQUE INDEX "BankStatementLine_importBatchId_lineNumber_key"
  ON "BankStatementLine"("importBatchId", "lineNumber");
CREATE UNIQUE INDEX "JournalEntry_financialTransfer_source_key"
  ON "JournalEntry"("organizationId", "sourceType", "sourceId")
  WHERE "sourceType" = 'FINANCIAL_TRANSFER' AND "sourceId" IS NOT NULL;
ALTER TABLE "BankTransaction" ADD COLUMN "supplierPaymentId" UUID;
ALTER TABLE "CashMovement" ADD COLUMN "supplierPaymentId" UUID;
CREATE UNIQUE INDEX "BankTransaction_supplierPaymentId_key"
  ON "BankTransaction"("supplierPaymentId");
CREATE UNIQUE INDEX "CashMovement_supplierPaymentId_key"
  ON "CashMovement"("supplierPaymentId");

ALTER TABLE "BankStatementImportBatch"
  ADD CONSTRAINT "BankStatementImportBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementImportBatch_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementImportBatch_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BankStatementLine"
  ADD CONSTRAINT "BankStatementLine_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "BankStatementImportBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction"
  ADD CONSTRAINT "BankTransaction_supplierPaymentId_fkey" FOREIGN KEY ("supplierPaymentId") REFERENCES "SupplierPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashMovement"
  ADD CONSTRAINT "CashMovement_supplierPaymentId_fkey" FOREIGN KEY ("supplierPaymentId") REFERENCES "SupplierPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "UserNotification" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "branchId" UUID,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "href" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3),
  CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserNotification_userId_type_sourceId_key"
  ON "UserNotification"("userId", "type", "sourceId");
CREATE INDEX "UserNotification_organizationId_userId_readAt_createdAt_idx"
  ON "UserNotification"("organizationId", "userId", "readAt", "createdAt");
ALTER TABLE "UserNotification"
  ADD CONSTRAINT "UserNotification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "UserNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "UserNotification_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
