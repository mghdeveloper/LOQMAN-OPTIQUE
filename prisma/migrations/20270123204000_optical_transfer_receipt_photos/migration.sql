ALTER TABLE "OpticalWorkflowDocument"
ADD COLUMN "branchTransferId" UUID;

ALTER TABLE "OpticalWorkflowDocument"
ADD CONSTRAINT "OpticalWorkflowDocument_branchTransferId_fkey"
FOREIGN KEY ("branchTransferId") REFERENCES "OpticalOrderBranchTransfer"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "OpticalWorkflowDocument_branchTransferId_category_uploadedAt_idx"
ON "OpticalWorkflowDocument"("branchTransferId", "category", "uploadedAt");
