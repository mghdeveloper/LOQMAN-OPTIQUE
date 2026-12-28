import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, ["view_orders", "create_sales", "workflow_step_intake"]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const { id } = await params;
  const prisma = getPrisma();
  const order = await prisma.opticalOrder.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      branch: user.workspaceOnly
        ? { id: employee.branchId }
        : user.scopeAllBranches
          ? {}
          : { id: { in: user.branchIds } },
    },
    select: {
      id: true,
      number: true,
      branchId: true,
      saleId: true,
      workflowStages: { select: { assignedEmployeeId: true } },
    },
  });
  if (!order) return mobileApiError("ORDER_NOT_FOUND", "The order was not found in your accessible branches.", 404);
  if (user.workspaceOnly && !order.workflowStages.some((stage) => stage.assignedEmployeeId === employee.id)) {
    return mobileApiError("ORDER_NOT_ASSIGNED", "This order is not assigned to your employee profile.", 403);
  }
  if (!order.saleId) return mobileApiError("INVOICE_NOT_FOUND", "This order does not have an issued invoice.", 404);

  const sale = await prisma.sale.findFirst({
    where: { id: order.saleId, organizationId: user.organizationId, branchId: order.branchId },
    select: {
      id: true,
      number: true,
      currencyCode: true,
      subtotal: true,
      tax: true,
      total: true,
      paidAmount: true,
      balanceAmount: true,
      status: true,
      items: {
        select: {
          id: true,
          productId: true,
          variantId: true,
          descriptionSnapshot: true,
          skuSnapshot: true,
          quantity: true,
          unitPrice: true,
          taxAmount: true,
          isCustomPending: true,
          pendingCategory: true,
          product: { select: { name: true, productType: true, status: true } },
        },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!sale) return mobileApiError("INVOICE_NOT_FOUND", "The order invoice could not be found.", 404);

  return NextResponse.json({
    orderId: order.id,
    orderNumber: order.number,
    invoice: {
      id: sale.id,
      number: sale.number,
      currencyCode: sale.currencyCode,
      subtotal: sale.subtotal.toString(),
      tax: sale.tax.toString(),
      total: sale.total.toString(),
      paidAmount: sale.paidAmount.toString(),
      balanceAmount: sale.balanceAmount.toString(),
      status: sale.status,
      items: sale.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        description: item.descriptionSnapshot,
        sku: item.skuSnapshot,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        taxAmount: item.taxAmount.toString(),
        isPendingCatalogLink: item.pendingCategory === "UNREGISTERED_PRODUCT" && !item.productId,
        pendingCost: item.isCustomPending,
        linkedProduct: item.product ? {
          name: item.product.name,
          productType: item.product.productType,
          active: item.product.status === "ACTIVE",
        } : null,
      })),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
