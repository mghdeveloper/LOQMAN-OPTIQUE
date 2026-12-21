CREATE TYPE "FinanceEndpointType" AS ENUM ('CASH_REGISTER', 'BANK_ACCOUNT');
CREATE TYPE "FinanceTransferStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'COMPLETED', 'REJECTED');
CREATE TYPE "BankStatementLineStatus" AS ENUM ('UNMATCHED', 'MATCHED', 'IGNORED');
CREATE TYPE "RecurringExpenseInterval" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

ALTER TABLE "BankTransaction" ADD COLUMN "financeTransferId" UUID;
ALTER TABLE "CashMovement" ADD COLUMN "financeTransferId" UUID;

CREATE TABLE "FinanceTransfer" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "sourceBranchId" UUID NOT NULL,
  "destinationBranchId" UUID NOT NULL,
  "sourceType" "FinanceEndpointType" NOT NULL,
  "destinationType" "FinanceEndpointType" NOT NULL,
  "sourceCashSessionId" UUID,
  "sourceBankAccountId" UUID,
  "destinationCashSessionId" UUID,
  "destinationBankAccountId" UUID,
  "amount" DECIMAL(14,2) NOT NULL,
  "currencyCode" TEXT NOT NULL,
  "reference" TEXT,
  "description" TEXT NOT NULL,
  "status" "FinanceTransferStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "requestedById" UUID NOT NULL,
  "approvedById" UUID,
  "completedById" UUID,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "approvedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceTransfer_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BankStatementLine" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "bankAccountId" UUID NOT NULL,
  "importedById" UUID NOT NULL,
  "matchedById" UUID,
  "matchedTransactionId" UUID,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "reference" TEXT,
  "description" TEXT NOT NULL,
  "status" "BankStatementLineStatus" NOT NULL DEFAULT 'UNMATCHED',
  "matchedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankStatementLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecurringExpense" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "method" TEXT NOT NULL,
  "interval" "RecurringExpenseInterval" NOT NULL,
  "nextDueAt" DATE NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecurringExpenseOccurrence" (
  "id" UUID NOT NULL,
  "scheduleId" UUID NOT NULL,
  "financeEntryId" UUID NOT NULL,
  "occurrenceDate" DATE NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RecurringExpenseOccurrence_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FinanceAccountingRule" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID,
  "createdById" UUID NOT NULL,
  "entryType" "FinanceEntryType" NOT NULL,
  "category" TEXT NOT NULL,
  "debitAccountId" UUID NOT NULL,
  "creditAccountId" UUID NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FinanceAccountingRule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BankStatementLine_matchedTransactionId_key" ON "BankStatementLine"("matchedTransactionId");
CREATE INDEX "BankStatementLine_organizationId_bankAccountId_status_occurredAt_idx" ON "BankStatementLine"("organizationId", "bankAccountId", "status", "occurredAt");
CREATE INDEX "FinanceTransfer_organizationId_status_occurredAt_idx" ON "FinanceTransfer"("organizationId", "status", "occurredAt");
CREATE INDEX "FinanceTransfer_sourceBranchId_occurredAt_idx" ON "FinanceTransfer"("sourceBranchId", "occurredAt");
CREATE INDEX "FinanceTransfer_destinationBranchId_occurredAt_idx" ON "FinanceTransfer"("destinationBranchId", "occurredAt");
CREATE INDEX "RecurringExpense_organizationId_branchId_isActive_nextDueAt_idx" ON "RecurringExpense"("organizationId", "branchId", "isActive", "nextDueAt");
CREATE UNIQUE INDEX "RecurringExpenseOccurrence_financeEntryId_key" ON "RecurringExpenseOccurrence"("financeEntryId");
CREATE UNIQUE INDEX "RecurringExpenseOccurrence_scheduleId_occurrenceDate_key" ON "RecurringExpenseOccurrence"("scheduleId", "occurrenceDate");
CREATE INDEX "FinanceAccountingRule_organizationId_branchId_entryType_category_isActive_idx" ON "FinanceAccountingRule"("organizationId", "branchId", "entryType", "category", "isActive");
CREATE UNIQUE INDEX "FinanceAccountingRule_scope_entry_category_key"
  ON "FinanceAccountingRule"("organizationId", (COALESCE("branchId", '00000000-0000-0000-0000-000000000000'::UUID)), "entryType", "category");
CREATE UNIQUE INDEX "JournalEntry_financeEntry_source_key"
  ON "JournalEntry"("organizationId", "sourceType", "sourceId")
  WHERE "sourceType" = 'FINANCE_ENTRY' AND "sourceId" IS NOT NULL;
CREATE UNIQUE INDEX "JournalEntry_supplierInvoice_source_key"
  ON "JournalEntry"("organizationId", "sourceType", "sourceId")
  WHERE "sourceType" = 'SUPPLIER_INVOICE' AND "sourceId" IS NOT NULL;
CREATE UNIQUE INDEX "JournalEntry_supplierPayment_source_key"
  ON "JournalEntry"("organizationId", "sourceType", "sourceId")
  WHERE "sourceType" = 'SUPPLIER_PAYMENT' AND "sourceId" IS NOT NULL;
CREATE INDEX "BankTransaction_financeTransferId_idx" ON "BankTransaction"("financeTransferId");
CREATE INDEX "CashMovement_financeTransferId_idx" ON "CashMovement"("financeTransferId");

ALTER TABLE "FinanceTransfer"
  ADD CONSTRAINT "FinanceTransfer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_sourceBranchId_fkey" FOREIGN KEY ("sourceBranchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_destinationBranchId_fkey" FOREIGN KEY ("destinationBranchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_sourceCashSessionId_fkey" FOREIGN KEY ("sourceCashSessionId") REFERENCES "CashSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_sourceBankAccountId_fkey" FOREIGN KEY ("sourceBankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_destinationCashSessionId_fkey" FOREIGN KEY ("destinationCashSessionId") REFERENCES "CashSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_destinationBankAccountId_fkey" FOREIGN KEY ("destinationBankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceTransfer_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "BankStatementLine"
  ADD CONSTRAINT "BankStatementLine_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementLine_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementLine_importedById_fkey" FOREIGN KEY ("importedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementLine_matchedById_fkey" FOREIGN KEY ("matchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "BankStatementLine_matchedTransactionId_fkey" FOREIGN KEY ("matchedTransactionId") REFERENCES "BankTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RecurringExpense"
  ADD CONSTRAINT "RecurringExpense_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "RecurringExpense_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RecurringExpense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RecurringExpenseOccurrence"
  ADD CONSTRAINT "RecurringExpenseOccurrence_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "RecurringExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "RecurringExpenseOccurrence_financeEntryId_fkey" FOREIGN KEY ("financeEntryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceAccountingRule"
  ADD CONSTRAINT "FinanceAccountingRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceAccountingRule_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceAccountingRule_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceAccountingRule_debitAccountId_fkey" FOREIGN KEY ("debitAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinanceAccountingRule_creditAccountId_fkey" FOREIGN KEY ("creditAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BankTransaction"
  ADD CONSTRAINT "BankTransaction_financeTransferId_fkey" FOREIGN KEY ("financeTransferId") REFERENCES "FinanceTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashMovement"
  ADD CONSTRAINT "CashMovement_financeTransferId_fkey" FOREIGN KEY ("financeTransferId") REFERENCES "FinanceTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
