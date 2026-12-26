-- DropIndex
DROP INDEX IF EXISTS "UserNotification_organizationId_userId_readAt_createdAt_idx";

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "actionSource" TEXT,
ADD COLUMN     "evidenceRef" TEXT,
ADD COLUMN     "issueId" UUID,
ADD COLUMN     "newState" TEXT,
ADD COLUMN     "orderId" UUID,
ADD COLUMN     "previousState" TEXT,
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "roleSnapshot" TEXT,
ADD COLUMN     "taskId" UUID;

-- AlterTable
ALTER TABLE "OpticalTask" ADD COLUMN     "slaEscalationLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "slaPolicyId" UUID;

-- AlterTable
ALTER TABLE "UserNotification" ADD COLUMN     "dismissedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventType" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "branchId" UUID,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpticalSlaPolicy" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID,
    "taskType" TEXT NOT NULL,
    "targetMinutes" INTEGER NOT NULL,
    "pauseSessionTypes" JSONB NOT NULL DEFAULT '["WAIT_SUPPLIER","WAIT_CUSTOMER","WAIT_MATERIAL"]',
    "escalationMinutes" JSONB NOT NULL DEFAULT '[0,60,240,480]',
    "escalationRoleCodes" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpticalSlaPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotificationPreference_organizationId_eventType_enabled_idx" ON "NotificationPreference"("organizationId", "eventType", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_eventType_channel_key" ON "NotificationPreference"("userId", "eventType", "channel");

-- CreateIndex
CREATE INDEX "OpticalSlaPolicy_organizationId_branchId_taskType_isActive_idx" ON "OpticalSlaPolicy"("organizationId", "branchId", "taskType", "isActive");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_orderId_createdAt_idx" ON "AuditLog"("organizationId", "orderId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_taskId_createdAt_idx" ON "AuditLog"("organizationId", "taskId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_organizationId_issueId_createdAt_idx" ON "AuditLog"("organizationId", "issueId", "createdAt");

-- CreateIndex
CREATE INDEX "UserNotification_organizationId_userId_dismissedAt_readAt_c_idx" ON "UserNotification"("organizationId", "userId", "dismissedAt", "readAt", "createdAt");

-- AddForeignKey
ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_slaPolicyId_fkey" FOREIGN KEY ("slaPolicyId") REFERENCES "OpticalSlaPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalSlaPolicy" ADD CONSTRAINT "OpticalSlaPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpticalSlaPolicy" ADD CONSTRAINT "OpticalSlaPolicy_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_organizationId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_actorId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


CREATE OR REPLACE FUNCTION reject_audit_log_mutation() RETURNS trigger AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'AuditLog is append-only; update and delete are forbidden';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_append_only"
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();
