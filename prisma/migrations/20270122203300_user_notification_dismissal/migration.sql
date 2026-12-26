-- UserNotification is created by the bank statement migration immediately
-- before this one, so keep its dismissal changes after the table exists.
ALTER TABLE "UserNotification"
  ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3);

DROP INDEX IF EXISTS "UserNotification_organizationId_userId_readAt_createdAt_idx";

CREATE INDEX IF NOT EXISTS "UserNotification_organizationId_userId_dismissedAt_readAt_c_idx"
  ON "UserNotification"("organizationId", "userId", "dismissedAt", "readAt", "createdAt");
