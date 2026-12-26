ALTER TABLE "OpticalOrderWorkflowStage"
ADD COLUMN "dependencySnapshot" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN "dependencyEvaluation" JSONB,
ADD COLUMN "executionCycle" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "notApplicableReason" TEXT;

ALTER TABLE "OpticalOrderWorkflowEvent"
ADD COLUMN "executionCycle" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "checklistResultsSnapshot" JSONB;

CREATE INDEX "OpticalOrderWorkflowStage_orderId_status_idx"
ON "OpticalOrderWorkflowStage"("orderId", "status");
