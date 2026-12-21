ALTER TYPE "AccountRequestStatus" ADD VALUE IF NOT EXISTS 'UNDER_REVIEW';
ALTER TYPE "AccountRequestStatus" ADD VALUE IF NOT EXISTS 'EXPIRED';

ALTER TABLE "AccountRequest"
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewerNote" TEXT,
  ADD COLUMN "assignedRoleId" UUID,
  ADD COLUMN "assignedBranchId" UUID,
  ADD COLUMN "approvedAt" TIMESTAMP(3),
  ADD COLUMN "applicantResponse" TEXT,
  ADD COLUMN "responseTokenHash" TEXT,
  ADD COLUMN "responseExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "AccountRequest_responseTokenHash_key" ON "AccountRequest"("responseTokenHash");

ALTER TABLE "User"
  ADD COLUMN "passwordResetTokenHash" TEXT,
  ADD COLUMN "passwordResetExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_passwordResetTokenHash_key" ON "User"("passwordResetTokenHash");

ALTER TABLE "Session" ADD COLUMN "userAgent" TEXT;

ALTER TABLE "AccountRequest"
  ADD CONSTRAINT "AccountRequest_assignedRoleId_fkey"
  FOREIGN KEY ("assignedRoleId") REFERENCES "Role"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AccountRequest"
  ADD CONSTRAINT "AccountRequest_assignedBranchId_fkey"
  FOREIGN KEY ("assignedBranchId") REFERENCES "Branch"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "UserPermission" (
  "userId" UUID NOT NULL,
  "permissionId" UUID NOT NULL,
  "granted" BOOLEAN NOT NULL,
  CONSTRAINT "UserPermission_pkey" PRIMARY KEY ("userId", "permissionId")
);

ALTER TABLE "UserPermission"
  ADD CONSTRAINT "UserPermission_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserPermission"
  ADD CONSTRAINT "UserPermission_permissionId_fkey"
  FOREIGN KEY ("permissionId") REFERENCES "Permission"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
