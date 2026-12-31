CREATE TABLE "DatasetEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "enteredById" UUID NOT NULL,
    "day" DATE NOT NULL,
    "station" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "customerName" TEXT,
    "frame" TEXT,
    "glasses" TEXT,
    "measurements" TEXT,
    "frameCost" DECIMAL(14,2),
    "mountingCost" DECIMAL(14,2),
    "glassesCost" DECIMAL(14,2),
    "insuranceCost" DECIMAL(14,2),
    "framePrice" DECIMAL(14,2),
    "glassesPrice" DECIMAL(14,2),
    "paidAmount" DECIMAL(14,2),
    "insurance" DECIMAL(14,2),
    "oldBalancePaid" DECIMAL(14,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DatasetEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DatasetEntry_organizationId_branchId_day_station_idx" ON "DatasetEntry"("organizationId", "branchId", "day", "station");
CREATE INDEX "DatasetEntry_organizationId_branchId_day_invoiceNumber_idx" ON "DatasetEntry"("organizationId", "branchId", "day", "invoiceNumber");

INSERT INTO "Permission" ("id", "code", "description") VALUES
    (gen_random_uuid(), 'dataset_branch_entry', 'Enter branch orange-sheet daily sales records'),
    (gen_random_uuid(), 'dataset_reception_entry', 'Enter reception invoice cost records'),
    (gen_random_uuid(), 'dataset_lens_entry', 'Enter lens staff invoice cost records'),
    (gen_random_uuid(), 'dataset_network_entry', 'Enter network daily invoice and payment records'),
    (gen_random_uuid(), 'dataset_view', 'View daily dataset reconciliation across branches')
ON CONFLICT ("code") DO NOTHING;
