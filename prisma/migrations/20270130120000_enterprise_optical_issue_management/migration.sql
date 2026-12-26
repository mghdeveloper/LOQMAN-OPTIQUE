ALTER TABLE "OpticalOrderIssue"
ADD COLUMN "subcategory" TEXT,
ADD COLUMN "blockScope" TEXT NOT NULL DEFAULT 'TASK',
ADD COLUMN "affectedResources" JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN "affectedTaskCodes" JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN "affectedOrderItemIds" JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN "rootCauseCategory" TEXT,
ADD COLUMN "supplierReference" TEXT,
ADD COLUMN "customerReference" TEXT,
ADD COLUMN "shipmentReference" TEXT,
ADD COLUMN "detectionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "operationalImpact" JSONB NOT NULL DEFAULT '{}'::jsonb,
ADD COLUMN "financialImpact" DECIMAL(14,2),
ADD COLUMN "deliveryImpactHours" INTEGER,
ADD COLUMN "qualityImpact" TEXT,
ADD COLUMN "investigationFindings" TEXT,
ADD COLUMN "correctionPerformed" TEXT,
ADD COLUMN "preventiveAction" TEXT,
ADD COLUMN "verificationMethod" TEXT,
ADD COLUMN "verificationResult" TEXT,
ADD COLUMN "correctionSubmittedAt" TIMESTAMP(3),
ADD COLUMN "actualCompletionAt" TIMESTAMP(3),
ADD COLUMN "verifiedAt" TIMESTAMP(3),
ADD COLUMN "recurrenceOfId" UUID,
ADD COLUMN "responsibleEmployeeId" UUID,
ADD COLUMN "expectedCompletionAt" TIMESTAMP(3);

CREATE TABLE "OpticalIssueNumberSequence" (
  "id" UUID NOT NULL,
  "year" INTEGER NOT NULL,
  "lastValue" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "OpticalIssueNumberSequence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpticalIssueNumberSequence_year_key" ON "OpticalIssueNumberSequence"("year");

CREATE TABLE "OpticalOrderIssueEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "issueId" UUID NOT NULL,
  "actorId" UUID,
  "action" TEXT NOT NULL,
  "fromStatus" TEXT,
  "toStatus" TEXT,
  "note" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpticalOrderIssueEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OpticalOrderIssueEvent_issueId_createdAt_idx" ON "OpticalOrderIssueEvent"("issueId", "createdAt");
CREATE INDEX "OpticalOrderIssueEvent_organizationId_branchId_createdAt_idx" ON "OpticalOrderIssueEvent"("organizationId", "branchId", "createdAt");
ALTER TABLE "OpticalOrderIssueEvent" ADD CONSTRAINT "OpticalOrderIssueEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvent" ADD CONSTRAINT "OpticalOrderIssueEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvent" ADD CONSTRAINT "OpticalOrderIssueEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvent" ADD CONSTRAINT "OpticalOrderIssueEvent_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "OpticalOrderIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvent" ADD CONSTRAINT "OpticalOrderIssueEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "OpticalIssueCorrectiveAction" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "issueId" UUID NOT NULL,
  "assigneeId" UUID,
  "createdById" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "dueAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "completionNotes" TEXT,
  "verificationNotes" TEXT,
  "verifiedById" UUID,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalIssueCorrectiveAction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OpticalIssueCorrectiveAction_organizationId_branchId_status_dueAt_idx" ON "OpticalIssueCorrectiveAction"("organizationId", "branchId", "status", "dueAt");
CREATE INDEX "OpticalIssueCorrectiveAction_issueId_status_idx" ON "OpticalIssueCorrectiveAction"("issueId", "status");
CREATE INDEX "OpticalIssueCorrectiveAction_assigneeId_status_dueAt_idx" ON "OpticalIssueCorrectiveAction"("assigneeId", "status", "dueAt");
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "OpticalOrderIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalIssueCorrectiveAction" ADD CONSTRAINT "OpticalIssueCorrectiveAction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OpticalOrderIssueEvidence" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "issueId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "correctiveActionId" UUID,
  "uploadedById" UUID NOT NULL,
  "evidenceType" TEXT NOT NULL,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpticalOrderIssueEvidence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpticalOrderIssueEvidence_issueId_documentId_key" ON "OpticalOrderIssueEvidence"("issueId", "documentId");
CREATE INDEX "OpticalOrderIssueEvidence_organizationId_branchId_issueId_createdAt_idx" ON "OpticalOrderIssueEvidence"("organizationId", "branchId", "issueId", "createdAt");
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "OpticalOrderIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "OpticalWorkflowDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_correctiveActionId_fkey" FOREIGN KEY ("correctiveActionId") REFERENCES "OpticalIssueCorrectiveAction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssueEvidence" ADD CONSTRAINT "OpticalOrderIssueEvidence_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "OpticalOrderIssue_organizationId_status_blockScope_severity_idx" ON "OpticalOrderIssue"("organizationId", "status", "blockScope", "severity");
CREATE INDEX "OpticalOrderIssue_recurrenceOfId_createdAt_idx" ON "OpticalOrderIssue"("recurrenceOfId", "createdAt");
ALTER TABLE "OpticalOrderIssue" ADD CONSTRAINT "OpticalOrderIssue_recurrenceOfId_fkey" FOREIGN KEY ("recurrenceOfId") REFERENCES "OpticalOrderIssue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalOrderIssue" ADD CONSTRAINT "OpticalOrderIssue_responsibleEmployeeId_fkey" FOREIGN KEY ("responsibleEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
