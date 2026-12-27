import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";
import { summarizeSaleableBatchStock } from "@/lib/inventory-batches";

export async function GET() {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["create_sales", "workflow_step_intake", "view_products"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const prisma = getPrisma();
  const canViewProductCosts = user.roles.includes("Super Administrator")
    || user.permissions.has("view_purchasing")
    || user.permissions.has("manage_accounting");
  const canManageTransfers = user.roles.includes("Super Administrator") || user.permissions.has("manage_optical_workflow");
  const [organization, products, bankAccounts, templates, mainHub, transferBranches] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { baseCurrencyCode: true },
    }),
    prisma.product.findMany({
      where: {
        organizationId: user.organizationId,
        status: "ACTIVE",
        NOT: {
          OR: [
            { productType: "OPHTHALMIC_LENS", lensSourcingType: "CUSTOM_MADE" },
            { productType: { in: ["OPTICAL_FRAME", "SUNGLASSES"] }, inventoryTracked: false },
          ],
        },
      },
      select: {
        id: true,
        sku: true,
        name: true,
        retailPrice: true,
        purchaseCost: true,
        taxRate: true,
        productType: true,
        lensSourcingType: true,
        inventoryTracked: true,
        inventory: {
          where: { branchId: employee.branchId, warehouse: { status: "ACTIVE" } },
          select: {
            onHand: true,
            reserved: true,
            variantId: true,
            batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
          },
        },
        variants: {
          where: { status: "ACTIVE" },
          select: {
            id: true,
            sku: true,
            color: true,
            size: true,
            retailPrice: true,
            purchaseCost: true,
            inventory: {
              where: { branchId: employee.branchId, warehouse: { status: "ACTIVE" } },
              select: {
                onHand: true,
                reserved: true,
                batches: { where: { status: "ACTIVE", quantityRemaining: { gt: 0 } }, select: { expiryDate: true, quantityRemaining: true } },
              },
            },
          },
          orderBy: { sku: "asc" },
        },
      },
      orderBy: { name: "asc" },
      take: 500,
    }),
    prisma.bankAccount.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        OR: [{ branchId: null }, { branchId: employee.branchId }],
      },
      select: { id: true, name: true, accountLastFour: true, currencyCode: true, branchId: true },
      orderBy: { name: "asc" },
    }),
    prisma.opticalWorkflowTemplate.findMany({
      where: {
        organizationId: user.organizationId,
        isActive: true,
        OR: [{ branchId: employee.branchId }, { branchId: null }],
      },
      select: { id: true, name: true, description: true, revision: true, isDefault: true, workflowMode: true },
      orderBy: [{ branchId: "desc" }, { name: "asc" }],
    }),
    prisma.branch.findFirst({
      where: { organizationId: user.organizationId, status: "ACTIVE", isMainHub: true },
      select: {
        id: true,
        name: true,
        employees: {
          where: { status: "ACTIVE" },
          select: { id: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } },
          orderBy: { employeeNumber: "asc" },
        },
      },
    }),
    canManageTransfers
      ? prisma.branch.findMany({
          where: { organizationId: user.organizationId, status: "ACTIVE" },
          select: { id: true, name: true, isMainHub: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    branch: {
      id: employee.branch.id,
      name: employee.branch.name,
      isMainHub: employee.branch.isMainHub,
      paymentMethods: Array.isArray(employee.branch.operationalConfig?.paymentMethods) && employee.branch.operationalConfig.paymentMethods.length
        ? employee.branch.operationalConfig.paymentMethods
        : ["CASH", "CARD", "BANK_TRANSFER", "DIGITAL"],
    },
    employee: { id: employee.id, name: employee.fullName ?? user.fullName },
    baseCurrencyCode: organization?.baseCurrencyCode ?? "MAD",
    canOverridePrices: user.roles.includes("Super Administrator") || user.permissions.has("workflow_manual_price_override") || user.permissions.has("manage_prices"),
    products: products.map((product) => ({
      id: product.id,
      sku: product.sku,
      name: product.name,
      price: product.retailPrice.toString(),
      taxRate: product.taxRate.toString(),
      productType: product.productType,
      lensSourcingType: product.lensSourcingType,
      inventoryTracked: product.inventoryTracked,
      ...(canViewProductCosts ? { purchaseCost: product.purchaseCost.toString() } : {}),
      inventory: product.inventory.map((balance) => ({
        branchId: employee.branchId,
        variantId: balance.variantId,
        availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
      })),
      variants: product.variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        color: variant.color,
        size: variant.size,
        price: variant.retailPrice?.toString() ?? null,
        ...(canViewProductCosts ? { purchaseCost: variant.purchaseCost?.toString() ?? null } : {}),
        inventory: variant.inventory.map((balance) => ({
          branchId: employee.branchId,
          availableQuantity: summarizeSaleableBatchStock(balance, balance.batches).availableQuantity,
        })),
      })),
    })),
    bankAccounts,
    workflowTemplates: templates,
    mainHub: mainHub ? {
      id: mainHub.id,
      name: mainHub.name,
      employees: mainHub.employees.map((hubEmployee) => ({
        id: hubEmployee.id,
        name: hubEmployee.fullName ?? hubEmployee.user?.fullName ?? hubEmployee.employeeNumber,
      })),
    } : null,
    transferBranches,
  }, { headers: { "Cache-Control": "no-store" } });
}
