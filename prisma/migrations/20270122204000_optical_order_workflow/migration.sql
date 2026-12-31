CREATE TABLE "OpticalOrderWorkflowStage" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'BLOCKED',
  "required" BOOLEAN NOT NULL DEFAULT TRUE,
  "dependsOnCodes" JSONB NOT NULL DEFAULT '[]',
  "assignedEmployeeId" UUID,
  "assignedDepartment" TEXT,
  "dueAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "labWorkStartedAt" TIMESTAMP(3),
  "labTimerDurationSeconds" INTEGER NOT NULL DEFAULT 900,
  "labTimerState" TEXT NOT NULL DEFAULT 'IDLE',
  "labPausedAt" TIMESTAMP(3),
  "labDelayReason" TEXT,
  "labDelayType" TEXT,
  "labDelayStartedAt" TIMESTAMP(3),
  "labAccumulatedSeconds" INTEGER NOT NULL DEFAULT 0,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalOrderWorkflowStage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpticalOrderWorkflowEvent" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "stageId" UUID NOT NULL,
  "actorId" UUID,
  "actorEmployeeId" UUID,
  "actorNameSnapshot" TEXT NOT NULL,
  "roleSnapshot" TEXT,
  "action" TEXT NOT NULL,
  "previousStatus" TEXT,
  "newStatus" TEXT,
  "previousAssignedEmployeeId" UUID,
  "newAssignedEmployeeId" UUID,
  "previousAssignedEmployeeNameSnapshot" TEXT,
  "newAssignedEmployeeNameSnapshot" TEXT,
  "previousDueAt" TIMESTAMP(3),
  "newDueAt" TIMESTAMP(3),
  "notes" TEXT,
  "relatedEventId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpticalOrderWorkflowEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpticalOrderIssue" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "stageId" UUID,
  "linkedEventId" UUID,
  "issueNumber" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'NORMAL',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "description" TEXT NOT NULL,
  "reportedById" UUID NOT NULL,
  "assignedEmployeeId" UUID,
  "rootCause" TEXT,
  "correctiveAction" TEXT,
  "resolutionNotes" TEXT,
  "finalReviewerId" UUID,
  "dueAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalOrderIssue_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OpticalOrderWorkflowStage_orderId_code_key"
  ON "OpticalOrderWorkflowStage"("orderId", "code");
CREATE INDEX "OpticalOrderWorkflowStage_organizationId_branchId_status_dueAt_idx"
  ON "OpticalOrderWorkflowStage"("organizationId", "branchId", "status", "dueAt");
CREATE INDEX "OpticalOrderWorkflowStage_assignedEmployeeId_status_dueAt_idx"
  ON "OpticalOrderWorkflowStage"("assignedEmployeeId", "status", "dueAt");
CREATE INDEX "OpticalOrderWorkflowStage_orderId_sequence_idx"
  ON "OpticalOrderWorkflowStage"("orderId", "sequence");

CREATE UNIQUE INDEX "OpticalOrderIssue_issueNumber_key" ON "OpticalOrderIssue"("issueNumber");
CREATE INDEX "OpticalOrderIssue_organizationId_branchId_status_severity_idx"
  ON "OpticalOrderIssue"("organizationId", "branchId", "status", "severity");
CREATE INDEX "OpticalOrderIssue_orderId_createdAt_idx"
  ON "OpticalOrderIssue"("orderId", "createdAt");
CREATE INDEX "OpticalOrderIssue_assignedEmployeeId_status_dueAt_idx"
  ON "OpticalOrderIssue"("assignedEmployeeId", "status", "dueAt");

CREATE INDEX "OpticalOrderWorkflowEvent_organizationId_branchId_createdAt_idx"
  ON "OpticalOrderWorkflowEvent"("organizationId", "branchId", "createdAt");
CREATE INDEX "OpticalOrderWorkflowEvent_orderId_createdAt_idx"
  ON "OpticalOrderWorkflowEvent"("orderId", "createdAt");
CREATE INDEX "OpticalOrderWorkflowEvent_stageId_createdAt_idx"
  ON "OpticalOrderWorkflowEvent"("stageId", "createdAt");
CREATE INDEX "OpticalOrderWorkflowEvent_relatedEventId_idx"
  ON "OpticalOrderWorkflowEvent"("relatedEventId");

ALTER TABLE "OpticalOrderWorkflowStage"
  ADD CONSTRAINT "OpticalOrderWorkflowStage_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowStage_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowStage_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowStage_assignedEmployeeId_fkey"
  FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OpticalOrderWorkflowEvent"
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_stageId_fkey"
  FOREIGN KEY ("stageId") REFERENCES "OpticalOrderWorkflowStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_actorEmployeeId_fkey"
  FOREIGN KEY ("actorEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_previousAssignedEmployeeId_fkey"
  FOREIGN KEY ("previousAssignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_newAssignedEmployeeId_fkey"
  FOREIGN KEY ("newAssignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderWorkflowEvent_relatedEventId_fkey"
  FOREIGN KEY ("relatedEventId") REFERENCES "OpticalOrderWorkflowEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OpticalOrderIssue"
  ADD CONSTRAINT "OpticalOrderIssue_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_stageId_fkey"
  FOREIGN KEY ("stageId") REFERENCES "OpticalOrderWorkflowStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_linkedEventId_fkey"
  FOREIGN KEY ("linkedEventId") REFERENCES "OpticalOrderWorkflowEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_reportedById_fkey"
  FOREIGN KEY ("reportedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_assignedEmployeeId_fkey"
  FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalOrderIssue_finalReviewerId_fkey"
  FOREIGN KEY ("finalReviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Permission" ("id", "code", "description")
VALUES
  (gen_random_uuid(), 'view_optical_workflow', 'View optical order workflow stages, events, and issues'),
  (gen_random_uuid(), 'manage_optical_workflow', 'Assign and confirm optical workflow stages and manage operational issues')
ON CONFLICT ("code") DO NOTHING;
