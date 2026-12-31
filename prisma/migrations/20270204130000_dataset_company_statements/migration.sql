ALTER TABLE "DatasetEntry" ADD COLUMN "companyName" TEXT;

CREATE TABLE "DatasetCompanyStatement" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "enteredById" UUID NOT NULL,
    "month" DATE NOT NULL,
    "companyName" TEXT NOT NULL,
    "statementRef" TEXT,
    "requestedTotal" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DatasetCompanyStatement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DatasetCompanyStatement_organizationId_branchId_month_companyName_key" ON "DatasetCompanyStatement"("organizationId", "branchId", "month", "companyName");
CREATE INDEX "DatasetCompanyStatement_organizationId_month_branchId_idx" ON "DatasetCompanyStatement"("organizationId", "month", "branchId");
