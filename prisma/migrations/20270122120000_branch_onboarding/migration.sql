-- CreateEnum for onboarding lifecycle states
CREATE TYPE "BranchOnboardingStatus" AS ENUM ('DRAFT', 'SETUP_IN_PROGRESS', 'PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SetupStepStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "UserOnboardingStatus" AS ENUM ('INVITED', 'PENDING_ACCEPTANCE', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED');

-- AlterTable
ALTER TABLE "Branch" ADD COLUMN     "onboardingStatus" "BranchOnboardingStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "setupMode" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "onboardingStatus" "UserOnboardingStatus" NOT NULL DEFAULT 'ACTIVE';

-- Preserve operational access for existing branches and accurately classify existing users.
UPDATE "Branch"
SET "onboardingStatus" = CASE
    WHEN "status" = 'ACTIVE' THEN 'ACTIVE'::"BranchOnboardingStatus"
    WHEN "status" = 'SUSPENDED' THEN 'SUSPENDED'::"BranchOnboardingStatus"
    WHEN "status" = 'DELETED' THEN 'CLOSED'::"BranchOnboardingStatus"
    ELSE 'DRAFT'::"BranchOnboardingStatus"
END;

UPDATE "User"
SET "onboardingStatus" = CASE
    WHEN "status" = 'ACTIVE' THEN 'ACTIVE'::"UserOnboardingStatus"
    WHEN "status" = 'SUSPENDED' THEN 'SUSPENDED'::"UserOnboardingStatus"
    WHEN "activationTokenHash" IS NOT NULL THEN 'PENDING_ACCEPTANCE'::"UserOnboardingStatus"
    ELSE 'DEACTIVATED'::"UserOnboardingStatus"
END;

-- CreateTable
CREATE TABLE "OrganizationSetup" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationSetup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SetupStep" (
    "id" UUID NOT NULL,
    "organizationSetupId" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "branchId" UUID,
    "scopeKey" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "SetupStepStatus" NOT NULL DEFAULT 'PENDING',
    "requiredApproval" BOOLEAN NOT NULL DEFAULT false,
    "assignedUserId" UUID,
    "completedById" UUID,
    "reviewedById" UUID,
    "completedAt" TIMESTAMP(3),
    "blocker" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SetupStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BranchOperationalConfig" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "cashRegisterName" TEXT,
    "paymentMethods" JSONB,
    "invoicePrefix" TEXT,
    "taxConfiguredAt" TIMESTAMP(3),
    "pricingApprovedAt" TIMESTAMP(3),
    "openingInventoryApprovedAt" TIMESTAMP(3),
    "accountingConfiguredAt" TIMESTAMP(3),
    "testSaleValidatedAt" TIMESTAMP(3),
    "integrationsValidatedAt" TIMESTAMP(3),
    "updatedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BranchOperationalConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationSetup_organizationId_key" ON "OrganizationSetup"("organizationId");

-- CreateIndex
CREATE INDEX "SetupStep_organizationId_branchId_status_idx" ON "SetupStep"("organizationId", "branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SetupStep_organizationSetupId_scopeKey_key_key" ON "SetupStep"("organizationSetupId", "scopeKey", "key");

-- CreateIndex
CREATE UNIQUE INDEX "BranchOperationalConfig_branchId_key" ON "BranchOperationalConfig"("branchId");

-- CreateIndex
CREATE INDEX "BranchOperationalConfig_updatedById_idx" ON "BranchOperationalConfig"("updatedById");

-- AddForeignKey
ALTER TABLE "OrganizationSetup" ADD CONSTRAINT "OrganizationSetup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_organizationSetupId_fkey" FOREIGN KEY ("organizationSetupId") REFERENCES "OrganizationSetup"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetupStep" ADD CONSTRAINT "SetupStep_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BranchOperationalConfig" ADD CONSTRAINT "BranchOperationalConfig_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BranchOperationalConfig" ADD CONSTRAINT "BranchOperationalConfig_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Permission" ("id", "code", "description") VALUES
    (gen_random_uuid(), 'view_all_branches', 'View and operate across all organization branches'),
    (gen_random_uuid(), 'invite_users', 'Invite and activate organization users'),
    (gen_random_uuid(), 'approve_branch_activation', 'Review and activate branches after readiness validation'),
    (gen_random_uuid(), 'create_purchase_orders', 'Create supplier purchase orders'),
    (gen_random_uuid(), 'receive_goods', 'Receive and record supplier goods'),
    (gen_random_uuid(), 'adjust_inventory', 'Record controlled stock adjustments'),
    (gen_random_uuid(), 'manage_prices', 'Set and approve product selling prices'),
    (gen_random_uuid(), 'customer_refunds', 'Authorize customer refunds')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON (
    (p."code" = 'view_all_branches' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator', 'Global Operations Manager'))
    OR (p."code" IN ('invite_users', 'approve_branch_activation') AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator'))
    OR (p."code" = 'create_purchase_orders' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator', 'Purchasing Manager'))
    OR (p."code" = 'receive_goods' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator', 'Branch Manager', 'Purchasing Manager', 'Inventory Manager'))
    OR (p."code" = 'adjust_inventory' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator', 'Branch Manager', 'Inventory Manager', 'Warehouse Employee'))
    OR (p."code" = 'manage_prices' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator'))
    OR (p."code" = 'customer_refunds' AND r."name" IN ('Super Administrator', 'Group Administrator', 'Company Administrator'))
)
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
