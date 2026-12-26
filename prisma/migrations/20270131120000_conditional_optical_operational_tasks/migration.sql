ALTER TABLE "OpticalTask"
  ADD COLUMN "triggerReason" TEXT,
  ADD COLUMN "triggerRecordId" TEXT,
  ADD COLUMN "context" JSONB,
  ADD COLUMN "relatedIssueId" UUID,
  ADD COLUMN "relatedTaskId" UUID,
  ADD COLUMN "approvalRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "approvedById" UUID,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "completionNotes" TEXT,
  ADD COLUMN "completedById" UUID,
  ADD COLUMN "evidenceDocumentId" UUID,
  ADD COLUMN "financialImpact" DECIMAL(14,2),
  ADD COLUMN "result" TEXT,
  ADD COLUMN "effectiveAt" TIMESTAMP(3),
  ADD COLUMN "expiresAt" TIMESTAMP(3);

CREATE INDEX "OpticalTask_relatedIssueId_status_idx" ON "OpticalTask"("relatedIssueId", "status");
CREATE INDEX "OpticalTask_relatedTaskId_status_idx" ON "OpticalTask"("relatedTaskId", "status");
CREATE INDEX "OpticalTask_orderId_type_triggerRecordId_status_idx" ON "OpticalTask"("orderId", "type", "triggerRecordId", "status");
CREATE INDEX "OpticalTask_approvalRequired_status_dueAt_idx" ON "OpticalTask"("approvalRequired", "status", "dueAt");

ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_relatedIssueId_fkey" FOREIGN KEY ("relatedIssueId") REFERENCES "OpticalOrderIssue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_relatedTaskId_fkey" FOREIGN KEY ("relatedTaskId") REFERENCES "OpticalTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_evidenceDocumentId_fkey" FOREIGN KEY ("evidenceDocumentId") REFERENCES "OpticalWorkflowDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OpticalTaskEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "taskId" UUID NOT NULL,
  "actorId" UUID,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "note" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpticalTaskEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OpticalTaskEvent_taskId_createdAt_idx" ON "OpticalTaskEvent"("taskId", "createdAt");
CREATE INDEX "OpticalTaskEvent_organizationId_branchId_createdAt_idx" ON "OpticalTaskEvent"("organizationId", "branchId", "createdAt");
ALTER TABLE "OpticalTaskEvent" ADD CONSTRAINT "OpticalTaskEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalTaskEvent" ADD CONSTRAINT "OpticalTaskEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalTaskEvent" ADD CONSTRAINT "OpticalTaskEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OpticalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalTaskEvent" ADD CONSTRAINT "OpticalTaskEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OpticalOrder"
  ADD COLUMN "isSuspended" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "suspensionReason" TEXT,
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "suspendedById" UUID;
ALTER TABLE "OpticalOrder" ADD CONSTRAINT "OpticalOrder_suspendedById_fkey" FOREIGN KEY ("suspendedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CustomerReturn"
  ADD COLUMN "opticalOrderId" UUID,
  ADD COLUMN "handoverEventId" UUID;
CREATE INDEX "CustomerReturn_opticalOrderId_status_createdAt_idx" ON "CustomerReturn"("opticalOrderId", "status", "createdAt");
CREATE INDEX "CustomerReturn_handoverEventId_idx" ON "CustomerReturn"("handoverEventId");
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_opticalOrderId_fkey" FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CustomerReturn" ADD CONSTRAINT "CustomerReturn_handoverEventId_fkey" FOREIGN KEY ("handoverEventId") REFERENCES "OpticalCustodyEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;
