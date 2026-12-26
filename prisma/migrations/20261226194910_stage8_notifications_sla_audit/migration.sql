-- The notification table is created by a later migration. Keep this
-- migration focused on Stage 8 tables and make it safe to retry after a
-- partially applied deployment.
ALTER TABLE "AuditLog"
  ADD COLUMN IF NOT EXISTS "actionSource" TEXT,
  ADD COLUMN IF NOT EXISTS "evidenceRef" TEXT,
  ADD COLUMN IF NOT EXISTS "issueId" UUID,
  ADD COLUMN IF NOT EXISTS "newState" TEXT,
  ADD COLUMN IF NOT EXISTS "orderId" UUID,
  ADD COLUMN IF NOT EXISTS "previousState" TEXT,
  ADD COLUMN IF NOT EXISTS "reason" TEXT,
  ADD COLUMN IF NOT EXISTS "roleSnapshot" TEXT,
  ADD COLUMN IF NOT EXISTS "taskId" UUID;

ALTER TABLE "OpticalTask"
  ADD COLUMN IF NOT EXISTS "slaEscalationLevel" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "slaPolicyId" UUID;

CREATE TABLE IF NOT EXISTS "NotificationPreference" (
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

CREATE TABLE IF NOT EXISTS "OpticalSlaPolicy" (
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

CREATE INDEX IF NOT EXISTS "NotificationPreference_organizationId_eventType_enabled_idx"
  ON "NotificationPreference"("organizationId", "eventType", "enabled");
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationPreference_userId_eventType_channel_key"
  ON "NotificationPreference"("userId", "eventType", "channel");
CREATE INDEX IF NOT EXISTS "OpticalSlaPolicy_organizationId_branchId_taskType_isActive_idx"
  ON "OpticalSlaPolicy"("organizationId", "branchId", "taskType", "isActive");
CREATE INDEX IF NOT EXISTS "AuditLog_organizationId_orderId_createdAt_idx"
  ON "AuditLog"("organizationId", "orderId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_organizationId_taskId_createdAt_idx"
  ON "AuditLog"("organizationId", "taskId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_organizationId_issueId_createdAt_idx"
  ON "AuditLog"("organizationId", "issueId", "createdAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OpticalTask_slaPolicyId_fkey' AND conrelid = '"OpticalTask"'::regclass) THEN
    ALTER TABLE "OpticalTask" ADD CONSTRAINT "OpticalTask_slaPolicyId_fkey" FOREIGN KEY ("slaPolicyId") REFERENCES "OpticalSlaPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotificationPreference_organizationId_fkey' AND conrelid = '"NotificationPreference"'::regclass) THEN
    ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotificationPreference_userId_fkey' AND conrelid = '"NotificationPreference"'::regclass) THEN
    ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'NotificationPreference_branchId_fkey' AND conrelid = '"NotificationPreference"'::regclass) THEN
    ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OpticalSlaPolicy_organizationId_fkey' AND conrelid = '"OpticalSlaPolicy"'::regclass) THEN
    ALTER TABLE "OpticalSlaPolicy" ADD CONSTRAINT "OpticalSlaPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'OpticalSlaPolicy_branchId_fkey' AND conrelid = '"OpticalSlaPolicy"'::regclass) THEN
    ALTER TABLE "OpticalSlaPolicy" ADD CONSTRAINT "OpticalSlaPolicy_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_organizationId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" DROP CONSTRAINT IF EXISTS "AuditLog_actorId_fkey";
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

DROP TRIGGER IF EXISTS "AuditLog_append_only" ON "AuditLog";
CREATE TRIGGER "AuditLog_append_only"
BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION reject_audit_log_mutation();
