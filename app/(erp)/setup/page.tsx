import { OnboardingWorkspace } from "@/components/onboarding-workspace";
import { BranchOnboardingStatus } from "@prisma/client";
import { requirePermission } from "@/lib/auth";
import {
  BRANCH_SETUP_STEPS,
  collectBranchReadinessBlockers,
  ensureOrganizationSetup,
  getBranchReadinessSnapshot,
  ORGANIZATION_SETUP_STEPS,
} from "@/lib/onboarding";
import { getBranchSetupStepBlocker } from "@/lib/onboarding-readiness";
import { getPrisma } from "@/lib/prisma";

export const instant = false;

const legacyGenericStepBlocker = "This step is not ready yet.";

export default async function SetupPage() {
  const user = await requirePermission("manage_company_settings");
  const prisma = getPrisma();
  await ensureOrganizationSetup(user.organizationId);
  const [organization, branches, organizationSteps, organizationUsers, activeCashSessions] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: user.organizationId },
      select: { name: true, code: true, baseCurrencyCode: true, setupMode: true },
    }),
    prisma.branch.findMany({
      where: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        city: true,
        status: true,
        onboardingStatus: true,
        taxSettings: true,
        operationalConfig: { select: { cashRegisterName: true, paymentMethods: true, invoicePrefix: true } },
        setupSteps: {
          where: { organizationId: user.organizationId },
          select: {
            id: true,
            key: true,
            title: true,
            status: true,
            requiredApproval: true,
            completedAt: true,
            blocker: true,
            assignedUser: { select: { id: true, fullName: true } },
            completedBy: { select: { fullName: true } },
            reviewedBy: { select: { fullName: true } },
          },
        },
      },
    }),
    prisma.setupStep.findMany({
      where: { organizationId: user.organizationId, scopeKey: "organization" },
      select: { id: true, key: true, title: true, status: true, requiredApproval: true, completedAt: true, blocker: true, assignedUser: { select: { id: true, fullName: true } } },
    }),
    prisma.user.findMany({ where: { organizationId: user.organizationId, status: "ACTIVE" }, select: { id: true, fullName: true }, orderBy: { fullName: "asc" } }),
    prisma.cashSession.findMany({
      where: {
        organizationId: user.organizationId,
        status: { in: ["OPEN", "PENDING_APPROVAL"] },
        branch: { organizationId: user.organizationId, ...(!user.scopeAllBranches ? { id: { in: user.branchIds } } : {}) },
      },
      select: { branchId: true, registerName: true },
    }),
  ]);
  const branchStepOrder = new Map<string, number>(BRANCH_SETUP_STEPS.map(({ key }, index): [string, number] => [key, index]));
  const organizationStepOrder = new Map<string, number>(ORGANIZATION_SETUP_STEPS.map(({ key }, index): [string, number] => [key, index]));
  const branchData = await Promise.all(branches.map(async (branch) => {
    const taxSettings = branch.taxSettings;
    const taxRate = typeof taxSettings === "object" && taxSettings !== null && !Array.isArray(taxSettings) &&
      typeof taxSettings.standardRate === "number" ? String(taxSettings.standardRate) : "";
    const paymentMethods = Array.isArray(branch.operationalConfig?.paymentMethods)
      ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
      : [];
    const scopedUsers = await prisma.user.findMany({
      where: { organizationId: user.organizationId, status: "ACTIVE", branches: { some: { branchId: branch.id } } },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    });
    const steps = [...branch.setupSteps].sort((left, right) =>
      (branchStepOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER) -
      (branchStepOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER),
    );
    const needsReadinessSnapshot = branch.onboardingStatus !== BranchOnboardingStatus.ACTIVE ||
      steps.some((step) => step.blocker === legacyGenericStepBlocker);
    const readinessSnapshot = needsReadinessSnapshot
      ? await getBranchReadinessSnapshot(user.organizationId, branch.id)
      : null;
    return {
      id: branch.id,
      name: branch.name,
      code: branch.code,
      city: branch.city,
      status: branch.status,
      onboardingStatus: branch.onboardingStatus,
      cashRegisterName: branch.operationalConfig?.cashRegisterName ?? "",
      cashRegisterActive: activeCashSessions.some((session) => session.branchId === branch.id && session.registerName === (branch.operationalConfig?.cashRegisterName ?? "")),
      paymentMethods,
      invoicePrefix: branch.operationalConfig?.invoicePrefix ?? "",
      taxRate,
      steps: steps.map((step) => {
        let blocker = step.blocker;
        let status = step.status;
        const currentRequirement = readinessSnapshot
          ? getBranchSetupStepBlocker(step.key, readinessSnapshot)
          : undefined;
        if (currentRequirement) {
          blocker = currentRequirement;
          status = "BLOCKED";
        } else if (currentRequirement === null && status === "BLOCKED") {
          blocker = "All requirements appear complete. Select Validate to record this step.";
          status = "PENDING";
        }
        if (blocker === legacyGenericStepBlocker) {
          const reason = currentRequirement;
          blocker = reason === null
            ? "All requirements appear complete. Select Validate to record this step."
            : reason ?? "We couldn't determine the requirements for this step. No changes were made, and branch creation is unaffected.";
          if (reason !== undefined) status = reason ? "BLOCKED" : "PENDING";
        }
        return { ...step, status, blocker, completedAt: step.completedAt?.toISOString() ?? null };
      }),
      blockers: readinessSnapshot && branch.onboardingStatus !== BranchOnboardingStatus.ACTIVE
        ? collectBranchReadinessBlockers(readinessSnapshot)
        : [],
      users: scopedUsers,
    };
  }));
  return (
    <OnboardingWorkspace
      organization={organization}
      organizationSteps={[...organizationSteps]
        .sort((left, right) =>
          (organizationStepOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER) -
          (organizationStepOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER),
        )
        .map((step) => ({ ...step, completedAt: step.completedAt?.toISOString() ?? null }))}
      organizationUsers={organizationUsers}
      branches={branchData}
      canReview={user.roles.includes("Super Administrator") || user.permissions.has("approve_branch_activation")}
      canManagePrices={user.roles.includes("Super Administrator") || user.permissions.has("manage_prices")}
      canManageInventory={user.roles.includes("Super Administrator") || user.permissions.has("adjust_inventory")}
      canManageAccounting={user.roles.includes("Super Administrator") || user.permissions.has("manage_accounting")}
      canManageBranches={user.roles.includes("Super Administrator") || user.permissions.has("manage_branches")}
      canManagePayments={user.roles.includes("Super Administrator") || user.permissions.has("manage_payments")}
    />
  );
}
