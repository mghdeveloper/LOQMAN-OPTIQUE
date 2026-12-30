import "server-only";

import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { BranchReadinessSnapshot, cashierPermissionsAreRestricted, collectBranchReadinessBlockers, isBranchOperational } from "@/lib/onboarding-readiness";

export { cashierPermissionsAreRestricted, collectBranchReadinessBlockers, isBranchOperational } from "@/lib/onboarding-readiness";

export const ORGANIZATION_SETUP_STEPS = [
  { key: "company", title: "Company and group configuration", requiredApproval: false },
  { key: "branches", title: "Branch creation", requiredApproval: false },
  { key: "warehouses", title: "Warehouse and inventory locations", requiredApproval: false },
  { key: "management_users", title: "Initial administrator and management users", requiredApproval: false },
  { key: "suppliers", title: "Supplier registration", requiredApproval: false },
  { key: "catalog", title: "Optical product catalog", requiredApproval: false },
  { key: "pricing", title: "Costing and pricing policy", requiredApproval: true },
  { key: "opening_inventory", title: "Opening inventory or goods receipt", requiredApproval: true },
  { key: "cash_configuration", title: "Cash register and payment methods", requiredApproval: false },
  { key: "accounting", title: "Accounting and opening balances", requiredApproval: true },
  { key: "access_control", title: "Roles, users and branch permissions", requiredApproval: true },
  { key: "readiness_review", title: "Operational readiness review", requiredApproval: true },
  { key: "branch_activation", title: "Branch activation", requiredApproval: true },
] as const;

export const BRANCH_SETUP_STEPS = [
  { key: "branch_created", title: "Branch profile and approval", requiredApproval: false },
  { key: "warehouse", title: "Branch warehouse", requiredApproval: false },
  { key: "management_users", title: "Branch manager and active cashier", requiredApproval: false },
  { key: "suppliers", title: "Supplier availability", requiredApproval: false },
  { key: "catalog", title: "Products and selling prices", requiredApproval: false },
  { key: "pricing", title: "Approved branch pricing", requiredApproval: true },
  { key: "opening_inventory", title: "Opening inventory or valid receipts", requiredApproval: true },
  { key: "cash_configuration", title: "Cash register, payments and tax", requiredApproval: false },
  { key: "accounting", title: "Branch accounting configuration", requiredApproval: true },
  { key: "access_control", title: "Branch-scoped user permissions", requiredApproval: true },
  { key: "test_sale", title: "POS and inventory integration test", requiredApproval: true },
  { key: "readiness_review", title: "Operational readiness review", requiredApproval: true },
  { key: "branch_activation", title: "Branch activation", requiredApproval: true },
] as const;

export async function ensureOrganizationSetup(organizationId: string) {
  const prisma = getPrisma();
  const setup = await prisma.organizationSetup.upsert({
    where: { organizationId },
    create: { organizationId },
    update: {},
    select: { id: true },
  });
  const branches = await prisma.branch.findMany({
    where: { organizationId },
    select: { id: true },
  });
  const steps = [
    ...ORGANIZATION_SETUP_STEPS.map((step) => ({ ...step, branchId: null, scopeKey: "organization" })),
    ...branches.flatMap((branch) => BRANCH_SETUP_STEPS.map((step) => ({ ...step, branchId: branch.id, scopeKey: branch.id }))),
  ];
  await prisma.setupStep.createMany({
    data: steps.map((step) => ({
      organizationSetupId: setup.id,
      organizationId,
      branchId: step.branchId,
      scopeKey: step.scopeKey,
      key: step.key,
      title: step.title,
      requiredApproval: step.requiredApproval,
    })),
    skipDuplicates: true,
  });
  return setup.id;
}

export async function getBranchReadinessSnapshot(organizationId: string, branchId: string): Promise<BranchReadinessSnapshot> {
  const prisma = getPrisma();
  const [branch, warehouses, suppliers, products, inventory, config, accounts, periods, users] = await Promise.all([
    prisma.branch.findFirst({
      where: { id: branchId, organizationId },
      select: {
        address: true,
        managerId: true,
        singleStaffManagerCashier: true,
        manager: { select: { userId: true, status: true, user: { select: { status: true } } } },
        taxSettings: true,
      },
    }),
    prisma.warehouse.count({ where: { branchId, status: "ACTIVE" } }),
    prisma.supplier.count({ where: { organizationId, status: "ACTIVE" } }),
    prisma.product.count({ where: { organizationId, status: "ACTIVE", retailPrice: { gt: 0 } } }),
    prisma.inventoryBalance.aggregate({ where: { branchId, onHand: { gt: 0 } }, _sum: { onHand: true } }),
    prisma.branchOperationalConfig.findUnique({ where: { branchId } }),
    prisma.account.count({ where: { organizationId, isActive: true } }),
    prisma.fiscalPeriod.count({ where: { organizationId, status: "OPEN" } }),
    prisma.user.findMany({
      where: { organizationId, status: "ACTIVE", branches: { some: { branchId } } },
      select: {
        id: true,
        roles: {
          select: {
            role: {
              select: {
                name: true,
                permissions: { select: { permission: { select: { code: true } } } },
              },
            },
          },
        },
      },
    }),
  ]);
  const singleStaffManagerCashier = Boolean(branch?.singleStaffManagerCashier);
  const manager = branch?.manager;
  const activeCashier = users.some((account) => {
    const permissionCodes = account.roles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.code));
    if (singleStaffManagerCashier && manager?.userId && account.id === manager.userId) {
      return permissionCodes.includes("create_sales");
    }
    const cashierRoleCanSell = account.roles.some(({ role }) =>
      role.name === "Cashier" && role.permissions.some(({ permission }) => permission.code === "create_sales"),
    );
    return cashierRoleCanSell && cashierPermissionsAreRestricted(permissionCodes);
  });
  const taxSettings = branch?.taxSettings;
  const taxConfigured = typeof taxSettings === "object" && taxSettings !== null && !Array.isArray(taxSettings);
  const paymentMethods = config?.paymentMethods;
  return {
    branchExists: Boolean(branch),
    hasAddress: Boolean(branch?.address?.trim()),
    hasWarehouse: warehouses > 0,
    hasManager: Boolean(branch?.managerId),
    hasActiveManager: manager?.status === "ACTIVE" && manager.user?.status === "ACTIVE",
    hasSupplier: suppliers > 0,
    hasProducts: products > 0,
    pricingApproved: Boolean(config?.pricingApprovedAt),
    hasOpeningStock: Number(inventory._sum.onHand ?? 0) > 0,
    openingInventoryApproved: Boolean(config?.openingInventoryApprovedAt),
    hasCashRegister: Boolean(config?.cashRegisterName?.trim()),
    hasPaymentMethods: Array.isArray(paymentMethods) && paymentMethods.length > 0,
    hasInvoiceConfiguration: Boolean(config?.invoicePrefix?.trim()),
    hasTaxConfiguration: taxConfigured && Boolean(config?.taxConfiguredAt),
    hasAccountingConfiguration: Boolean(config?.accountingConfiguredAt) && accounts >= 2 && periods > 0,
    hasActiveCashier: activeCashier,
    singleStaffManagerCashier,
    hasIntegrationValidation: Boolean(config?.integrationsValidatedAt),
    hasTestSaleValidation: Boolean(config?.testSaleValidatedAt),
  };
}

export async function getBranchReadinessBlockers(organizationId: string, branchId: string) {
  return collectBranchReadinessBlockers(await getBranchReadinessSnapshot(organizationId, branchId));
}

export async function assertBranchOperational(organizationId: string, branchId: string) {
  const branch = await getPrisma().branch.findFirst({
    where: { id: branchId, organizationId },
    select: { status: true, onboardingStatus: true, name: true },
  });
  if (!branch || !isBranchOperational(branch.status, branch.onboardingStatus)) {
    throw new Error("This branch is not active for normal operations. Complete branch onboarding and activation first.");
  }
  return branch;
}

export type SetupStepRecord = {
  id: string;
  key: string;
  title: string;
  status: string;
  requiredApproval: boolean;
  completedAt: Date | null;
  blocker: string | null;
  assignedUser: { fullName: string } | null;
  completedBy: { fullName: string } | null;
  reviewedBy: { fullName: string } | null;
};

export const setupDecimal = (value: string) => new Prisma.Decimal(value);
