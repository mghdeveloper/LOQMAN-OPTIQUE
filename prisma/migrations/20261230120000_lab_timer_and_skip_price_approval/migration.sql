-- Add 15-minute laboratory countdown timer, delay tracking, and technical stop fields
ALTER TABLE IF EXISTS "OpticalOrderWorkflowStage"
  ADD COLUMN IF NOT EXISTS "labWorkStartedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "labTimerDurationSeconds" INTEGER NOT NULL DEFAULT 900,
  ADD COLUMN IF NOT EXISTS "labTimerState" TEXT NOT NULL DEFAULT 'IDLE',
  ADD COLUMN IF NOT EXISTS "labPausedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "labDelayReason" TEXT,
  ADD COLUMN IF NOT EXISTS "labDelayType" TEXT,
  ADD COLUMN IF NOT EXISTS "labDelayStartedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "labAccumulatedSeconds" INTEGER NOT NULL DEFAULT 0;

-- Add workflow permission allowing authorized users to skip the separate price-approval step
INSERT INTO "Permission" ("id", "code", "description")
VALUES (
  gen_random_uuid(),
  'workflow_skip_price_approval',
  'Allow skipping the separate supplier price approval step and approving own lens quote directly'
)
ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description";

-- Grant by default to Super Administrator only (admins can grant to any role or employee)
WITH role_permissions("roleName", "permissionCode") AS (
  VALUES
    ('Super Administrator', 'workflow_skip_price_approval')
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM role_permissions rp
JOIN "Role" r ON r."name" = rp."roleName"
JOIN "Permission" p ON p."code" = rp."permissionCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
