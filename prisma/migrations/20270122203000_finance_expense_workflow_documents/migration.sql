CREATE TYPE "FinanceEntryStatus" AS ENUM (
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'REJECTED',
  'CANCELLED'
);

ALTER TABLE "CashSession"
ADD COLUMN "registerName" TEXT NOT NULL DEFAULT 'Main';
DROP INDEX "CashSession_one_open_per_branch_key";
CREATE UNIQUE INDEX "CashSession_one_active_per_branch_register_key"
ON "CashSession"("branchId", "registerName")
WHERE "status" IN ('OPEN', 'PENDING_APPROVAL');
CREATE INDEX "CashSession_branchId_registerName_status_idx"
ON "CashSession"("branchId", "registerName", "status");

ALTER TABLE "FinanceEntry"
ADD COLUMN "status" "FinanceEntryStatus" NOT NULL DEFAULT 'APPROVED',
ADD COLUMN "approvedById" UUID,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "paidById" UUID,
ADD COLUMN "paidAt" TIMESTAMP(3),
ADD COLUMN "cancelledById" UUID,
ADD COLUMN "cancelledAt" TIMESTAMP(3),
ADD COLUMN "cancellationReason" TEXT;

ALTER TABLE "BankTransaction"
ADD COLUMN "financeEntryId" UUID;

ALTER TABLE "CashMovement"
ADD COLUMN "financeEntryId" UUID;

CREATE TABLE "FinanceDocument" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "financeEntryId" UUID NOT NULL,
  "uploadedById" UUID NOT NULL,
  "storageKey" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "mediaType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinanceDocument_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceDocument_storageKey_key" ON "FinanceDocument"("storageKey");
CREATE INDEX "FinanceDocument_organizationId_branchId_createdAt_idx" ON "FinanceDocument"("organizationId", "branchId", "createdAt");
CREATE INDEX "FinanceDocument_financeEntryId_createdAt_idx" ON "FinanceDocument"("financeEntryId", "createdAt");
CREATE UNIQUE INDEX "BankTransaction_financeEntryId_key" ON "BankTransaction"("financeEntryId");
CREATE UNIQUE INDEX "CashMovement_financeEntryId_key" ON "CashMovement"("financeEntryId");
CREATE INDEX "FinanceEntry_organizationId_status_incurredAt_idx" ON "FinanceEntry"("organizationId", "status", "incurredAt");

ALTER TABLE "BankTransaction"
ADD CONSTRAINT "BankTransaction_financeEntryId_fkey"
FOREIGN KEY ("financeEntryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CashMovement"
ADD CONSTRAINT "CashMovement_financeEntryId_fkey"
FOREIGN KEY ("financeEntryId") REFERENCES "FinanceEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FinanceEntry"
ADD CONSTRAINT "FinanceEntry_approvedById_fkey"
FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "FinanceEntry_paidById_fkey"
FOREIGN KEY ("paidById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "FinanceEntry_cancelledById_fkey"
FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FinanceDocument"
ADD CONSTRAINT "FinanceDocument_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "FinanceDocument_branchId_fkey"
FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "FinanceDocument_financeEntryId_fkey"
FOREIGN KEY ("financeEntryId") REFERENCES "FinanceEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "FinanceDocument_uploadedById_fkey"
FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Permission" ("id", "code", "description")
VALUES (gen_random_uuid(), 'approve_finance_entries', 'Approve or reject submitted finance income and expenses')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" IN ('approve_finance_entries', 'view_workflows')
WHERE role."name" IN ('Super Administrator', 'Company Administrator', 'Group Administrator', 'Finance Manager', 'Accountant')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
