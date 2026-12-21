"use server";

import { BranchOnboardingStatus, Prisma, SetupStepStatus, UserOnboardingStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { resolveEffectivePermissions } from "@/lib/permission-overrides";
import { getBranchSetupStepBlocker } from "@/lib/onboarding-readiness";
import {
  BRANCH_SETUP_STEPS,
  collectBranchReadinessBlockers,
  ensureOrganizationSetup,
  getBranchReadinessBlockers,
  getBranchReadinessSnapshot,
  ORGANIZATION_SETUP_STEPS,
} from "@/lib/onboarding";

const uuid = z.uuid();
type SetupActor = Awaited<ReturnType<typeof requirePermission>>;

async function branchIsInScope(user: SetupActor, branchId: string) {
  const branch = await getPrisma().branch.findFirst({
    where: {
      id: branchId,
      organizationId: user.organizationId,
      ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
    },
    select: { id: true },
  });
  return Boolean(branch);
}

function refreshSetupViews() {
  revalidatePath("/setup");
  revalidatePath("/dashboard");
  revalidatePath("/branches");
}

export async function saveOrganizationSetupAction(input: { name: string; code: string; baseCurrencyCode: string }) {
  const user = await requirePermission("manage_company_settings");
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    code: z.string().trim().min(2).max(32).transform((value) => value.toUpperCase()),
    baseCurrencyCode: z.string().trim().length(3).transform((value) => value.toUpperCase()),
  }).safeParse(input);
  if (!parsed.success) {
    switch (parsed.error.issues[0]?.path[0]) {
      case "name": return { error: "Enter an organization name between 2 and 120 characters." };
      case "code": return { error: "Enter an organization code between 2 and 32 characters." };
      case "baseCurrencyCode": return { error: "Enter a three-letter base currency code." };
      default: return { error: "Review the company details." };
    }
  }
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.organization.update({
        where: { id: user.organizationId },
        data: { name: parsed.data.name, code: parsed.data.code, baseCurrencyCode: parsed.data.baseCurrencyCode },
      });
      await tx.auditLog.create({
        data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.company_configured", entity: "Organization", entityId: user.organizationId },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "That organization code is already in use." };
    throw error;
  }
  await ensureOrganizationSetup(user.organizationId);
  refreshSetupViews();
  return { success: "Company configuration saved." };
}

export async function saveBranchOperationalConfigAction(input: {
  branchId: string;
  cashRegisterName: string;
  paymentMethods: string[];
  invoicePrefix: string;
  taxRate: string;
}) {
  const user = await requirePermission("manage_branches");
  const parsed = z.object({
    branchId: uuid,
    cashRegisterName: z.string().trim().min(2).max(100),
    paymentMethods: z.array(z.enum(["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"])).min(1).max(4),
    invoicePrefix: z.string().trim().min(2).max(20).transform((value) => value.toUpperCase()),
    taxRate: z.string().regex(/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/),
  }).safeParse(input);
  if (!parsed.success) {
    switch (parsed.error.issues[0]?.path[0]) {
      case "branchId": return { error: "Select a valid branch." };
      case "cashRegisterName": return { error: "Enter a cash register name (at least 2 characters)." };
      case "paymentMethods": return { error: "Select one to four valid payment methods." };
      case "invoicePrefix": return { error: "Enter an invoice prefix between 2 and 20 characters." };
      case "taxRate": return { error: "Enter a valid tax rate from 0 to 100 (up to 2 decimal places)." };
      default: return { error: "Review the branch operating configuration." };
    }
  }
  if (new Set(parsed.data.paymentMethods).size !== parsed.data.paymentMethods.length) return { error: "Choose each payment method only once." };
  const taxRate = Number(parsed.data.taxRate);
  if (!Number.isFinite(taxRate) || taxRate > 100) return { error: "Tax rate must be between 0 and 100." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: { id: parsed.data.branchId, organizationId: user.organizationId, ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}) },
    select: { id: true, onboardingStatus: true },
  });
  if (!branch) return { error: "Branch not found in your organization." };
  if (branch.onboardingStatus === BranchOnboardingStatus.ACTIVE || branch.onboardingStatus === BranchOnboardingStatus.CLOSED) {
    return { error: "Operating configuration cannot be changed for an active or closed branch through onboarding." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.branch.update({
      where: { id: branch.id },
      data: { taxSettings: { enabled: true, standardRate: taxRate } },
    });
    await tx.branchOperationalConfig.upsert({
      where: { branchId: branch.id },
      create: {
        branchId: branch.id,
        cashRegisterName: parsed.data.cashRegisterName,
        paymentMethods: parsed.data.paymentMethods,
        invoicePrefix: parsed.data.invoicePrefix,
        taxConfiguredAt: new Date(),
        updatedById: user.id,
      },
      update: {
        cashRegisterName: parsed.data.cashRegisterName,
        paymentMethods: parsed.data.paymentMethods,
        invoicePrefix: parsed.data.invoicePrefix,
        taxConfiguredAt: new Date(),
        updatedById: user.id,
      },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_cash_and_tax_configured", entity: "Branch", entityId: branch.id, branchId: branch.id, metadata: { paymentMethods: parsed.data.paymentMethods, taxRate } },
    });
    await tx.branch.update({ where: { id: branch.id }, data: { onboardingStatus: BranchOnboardingStatus.SETUP_IN_PROGRESS } });
  });
  await ensureOrganizationSetup(user.organizationId);
  refreshSetupViews();
  return { success: "Cash register, payment methods, invoice numbering and tax settings saved." };
}

async function updateBranchStep(
  branchId: string,
  stepKey: string,
  actorId: string,
  organizationId: string,
  status: SetupStepStatus,
  blocker: string | null,
  review = false,
) {
  const setupId = await ensureOrganizationSetup(organizationId);
  const step = BRANCH_SETUP_STEPS.find((item) => item.key === stepKey);
  if (!step) return;
  const now = status === SetupStepStatus.COMPLETED ? new Date() : null;
  await getPrisma().setupStep.upsert({
    where: { organizationSetupId_scopeKey_key: { organizationSetupId: setupId, scopeKey: branchId, key: stepKey } },
    create: {
      organizationSetupId: setupId,
      organizationId,
      branchId,
      scopeKey: branchId,
      key: step.key,
      title: step.title,
      requiredApproval: step.requiredApproval,
      status,
      blocker,
      completedAt: now,
      completedById: now ? actorId : null,
      reviewedById: review ? actorId : null,
    },
    update: {
      status,
      blocker,
      completedAt: now,
      completedById: now ? actorId : null,
      ...(review ? { reviewedById: actorId } : {}),
    },
  });
}

export async function markBranchPricingApprovedAction(branchId: string) {
  const user = await requirePermission("manage_prices");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const snapshot = await getBranchReadinessSnapshot(user.organizationId, parsed.data);
  if (!snapshot.branchExists || !snapshot.hasProducts) return { error: "Add at least one active product with a positive selling price before approval." };
  await getPrisma().$transaction(async (tx) => {
    await tx.branchOperationalConfig.upsert({
      where: { branchId: parsed.data },
      create: { branchId: parsed.data, pricingApprovedAt: new Date(), updatedById: user.id },
      update: { pricingApprovedAt: new Date(), updatedById: user.id },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_pricing_approved", entity: "Branch", entityId: parsed.data, branchId: parsed.data },
    });
  });
  await updateBranchStep(parsed.data, "pricing", user.id, user.organizationId, SetupStepStatus.COMPLETED, null);
  refreshSetupViews();
  return { success: "Branch pricing approved and recorded." };
}

export async function approveOpeningInventoryAction(branchId: string) {
  const user = await requirePermission("adjust_inventory");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const snapshot = await getBranchReadinessSnapshot(user.organizationId, parsed.data);
  if (!snapshot.branchExists || !snapshot.hasOpeningStock) {
    return { error: "Record positive opening stock or receive goods before approving the opening inventory." };
  }
  await getPrisma().$transaction(async (tx) => {
    await tx.branchOperationalConfig.upsert({
      where: { branchId: parsed.data },
      create: { branchId: parsed.data, openingInventoryApprovedAt: new Date(), updatedById: user.id },
      update: { openingInventoryApprovedAt: new Date(), updatedById: user.id },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.opening_inventory_approved", entity: "Branch", entityId: parsed.data, branchId: parsed.data },
    });
  });
  await updateBranchStep(parsed.data, "opening_inventory", user.id, user.organizationId, SetupStepStatus.COMPLETED, null);
  refreshSetupViews();
  return { success: "Opening inventory approved and audited." };
}

export async function validateBranchAccountingAction(branchId: string) {
  const user = await requirePermission("manage_accounting");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const prisma = getPrisma();
  const [accounts, periods] = await Promise.all([
    prisma.account.count({ where: { organizationId: user.organizationId, isActive: true } }),
    prisma.fiscalPeriod.count({ where: { organizationId: user.organizationId, status: "OPEN" } }),
  ]);
  if (accounts < 2 || periods < 1) return { error: "Create at least two active accounts and an open fiscal period before validating accounting." };
  await prisma.branchOperationalConfig.upsert({
    where: { branchId: parsed.data },
    create: { branchId: parsed.data, accountingConfiguredAt: new Date(), updatedById: user.id },
    update: { accountingConfiguredAt: new Date(), updatedById: user.id },
  });
  await updateBranchStep(parsed.data, "accounting", user.id, user.organizationId, SetupStepStatus.COMPLETED, null);
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_accounting_validated", entity: "Branch", entityId: parsed.data, branchId: parsed.data, metadata: { accountCount: accounts, openFiscalPeriods: periods } },
  });
  refreshSetupViews();
  return { success: "Accounting prerequisites validated and recorded." };
}

export async function validateBranchIntegrationsAction(branchId: string) {
  const user = await requirePermission("manage_company_settings");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const snapshot = await getBranchReadinessSnapshot(user.organizationId, parsed.data);
  const prerequisites = [
    snapshot.hasWarehouse,
    snapshot.hasOpeningStock && snapshot.openingInventoryApproved,
    snapshot.hasAccountingConfiguration,
    snapshot.hasCashRegister,
    snapshot.hasPaymentMethods,
  ];
  if (prerequisites.some((ready) => !ready)) return { error: "Configure a warehouse, approved opening stock, accounting, cash register and payment methods first." };
  const prisma = getPrisma();
  await prisma.branchOperationalConfig.upsert({
    where: { branchId: parsed.data },
    create: { branchId: parsed.data, integrationsValidatedAt: new Date(), updatedById: user.id },
    update: { integrationsValidatedAt: new Date(), updatedById: user.id },
  });
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_integrations_validated", entity: "Branch", entityId: parsed.data, branchId: parsed.data },
  });
  refreshSetupViews();
  return { success: "Inventory and accounting integration prerequisites validated." };
}

export async function runBranchTestSaleSimulationAction(branchId: string) {
  const user = await requirePermission("approve_branch_activation");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: {
      id: parsed.data,
      organizationId: user.organizationId,
      status: { in: ["ACTIVE", "INACTIVE"] },
      onboardingStatus: { in: [BranchOnboardingStatus.DRAFT, BranchOnboardingStatus.SETUP_IN_PROGRESS] },
      ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}),
    },
    select: { id: true, operationalConfig: { select: { paymentMethods: true, invoicePrefix: true } } },
  });
  if (!branch) return { error: "The isolated test can only run for a branch still in setup." };

  const snapshot = await getBranchReadinessSnapshot(user.organizationId, branch.id);
  const unresolvedBlockers = collectBranchReadinessBlockers({ ...snapshot, hasTestSaleValidation: true });
  if (unresolvedBlockers.length) return { error: unresolvedBlockers[0] };

  const balances = await prisma.inventoryBalance.findMany({
    where: {
      branchId: branch.id,
      onHand: { gt: 0 },
      warehouse: { status: "ACTIVE" },
      product: { organizationId: user.organizationId, status: "ACTIVE", inventoryTracked: true, retailPrice: { gt: 0 } },
    },
    select: {
      onHand: true,
      reserved: true,
      product: { select: { sku: true, retailPrice: true, taxRate: true } },
      variant: { select: { sku: true, retailPrice: true } },
    },
    orderBy: { id: "asc" },
    take: 5000,
  });
  const item = balances.find((balance) =>
    balance.onHand > balance.reserved &&
    (balance.variant?.retailPrice ?? balance.product.retailPrice).greaterThan(0),
  );
  if (!item) return { error: "The test needs at least one active, priced product with unreserved stock in an active warehouse." };
  const paymentMethods = Array.isArray(branch.operationalConfig?.paymentMethods)
    ? branch.operationalConfig.paymentMethods.filter((method): method is string => typeof method === "string")
    : [];
  const paymentMethod = paymentMethods[0];
  if (!paymentMethod || !branch.operationalConfig?.invoicePrefix?.trim()) {
    return { error: "Configure an invoice prefix and at least one payment method before running the test." };
  }
  const unitPrice = item.variant?.retailPrice ?? item.product.retailPrice;
  const saleSubtotal = unitPrice.toDecimalPlaces(2);
  const saleTax = saleSubtotal.mul(item.product.taxRate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const saleTotal = saleSubtotal.plus(saleTax).toDecimalPlaces(2);

  await prisma.$transaction(async (tx) => {
    await tx.branchOperationalConfig.upsert({
      where: { branchId: branch.id },
      create: { branchId: branch.id, testSaleValidatedAt: new Date(), updatedById: user.id },
      update: { testSaleValidatedAt: new Date(), updatedById: user.id },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "onboarding.test_sale_simulated",
        entity: "Branch",
        entityId: branch.id,
        branchId: branch.id,
        metadata: {
          mode: "ISOLATED_NO_POST",
          sku: item.variant?.sku ?? item.product.sku,
          quantity: 1,
          paymentMethod,
          subtotal: saleSubtotal.toString(),
          tax: saleTax.toString(),
          total: saleTotal.toString(),
        },
      },
    });
  });
  await updateBranchStep(branch.id, "test_sale", user.id, user.organizationId, SetupStepStatus.COMPLETED, null);
  refreshSetupViews();
  return { success: "Isolated POS test passed. No sale, stock, or financial entries were posted." };
}

export async function completeBranchSetupStepAction(branchId: string, stepKey: string) {
  const user = await requirePermission("manage_company_settings");
  const parsed = z.object({ branchId: uuid, stepKey: z.string().min(2).max(40) }).safeParse({ branchId, stepKey });
  if (!parsed.success) return { error: "Select a valid branch setup step." };
  if (!(await branchIsInScope(user, parsed.data.branchId))) return { error: "Branch not found in your authorized scope." };
  const step = BRANCH_SETUP_STEPS.find((item) => item.key === parsed.data.stepKey);
  if (!step || ["pricing", "opening_inventory", "accounting", "test_sale", "readiness_review", "branch_activation"].includes(step.key)) {
    return { error: "This setup step must be completed through its dedicated approval action." };
  }
  const snapshot = await getBranchReadinessSnapshot(user.organizationId, parsed.data.branchId);
  const blocker = getBranchSetupStepBlocker(step.key, snapshot);
  if (blocker === undefined) {
    return { error: "We couldn't determine the requirements for this step. No changes were made, and branch creation is unaffected." };
  }
  await updateBranchStep(
    parsed.data.branchId,
    step.key,
    user.id,
    user.organizationId,
    blocker ? SetupStepStatus.BLOCKED : SetupStepStatus.COMPLETED,
    blocker,
  );
  if (blocker) return { error: blocker };
  await getPrisma().auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_step_completed", entity: "SetupStep", branchId: parsed.data.branchId, metadata: { key: step.key } },
  });
  refreshSetupViews();
  return { success: `${step.title} validated.` };
}

export async function submitBranchForReviewAction(branchId: string) {
  const user = await requirePermission("manage_company_settings");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const blockers = await getBranchReadinessBlockers(user.organizationId, parsed.data);
  if (blockers.length) {
    await updateBranchStep(parsed.data, "readiness_review", user.id, user.organizationId, SetupStepStatus.BLOCKED, blockers.join(" "));
    return { error: blockers.join(" ") };
  }
  const prisma = getPrisma();
  const changed = await prisma.branch.updateMany({
    where: { id: parsed.data, organizationId: user.organizationId, onboardingStatus: { in: [BranchOnboardingStatus.DRAFT, BranchOnboardingStatus.SETUP_IN_PROGRESS] } },
    data: { onboardingStatus: BranchOnboardingStatus.PENDING_REVIEW },
  });
  if (changed.count !== 1) return { error: "This branch is not ready to be submitted for review." };
  await updateBranchStep(parsed.data, "readiness_review", user.id, user.organizationId, SetupStepStatus.COMPLETED, null);
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_submitted_for_review", entity: "Branch", entityId: parsed.data, branchId: parsed.data },
  });
  refreshSetupViews();
  return { success: "Branch submitted for activation review." };
}

export async function reviewBranchActivationAction(branchId: string, decision: "approve" | "reject") {
  const user = await requirePermission("approve_branch_activation");
  const parsed = z.object({ branchId: uuid, decision: z.enum(["approve", "reject"]) }).safeParse({ branchId, decision });
  if (!parsed.success) return { error: "Choose a branch and review decision." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: { id: parsed.data.branchId, organizationId: user.organizationId, onboardingStatus: BranchOnboardingStatus.PENDING_REVIEW, ...(!user.scopeAllBranches ? { userAccess: { some: { userId: user.id } } } : {}) },
    select: { id: true },
  });
  if (!branch) return { error: "This branch is not awaiting activation review." };
  if (parsed.data.decision === "approve") {
    const blockers = await getBranchReadinessBlockers(user.organizationId, branch.id);
    if (blockers.length) return { error: blockers.join(" ") };
  }
  await prisma.$transaction(async (tx) => {
    const nextStatus = parsed.data.decision === "approve" ? BranchOnboardingStatus.APPROVED : BranchOnboardingStatus.SETUP_IN_PROGRESS;
    await tx.branch.update({ where: { id: branch.id }, data: { onboardingStatus: nextStatus } });
    await tx.setupStep.updateMany({
      where: { organizationId: user.organizationId, branchId: branch.id, key: "readiness_review" },
      data: { status: parsed.data.decision === "approve" ? SetupStepStatus.COMPLETED : SetupStepStatus.BLOCKED, reviewedById: user.id, blocker: parsed.data.decision === "reject" ? "Review returned this branch to setup." : null },
    });
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: `onboarding.branch_${parsed.data.decision}d`, entity: "Branch", entityId: branch.id, branchId: branch.id },
    });
  });
  refreshSetupViews();
  return { success: parsed.data.decision === "approve" ? "Branch approved. Activate it when ready." : "Branch returned to setup." };
}

export async function activateBranchAction(branchId: string) {
  const user = await requirePermission("approve_branch_activation");
  const parsed = uuid.safeParse(branchId);
  if (!parsed.success) return { error: "Select a valid branch." };
  if (!(await branchIsInScope(user, parsed.data))) return { error: "Branch not found in your authorized scope." };
  const blockers = await getBranchReadinessBlockers(user.organizationId, parsed.data);
  if (blockers.length) return { error: blockers.join(" ") };
  const prisma = getPrisma();
  const changed = await prisma.branch.updateMany({
    where: { id: parsed.data, organizationId: user.organizationId, onboardingStatus: BranchOnboardingStatus.APPROVED, status: { not: "SUSPENDED" } },
    data: { onboardingStatus: BranchOnboardingStatus.ACTIVE, status: "ACTIVE" },
  });
  if (changed.count !== 1) return { error: "Only an approved branch can be activated." };
  await prisma.setupStep.updateMany({
    where: { organizationId: user.organizationId, branchId: parsed.data, key: "branch_activation" },
    data: { status: SetupStepStatus.COMPLETED, completedAt: new Date(), completedById: user.id, reviewedById: user.id, blocker: null },
  });
  const remaining = await prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: { not: BranchOnboardingStatus.ACTIVE } } });
  await prisma.organization.update({
    where: { id: user.organizationId },
    data: { setupMode: remaining > 0 },
  });
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.branch_activated", entity: "Branch", entityId: parsed.data, branchId: parsed.data },
  });
  refreshSetupViews();
  return { success: "Branch activated for normal operations." };
}

export async function transitionBranchLifecycleAction(branchId: string, transition: "suspend" | "resume" | "close") {
  const user = await requirePermission("manage_branches");
  const parsed = z.object({ branchId: uuid, transition: z.enum(["suspend", "resume", "close"]) }).safeParse({ branchId, transition });
  if (!parsed.success) return { error: "Choose a valid branch lifecycle action." };
  if (parsed.data.transition === "close") await requirePermission("approve_branch_activation");
  if (!(await branchIsInScope(user, parsed.data.branchId))) return { error: "Branch not found in your authorized scope." };
  const prisma = getPrisma();
  const branch = await prisma.branch.findFirst({
    where: { id: parsed.data.branchId, organizationId: user.organizationId },
    select: { id: true, status: true, onboardingStatus: true },
  });
  if (!branch) return { error: "Branch not found." };
  if (parsed.data.transition === "suspend" && branch.onboardingStatus !== BranchOnboardingStatus.ACTIVE) {
    return { error: "Only an active branch can be suspended." };
  }
  if (parsed.data.transition === "resume" && branch.onboardingStatus !== BranchOnboardingStatus.SUSPENDED) {
    return { error: "Only a suspended branch can resume setup." };
  }
  if (parsed.data.transition === "close" && branch.onboardingStatus === BranchOnboardingStatus.CLOSED) {
    return { error: "This branch is already closed." };
  }
  const openCashSessions = await prisma.cashSession.count({ where: { branchId: branch.id, status: "OPEN" } });
  if (openCashSessions) return { error: "Close the branch cash register before changing its lifecycle." };
  const nextStatus = parsed.data.transition === "suspend"
    ? BranchOnboardingStatus.SUSPENDED
    : parsed.data.transition === "close"
      ? BranchOnboardingStatus.CLOSED
      : BranchOnboardingStatus.SETUP_IN_PROGRESS;
  await prisma.$transaction(async (tx) => {
    await tx.branch.update({
      where: { id: branch.id },
      data: {
        onboardingStatus: nextStatus,
        status: parsed.data.transition === "suspend" ? "SUSPENDED" : "INACTIVE",
      },
    });
    if (parsed.data.transition === "resume") {
      await tx.setupStep.updateMany({
        where: { organizationId: user.organizationId, branchId: branch.id, key: "readiness_review" },
        data: { status: SetupStepStatus.PENDING, completedAt: null, completedById: null, reviewedById: null, blocker: null },
      });
    }
    await tx.auditLog.create({
      data: { organizationId: user.organizationId, actorId: user.id, action: `onboarding.branch_${parsed.data.transition}d`, entity: "Branch", entityId: branch.id, branchId: branch.id },
    });
  });
  await prisma.organization.update({
    where: { id: user.organizationId },
    data: { setupMode: true },
  });
  refreshSetupViews();
  return { success: parsed.data.transition === "close" ? "Branch closed; historical records remain available." : parsed.data.transition === "suspend" ? "Branch suspended and normal operations blocked." : "Branch returned to setup and must pass readiness review again." };
}

export async function completeSetupStepAction(stepKey: string) {
  const user = await requirePermission("manage_company_settings");
  const step = ORGANIZATION_SETUP_STEPS.find((item) => item.key === stepKey);
  if (!step) return { error: "Choose a valid setup step." };
  if (step.requiredApproval) await requirePermission("approve_branch_activation");
  const prisma = getPrisma();
  const [organization, branches, warehouses, suppliers, products, activeUsers, accounts, periods, activeBranches] = await Promise.all([
    prisma.organization.findUnique({ where: { id: user.organizationId }, select: { name: true, code: true, baseCurrencyCode: true } }),
    prisma.branch.count({ where: { organizationId: user.organizationId } }),
    prisma.warehouse.count({ where: { branch: { organizationId: user.organizationId } } }),
    prisma.supplier.count({ where: { organizationId: user.organizationId, status: "ACTIVE" } }),
    prisma.product.count({ where: { organizationId: user.organizationId, status: "ACTIVE" } }),
    prisma.user.count({ where: { organizationId: user.organizationId, status: "ACTIVE" } }),
    prisma.account.count({ where: { organizationId: user.organizationId, isActive: true } }),
    prisma.fiscalPeriod.count({ where: { organizationId: user.organizationId, status: "OPEN" } }),
    prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: BranchOnboardingStatus.ACTIVE } }),
  ]);
  let blocker: string | null = null;
  if (stepKey === "company" && (!organization?.name.trim() || !organization.code.trim() || !organization.baseCurrencyCode.trim())) blocker = "Complete the organization name, code and base currency.";
  if (stepKey === "branches" && branches < 1) blocker = "Create at least one branch.";
  if (stepKey === "warehouses" && warehouses < 1) blocker = "Create at least one branch warehouse.";
  if (stepKey === "management_users" && activeUsers < 1) blocker = "Activate an administrator or management user.";
  if (stepKey === "suppliers" && suppliers < 1) blocker = "Register at least one active supplier.";
  if (stepKey === "catalog" && products < 1) blocker = "Create at least one active optical product.";
  if (stepKey === "pricing") {
    const configured = await prisma.branchOperationalConfig.count({ where: { branch: { organizationId: user.organizationId }, pricingApprovedAt: { not: null } } });
    if (!configured) blocker = "Approve prices for at least one branch.";
  }
  if (stepKey === "opening_inventory") {
    const configured = await prisma.branchOperationalConfig.count({ where: { branch: { organizationId: user.organizationId }, openingInventoryApprovedAt: { not: null } } });
    if (!configured) blocker = "Approve opening inventory for at least one branch.";
  }
  if (stepKey === "cash_configuration") {
    const configured = await prisma.branchOperationalConfig.count({ where: { branch: { organizationId: user.organizationId }, cashRegisterName: { not: null }, invoicePrefix: { not: null }, taxConfiguredAt: { not: null } } });
    if (!configured) blocker = "Configure a branch cash register, tax settings and invoice numbering.";
  }
  if (stepKey === "accounting" && (accounts < 2 || periods < 1)) blocker = "Create at least two active accounts and an open fiscal period.";
  if (stepKey === "access_control") {
    const cashierRole = await prisma.role.findFirst({
      where: { organizationId: user.organizationId, name: "Cashier", permissions: { some: { permission: { code: "create_sales" } } } },
      select: { id: true },
    });
    if (!cashierRole) blocker = "Ensure the Cashier role has POS-only permissions.";
  }
  if (stepKey === "readiness_review") {
    const readyBranches = await prisma.branch.count({
      where: { organizationId: user.organizationId, onboardingStatus: { in: [BranchOnboardingStatus.PENDING_REVIEW, BranchOnboardingStatus.APPROVED, BranchOnboardingStatus.ACTIVE] } },
    });
    if (!readyBranches) blocker = "Submit a branch with all readiness prerequisites for review.";
  }
  if (stepKey === "branch_activation" && activeBranches < 1) blocker = "Approve and activate at least one ready branch.";

  const setupId = await ensureOrganizationSetup(user.organizationId);
  const status = blocker ? SetupStepStatus.BLOCKED : SetupStepStatus.COMPLETED;
  await prisma.setupStep.upsert({
    where: { organizationSetupId_scopeKey_key: { organizationSetupId: setupId, scopeKey: "organization", key: step.key } },
    create: {
      organizationSetupId: setupId,
      organizationId: user.organizationId,
      scopeKey: "organization",
      key: step.key,
      title: step.title,
      requiredApproval: step.requiredApproval,
      status,
      blocker,
      completedAt: blocker ? null : new Date(),
      completedById: blocker ? null : user.id,
      reviewedById: blocker || !step.requiredApproval ? null : user.id,
    },
    update: {
      status,
      blocker,
      completedAt: blocker ? null : new Date(),
      completedById: blocker ? null : user.id,
      reviewedById: blocker || !step.requiredApproval ? null : user.id,
    },
  });
  if (!blocker && stepKey === "branch_activation") {
    const unfinishedBranches = await prisma.branch.count({ where: { organizationId: user.organizationId, onboardingStatus: { notIn: [BranchOnboardingStatus.ACTIVE, BranchOnboardingStatus.CLOSED] } } });
    if (unfinishedBranches === 0) await prisma.organization.update({ where: { id: user.organizationId }, data: { setupMode: false } });
  }
  await prisma.auditLog.create({
    data: { organizationId: user.organizationId, actorId: user.id, action: blocker ? "onboarding.step_blocked" : "onboarding.step_completed", entity: "SetupStep", metadata: { key: stepKey, blocker } },
  });
  refreshSetupViews();
  return blocker ? { error: blocker } : { success: `${step.title} validated.` };
}

export async function assignSetupStepAction(stepId: string, assignedUserId: string) {
  const user = await requirePermission("manage_company_settings");
  const parsed = z.object({ stepId: uuid, assignedUserId: z.union([uuid, z.literal("")]) }).safeParse({ stepId, assignedUserId });
  if (!parsed.success) return { error: "Select a valid setup step and responsible user." };
  const prisma = getPrisma();
  const step = await prisma.setupStep.findFirst({ where: { id: parsed.data.stepId, organizationId: user.organizationId }, select: { id: true, branchId: true } });
  if (!step) return { error: "Setup step not found." };
  if (step.branchId && !(await branchIsInScope(user, step.branchId))) return { error: "Setup step not found in your authorized scope." };
  if (parsed.data.assignedUserId) {
    const assignee = await prisma.user.findFirst({
      where: { id: parsed.data.assignedUserId, organizationId: user.organizationId, status: "ACTIVE", ...(step.branchId ? { branches: { some: { branchId: step.branchId } } } : {}) },
      select: { id: true },
    });
    if (!assignee) return { error: "The responsible user must be active and have access to this branch." };
  }
  await prisma.setupStep.update({ where: { id: step.id }, data: { assignedUserId: parsed.data.assignedUserId || null } });
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "onboarding.step_assigned", entity: "SetupStep", entityId: step.id, branchId: step.branchId, metadata: { assignedUserId: parsed.data.assignedUserId || null } } });
  refreshSetupViews();
  return { success: "Setup responsibility updated." };
}

export async function transitionUserAccessAction(userId: string, transition: "suspend" | "deactivate" | "reactivate") {
  const actor = await requirePermission("manage_roles");
  const parsed = z.object({ userId: uuid, transition: z.enum(["suspend", "deactivate", "reactivate"]) }).safeParse({ userId, transition });
  if (!parsed.success) return { error: "Choose a valid user access action." };
  if (parsed.data.userId === actor.id) return { error: "You cannot suspend or deactivate your own account." };
  const prisma = getPrisma();
  const target = await prisma.user.findFirst({
    where: {
      id: parsed.data.userId,
      organizationId: actor.organizationId,
      ...(!actor.scopeAllBranches ? { branches: { some: { branchId: { in: actor.branchIds } } } } : {}),
    },
    include: {
      branches: { select: { branchId: true } },
      roles: { include: { role: { select: { name: true, permissions: { select: { permission: { select: { code: true } } } } } } } },
      permissionOverrides: { include: { permission: { select: { code: true } } } },
    },
  });
  if (!target) return { error: "User not found in your authorized organization and branch scope." };
  if (!actor.scopeAllBranches && target.branches.some(({ branchId }) => !actor.branchIds.includes(branchId))) {
    return { error: "This account also has access outside your branch scope and must be managed by a group-wide administrator." };
  }
  if (target.roles.some(({ role }) => role.name === "Super Administrator") && !actor.roles.includes("Super Administrator")) {
    return { error: "Only a Super Administrator may change another Super Administrator's access." };
  }
  if (parsed.data.transition === "reactivate" &&
      target.onboardingStatus !== UserOnboardingStatus.SUSPENDED &&
      target.onboardingStatus !== UserOnboardingStatus.DEACTIVATED) {
    return { error: "Only a suspended or deactivated, previously activated user can be reactivated." };
  }
  if (parsed.data.transition !== "reactivate" && target.status !== "ACTIVE") {
    return { error: "Only an active user can be suspended or deactivated." };
  }
  if (parsed.data.transition !== "reactivate" && target.status === "ACTIVE") {
    const targetIsAdmin = resolveEffectivePermissions(
      target.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code)),
      target.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
    ).has("manage_roles");
    if (targetIsAdmin) {
      const activeUsers = await prisma.user.findMany({
        where: { organizationId: actor.organizationId, status: "ACTIVE" },
        include: {
          roles: { include: { role: { include: { permissions: { include: { permission: { select: { code: true } } } } } } } },
          permissionOverrides: { include: { permission: { select: { code: true } } } },
        },
      });
      const activeAdmins = activeUsers.filter((activeUser) => resolveEffectivePermissions(
        activeUser.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code)),
        activeUser.permissionOverrides.map(({ granted, permission }) => ({ granted, code: permission.code })),
      ).has("manage_roles")).length;
      if (activeAdmins <= 1) return { error: "Keep at least one active role administrator for this organization." };
    }
  }

  const status = parsed.data.transition === "suspend" ? "SUSPENDED" : parsed.data.transition === "deactivate" ? "INACTIVE" : "ACTIVE";
  const onboardingStatus = parsed.data.transition === "suspend"
    ? UserOnboardingStatus.SUSPENDED
    : parsed.data.transition === "deactivate"
      ? UserOnboardingStatus.DEACTIVATED
      : UserOnboardingStatus.ACTIVE;
  const auditAction = parsed.data.transition === "suspend" ? "suspended" : parsed.data.transition === "deactivate" ? "deactivated" : "reactivated";
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { status, onboardingStatus } });
    await tx.employee.updateMany({
      where: { userId: target.id },
      data: { status: parsed.data.transition === "reactivate" ? "ACTIVE" : status },
    });
    if (parsed.data.transition !== "reactivate") {
      await tx.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await tx.auditLog.create({
      data: {
        organizationId: actor.organizationId,
        actorId: actor.id,
        action: `user.${auditAction}`,
        entity: "User",
        entityId: target.id,
        metadata: { onboardingStatus },
      },
    });
  });
  revalidatePath("/users");
  revalidatePath("/dashboard");
  return { success: `${target.fullName} is now ${onboardingStatus.toLowerCase().replaceAll("_", " ")}.` };
}
