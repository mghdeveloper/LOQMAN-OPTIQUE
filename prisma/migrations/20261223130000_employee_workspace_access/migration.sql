ALTER TABLE "User"
ADD COLUMN "workspaceOnly" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Employee"
ADD COLUMN "nationalIdNumber" TEXT,
ADD COLUMN "contractType" TEXT,
ADD COLUMN "contractNumber" TEXT,
ADD COLUMN "contractStartDate" TIMESTAMP(3),
ADD COLUMN "contractEndDate" TIMESTAMP(3),
ADD COLUMN "salary" DECIMAL(14,2),
ADD COLUMN "salaryCurrencyCode" VARCHAR(3),
ADD COLUMN "payFrequency" TEXT;
