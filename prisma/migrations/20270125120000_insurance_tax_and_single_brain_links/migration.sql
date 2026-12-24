-- Add configurable automatic state insurance tax settings on Organization
ALTER TABLE "Organization"
ADD COLUMN "insuranceTaxEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "insuranceTaxAmount" DECIMAL(14, 2) NOT NULL DEFAULT 50.00,
ADD COLUMN "insuranceTaxLabel" TEXT NOT NULL DEFAULT 'Insurance state tax';

-- Track snapshotted insurance tax obligation per optical order
ALTER TABLE "OpticalOrder"
ADD COLUMN "insuranceTaxAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
ADD COLUMN "insuranceTaxRecordedAt" TIMESTAMP(3);
