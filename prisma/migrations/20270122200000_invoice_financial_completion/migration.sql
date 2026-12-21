ALTER TABLE "Sale"
ADD COLUMN "dueAt" TIMESTAMP(3),
ADD COLUMN "paymentTerms" TEXT;

ALTER TABLE "Customer"
ADD COLUMN "creditBalance" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "SalePayment"
ADD COLUMN "bankAccountId" UUID,
ADD COLUMN "reversalOfId" UUID;

CREATE UNIQUE INDEX "SalePayment_reversalOfId_key" ON "SalePayment"("reversalOfId");

CREATE TABLE "BankAccount" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID,
  "name" TEXT NOT NULL,
  "bankName" TEXT,
  "accountLastFour" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BankTransaction" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "bankAccountId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "salePaymentId" UUID,
  "customerCreditId" UUID,
  "type" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "reference" TEXT,
  "description" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PaymentReversal" (
  "id" UUID NOT NULL,
  "saleId" UUID NOT NULL,
  "originalPaymentId" UUID NOT NULL,
  "reversalPaymentId" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "actorId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PaymentReversal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerCredit" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "customerId" UUID NOT NULL,
  "bankAccountId" UUID,
  "recordedById" UUID NOT NULL,
  "idempotencyKey" UUID NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "balance" DECIMAL(14,2) NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'MAD',
  "method" TEXT NOT NULL,
  "reference" TEXT,
  "notes" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCredit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerCreditAllocation" (
  "id" UUID NOT NULL,
  "creditId" UUID NOT NULL,
  "saleId" UUID NOT NULL,
  "paymentId" UUID NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "allocatedById" UUID NOT NULL,
  "customerId" UUID,
  "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCreditAllocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BankAccount_organizationId_branchId_name_key" ON "BankAccount"("organizationId", "branchId", "name");
CREATE INDEX "BankAccount_organizationId_isActive_idx" ON "BankAccount"("organizationId", "isActive");
CREATE INDEX "BankAccount_branchId_isActive_idx" ON "BankAccount"("branchId", "isActive");
CREATE UNIQUE INDEX "BankTransaction_salePaymentId_key" ON "BankTransaction"("salePaymentId");
CREATE UNIQUE INDEX "BankTransaction_customerCreditId_key" ON "BankTransaction"("customerCreditId");
CREATE INDEX "BankTransaction_organizationId_occurredAt_idx" ON "BankTransaction"("organizationId", "occurredAt");
CREATE INDEX "BankTransaction_bankAccountId_occurredAt_idx" ON "BankTransaction"("bankAccountId", "occurredAt");
CREATE INDEX "BankTransaction_branchId_occurredAt_idx" ON "BankTransaction"("branchId", "occurredAt");
CREATE UNIQUE INDEX "PaymentReversal_originalPaymentId_key" ON "PaymentReversal"("originalPaymentId");
CREATE UNIQUE INDEX "PaymentReversal_reversalPaymentId_key" ON "PaymentReversal"("reversalPaymentId");
CREATE INDEX "PaymentReversal_saleId_createdAt_idx" ON "PaymentReversal"("saleId", "createdAt");
CREATE UNIQUE INDEX "CustomerCredit_idempotencyKey_key" ON "CustomerCredit"("idempotencyKey");
CREATE INDEX "CustomerCredit_organizationId_customerId_createdAt_idx" ON "CustomerCredit"("organizationId", "customerId", "createdAt");
CREATE INDEX "CustomerCredit_branchId_createdAt_idx" ON "CustomerCredit"("branchId", "createdAt");
CREATE UNIQUE INDEX "CustomerCreditAllocation_paymentId_key" ON "CustomerCreditAllocation"("paymentId");
CREATE INDEX "CustomerCreditAllocation_creditId_allocatedAt_idx" ON "CustomerCreditAllocation"("creditId", "allocatedAt");
CREATE INDEX "CustomerCreditAllocation_saleId_allocatedAt_idx" ON "CustomerCreditAllocation"("saleId", "allocatedAt");
CREATE INDEX "Sale_organizationId_dueAt_idx" ON "Sale"("organizationId", "dueAt");

ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BankAccount" ADD CONSTRAINT "BankAccount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_salePaymentId_fkey" FOREIGN KEY ("salePaymentId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_customerCreditId_fkey" FOREIGN KEY ("customerCreditId") REFERENCES "CustomerCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReversal" ADD CONSTRAINT "PaymentReversal_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReversal" ADD CONSTRAINT "PaymentReversal_originalPaymentId_fkey" FOREIGN KEY ("originalPaymentId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReversal" ADD CONSTRAINT "PaymentReversal_reversalPaymentId_fkey" FOREIGN KEY ("reversalPaymentId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentReversal" ADD CONSTRAINT "PaymentReversal_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCredit" ADD CONSTRAINT "CustomerCredit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCredit" ADD CONSTRAINT "CustomerCredit_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCredit" ADD CONSTRAINT "CustomerCredit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCredit" ADD CONSTRAINT "CustomerCredit_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCredit" ADD CONSTRAINT "CustomerCredit_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCreditAllocation" ADD CONSTRAINT "CustomerCreditAllocation_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "CustomerCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCreditAllocation" ADD CONSTRAINT "CustomerCreditAllocation_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCreditAllocation" ADD CONSTRAINT "CustomerCreditAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCreditAllocation" ADD CONSTRAINT "CustomerCreditAllocation_allocatedById_fkey" FOREIGN KEY ("allocatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CustomerCreditAllocation" ADD CONSTRAINT "CustomerCreditAllocation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalePayment" ADD CONSTRAINT "SalePayment_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "SalePayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Permission" ("id", "code", "description") VALUES
  (gen_random_uuid(), 'manage_bank_accounts', 'Manage organization and branch bank accounts'),
  (gen_random_uuid(), 'manage_customer_credit', 'Record customer advances and allocate customer credits')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" IN ('manage_bank_accounts', 'manage_customer_credit')
WHERE role."name" IN ('Company Administrator', 'Group Administrator', 'Finance Manager', 'Accountant')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'manage_customer_credit'
WHERE role."name" = 'Branch Manager'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "Account" ("id", "organizationId", "code", "name", "type")
SELECT gen_random_uuid(), organization."id", '2200', 'Customer advances', 'LIABILITY'
FROM "Organization" organization
ON CONFLICT ("organizationId", "code") DO NOTHING;

INSERT INTO "Account" ("id", "organizationId", "code", "name", "type")
SELECT gen_random_uuid(), organization."id", '4200', 'Sales returns and allowances', 'INCOME'
FROM "Organization" organization
ON CONFLICT ("organizationId", "code") DO NOTHING;

CREATE TABLE "CreditNote" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "customerId" UUID NOT NULL,
  "saleId" UUID NOT NULL,
  "returnId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "number" TEXT NOT NULL,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "tax" DECIMAL(14,2) NOT NULL,
  "total" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CreditNote_returnId_key" ON "CreditNote"("returnId");
CREATE UNIQUE INDEX "CreditNote_number_key" ON "CreditNote"("number");
CREATE INDEX "CreditNote_organizationId_createdAt_idx" ON "CreditNote"("organizationId", "createdAt");
CREATE INDEX "CreditNote_saleId_createdAt_idx" ON "CreditNote"("saleId", "createdAt");
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "Sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "CustomerReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
