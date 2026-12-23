ALTER TABLE "OpticalWorkflowTemplate"
ADD COLUMN "stagePolicies" JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE "OpticalOrderWorkflowStage"
ADD COLUMN "assignedDepartmentId" UUID,
ADD COLUMN "assignedRoleId" UUID;

CREATE INDEX "OpticalOrderWorkflowStage_assignedDepartmentId_status_dueAt_idx"
ON "OpticalOrderWorkflowStage"("assignedDepartmentId", "status", "dueAt");

CREATE INDEX "OpticalOrderWorkflowStage_assignedRoleId_status_dueAt_idx"
ON "OpticalOrderWorkflowStage"("assignedRoleId", "status", "dueAt");

ALTER TABLE "OpticalOrderWorkflowStage"
ADD CONSTRAINT "OpticalOrderWorkflowStage_assignedDepartmentId_fkey"
FOREIGN KEY ("assignedDepartmentId") REFERENCES "Department"("id")
ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "OpticalOrderWorkflowStage_assignedRoleId_fkey"
FOREIGN KEY ("assignedRoleId") REFERENCES "Role"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "OpticalOrderBranchTransferStatus" AS ENUM (
  'REQUESTED',
  'DISPATCHED',
  'RECEIVED',
  'RETURN_REQUIRED',
  'RETURN_DISPATCHED',
  'REJECTED',
  'CANCELLED',
  'NOT_REQUIRED'
);

CREATE TABLE "OpticalOrderBranchTransfer" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "sourceBranchId" UUID NOT NULL,
  "destinationBranchId" UUID NOT NULL,
  "requestedById" UUID NOT NULL,
  "dispatchedById" UUID,
  "receivedById" UUID,
  "status" "OpticalOrderBranchTransferStatus" NOT NULL DEFAULT 'REQUESTED',
  "requestNote" TEXT,
  "dispatchNote" TEXT,
  "dispatchReference" TEXT,
  "receiptNote" TEXT,
  "receivedByName" TEXT,
  "receiverIdentityRef" TEXT,
  "receiverSignatureRef" TEXT,
  "returnDispatchedById" UUID,
  "returnReceivedById" UUID,
  "returnDispatchReference" TEXT,
  "returnHandedToName" TEXT,
  "returnReceivedByName" TEXT,
  "returnIdentityRef" TEXT,
  "returnSignatureRef" TEXT,
  "returnNote" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dispatchedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "returnDispatchedAt" TIMESTAMP(3),
  "returnReceivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalOrderBranchTransfer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OpticalOrderBranchTransfer_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_sourceBranchId_fkey"
    FOREIGN KEY ("sourceBranchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_destinationBranchId_fkey"
    FOREIGN KEY ("destinationBranchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_dispatchedById_fkey"
    FOREIGN KEY ("dispatchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_receivedById_fkey"
    FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_returnDispatchedById_fkey"
    FOREIGN KEY ("returnDispatchedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "OpticalOrderBranchTransfer_returnReceivedById_fkey"
    FOREIGN KEY ("returnReceivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "OpticalOrderBranchTransfer_organizationId_sourceBranchId_status_requestedAt_idx"
ON "OpticalOrderBranchTransfer"("organizationId", "sourceBranchId", "status", "requestedAt");

CREATE INDEX "OpticalOrderBranchTransfer_organizationId_destinationBranchId_status_requestedAt_idx"
ON "OpticalOrderBranchTransfer"("organizationId", "destinationBranchId", "status", "requestedAt");

CREATE INDEX "OpticalOrderBranchTransfer_orderId_createdAt_idx"
ON "OpticalOrderBranchTransfer"("orderId", "createdAt");

CREATE UNIQUE INDEX "OpticalOrderBranchTransfer_one_active_per_order"
ON "OpticalOrderBranchTransfer"("orderId")
WHERE "status" IN ('REQUESTED', 'DISPATCHED', 'RETURN_REQUIRED', 'RETURN_DISPATCHED');
