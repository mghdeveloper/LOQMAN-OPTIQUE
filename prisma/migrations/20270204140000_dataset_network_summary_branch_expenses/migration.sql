ALTER TABLE "DatasetEntry"
    ADD COLUMN "itemSummary" TEXT,
    ADD COLUMN "hasInsurance" BOOLEAN;

CREATE TABLE "DatasetBranchExpense" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "enteredById" UUID NOT NULL,
    "day" DATE NOT NULL,
    "expenseName" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DatasetBranchExpense_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DatasetBranchExpense_organizationId_branchId_day_idx" ON "DatasetBranchExpense"("organizationId", "branchId", "day");
