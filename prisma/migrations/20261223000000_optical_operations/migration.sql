ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "escalationAfterDays" INTEGER NOT NULL DEFAULT 2;

CREATE TABLE "LabWorkstation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LabWorkstation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LabTimerEntry" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "labJobId" UUID NOT NULL,
    "workstationId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "elapsedSeconds" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    CONSTRAINT "LabTimerEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpticalCustodyEvent" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "receiverId" UUID,
    "eventType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "handedToName" TEXT,
    "receivedByName" TEXT,
    "identityRef" TEXT,
    "signatureRef" TEXT,
    "note" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpticalCustodyEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpticalTask" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "assigneeId" UUID,
    "creatorId" UUID NOT NULL,
    "orderId" UUID,
    "labJobId" UUID,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpticalTask_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LabWorkstation_organizationId_branchId_code_key" ON "LabWorkstation"("organizationId", "branchId", "code");
CREATE INDEX "LabWorkstation_organizationId_branchId_isActive_idx" ON "LabWorkstation"("organizationId", "branchId", "isActive");
CREATE INDEX "LabTimerEntry_organizationId_branchId_labJobId_idx" ON "LabTimerEntry"("organizationId", "branchId", "labJobId");
CREATE INDEX "LabTimerEntry_workstationId_status_startedAt_idx" ON "LabTimerEntry"("workstationId", "status", "startedAt");
CREATE INDEX "LabTimerEntry_employeeId_status_startedAt_idx" ON "LabTimerEntry"("employeeId", "status", "startedAt");
CREATE INDEX "OpticalCustodyEvent_organizationId_branchId_orderId_occurredAt_idx" ON "OpticalCustodyEvent"("organizationId", "branchId", "orderId", "occurredAt");
CREATE INDEX "OpticalCustodyEvent_orderId_eventType_occurredAt_idx" ON "OpticalCustodyEvent"("orderId", "eventType", "occurredAt");
CREATE INDEX "OpticalTask_organizationId_branchId_status_dueAt_idx" ON "OpticalTask"("organizationId", "branchId", "status", "dueAt");
CREATE INDEX "OpticalTask_assigneeId_status_dueAt_idx" ON "OpticalTask"("assigneeId", "status", "dueAt");
CREATE INDEX "OpticalTask_orderId_status_idx" ON "OpticalTask"("orderId", "status");
CREATE INDEX "OpticalTask_labJobId_status_idx" ON "OpticalTask"("labJobId", "status");

ALTER TABLE "LabWorkstation" ADD CONSTRAINT "LabWorkstation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LabWorkstation" ADD CONSTRAINT "LabWorkstation_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabTimerEntry" ADD CONSTRAINT "LabTimerEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LabTimerEntry" ADD CONSTRAINT "LabTimerEntry_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabTimerEntry" ADD CONSTRAINT "LabTimerEntry_labJobId_fkey" FOREIGN KEY ("labJobId") REFERENCES "LabJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LabTimerEntry" ADD CONSTRAINT "LabTimerEntry_workstationId_fkey" FOREIGN KEY ("workstationId") REFERENCES "LabWorkstation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "LabTimerEntry" ADD CONSTRAINT "LabTimerEntry_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalCustodyEvent" ADD CONSTRAINT "OpticalCustodyEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalCustodyEvent" ADD CONSTRAINT "OpticalCustodyEvent_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalCustodyEvent" ADD CONSTRAINT "OpticalCustodyEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalCustodyEvent" ADD CONSTRAINT "OpticalCustodyEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalCustodyEvent" ADD CONSTRAINT "OpticalCustodyEvent_receiverId_fkey" FOREIGN KEY ("receiverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_labJobId_fkey" FOREIGN KEY ("labJobId") REFERENCES "LabJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
