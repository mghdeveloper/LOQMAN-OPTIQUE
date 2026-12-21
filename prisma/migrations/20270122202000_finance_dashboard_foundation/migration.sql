ALTER TABLE "BankAccount"
ADD COLUMN "openingBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;

CREATE INDEX "Sale_organizationId_branchId_dueAt_status_idx"
ON "Sale"("organizationId", "branchId", "dueAt", "status");

CREATE INDEX "SupplierInvoice_organizationId_branchId_dueAt_status_idx"
ON "SupplierInvoice"("organizationId", "branchId", "dueAt", "status");

CREATE INDEX "CashMovement_createdAt_sessionId_idx"
ON "CashMovement"("createdAt", "sessionId");

CREATE INDEX "BankTransaction_organizationId_branchId_bankAccountId_idx"
ON "BankTransaction"("organizationId", "branchId", "bankAccountId");
