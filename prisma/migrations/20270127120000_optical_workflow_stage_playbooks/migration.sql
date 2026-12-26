ALTER TABLE "OpticalOrderWorkflowStage"
  ADD COLUMN "instructionsSnapshot" TEXT,
  ADD COLUMN "checklistSnapshot" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "checklistResults" JSONB;

ALTER TABLE "OpticalOrder"
  ADD COLUMN "paperworkInvoiceReference" TEXT;
