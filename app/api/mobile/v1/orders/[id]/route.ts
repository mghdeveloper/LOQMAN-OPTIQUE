import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError, mobilePermissionError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";
import { canUserWorkCrossBranchAtHub } from "@/lib/optical-workflow-permissions";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  const permissionError = mobilePermissionError(user, [
    "view_orders",
    "view_optical_workflow",
    "manage_optical_workflow",
    "create_sales",
    ...WORKFLOW_STEP_PERMISSIONS,
  ]);
  if (permissionError) return permissionError;
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);
  const { id } = await params;
  const prisma = getPrisma();
  const canCrossBranch = canUserWorkCrossBranchAtHub({
    isMainHubEmployee: employee.branch.isMainHub,
    permissions: user.permissions,
    roles: user.roles,
  });
  const order = await prisma.opticalOrder.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
      branch: user.workspaceOnly
        ? { id: employee.branchId }
        : user.scopeAllBranches || canCrossBranch
          ? {}
          : { id: { in: user.branchIds } },
    },
    select: {
      id: true,
      number: true,
      status: true,
      total: true,
      deposit: true,
      paidAmount: true,
      expectedAt: true,
      deliveredAt: true,
      notes: true,
      paperworkInvoiceReference: true,
      isSuspended: true,
      suspensionReason: true,
      warrantyIncluded: true,
      warrantyDetails: true,
      warrantyExpiresAt: true,
      prescriptionSnapshot: true,
      lensOrderDetails: true,
      createdAt: true,
      updatedAt: true,
      customer: { select: { id: true, customerNumber: true, fullName: true, phone: true, email: true } },
      branch: { select: { id: true, name: true } },
      assignedEmployee: { select: { id: true, fullName: true, employeeNumber: true } },
      items: {
        select: {
          id: true,
          productId: true,
          variantId: true,
          description: true,
          quantity: true,
          unitPrice: true,
          catalogUnitPrice: true,
          isManualPrice: true,
        },
      },
      workflowStages: {
        orderBy: { sequence: "asc" },
        select: {
          id: true,
          code: true,
          label: true,
          sequence: true,
          status: true,
          required: true,
          dueAt: true,
          startedAt: true,
          completedAt: true,
          assignedEmployeeId: true,
          assignedDepartment: true,
          instructionsSnapshot: true,
          checklistSnapshot: true,
          checklistResults: true,
          dependencyEvaluation: true,
          events: {
            orderBy: { createdAt: "desc" },
            take: 10,
            select: { id: true, action: true, notes: true, actorNameSnapshot: true, createdAt: true },
          },
        },
      },
      operationalIssues: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          issueNumber: true,
          category: true,
          subcategory: true,
          severity: true,
          status: true,
          description: true,
          dueAt: true,
          blockScope: true,
          stageId: true,
          rootCause: true,
          correctiveAction: true,
          resolutionNotes: true,
          createdAt: true,
          reporter: { select: { fullName: true } },
          assignedEmployee: { select: { id: true, fullName: true } },
        },
      },
      labJobs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, number: true, status: true, dueDate: true, trackingNumber: true, lensSpecifications: true, qualityCheck: true },
      },
      branchTransfers: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          sourceBranchId: true,
          destinationBranchId: true,
          dispatchReference: true,
          requestedAt: true,
          dispatchedAt: true,
          receivedAt: true,
          sourceBranch: { select: { name: true } },
          destinationBranch: { select: { name: true } },
        },
      },
    },
  });

  if (!order) return mobileApiError("ORDER_NOT_FOUND", "The order was not found in your accessible branches.", 404);
  if (user.workspaceOnly && !order.workflowStages.some((stage) => stage.assignedEmployeeId === employee.id)) {
    return mobileApiError("ORDER_NOT_ASSIGNED", "This order is not assigned to your employee profile.", 403);
  }

  const canViewPrescriptions = user.permissions.has("view_prescriptions")
    || user.permissions.has("workflow_step_forward_lens_specs")
    || user.permissions.has("workflow_step_verify_lenses")
    || user.permissions.has("workflow_step_supplier_lens_order");
  const canViewCustomerContact = user.permissions.has("view_customers")
    || user.permissions.has("create_sales")
    || user.permissions.has("workflow_step_intake")
    || user.permissions.has("workflow_step_customer_delivery");
  const { prescriptionSnapshot, lensOrderDetails, ...safeOrder } = order;

  return NextResponse.json({
    ...safeOrder,
    customer: {
      id: order.customer.id,
      customerNumber: order.customer.customerNumber,
      fullName: order.customer.fullName,
      ...(canViewCustomerContact ? { phone: order.customer.phone, email: order.customer.email } : {}),
    },
    total: order.total.toString(),
    deposit: order.deposit.toString(),
    paidAmount: order.paidAmount.toString(),
    balance: order.total.minus(order.paidAmount).toString(),
    expectedAt: order.expectedAt?.toISOString() ?? null,
    deliveredAt: order.deliveredAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    warrantyExpiresAt: order.warrantyExpiresAt?.toISOString() ?? null,
    items: order.items.map((item) => ({
      ...item,
      unitPrice: item.unitPrice.toString(),
      catalogUnitPrice: item.catalogUnitPrice?.toString() ?? null,
    })),
    workflowStages: order.workflowStages.map((stage) => ({
      ...stage,
      dueAt: stage.dueAt?.toISOString() ?? null,
      startedAt: stage.startedAt?.toISOString() ?? null,
      completedAt: stage.completedAt?.toISOString() ?? null,
      checklist: Array.isArray(stage.checklistSnapshot) ? stage.checklistSnapshot : [],
      events: stage.events.map((event) => ({ ...event, createdAt: event.createdAt.toISOString() })),
    })),
    operationalIssues: order.operationalIssues.map((issue) => ({
      ...issue,
      dueAt: issue.dueAt?.toISOString() ?? null,
      createdAt: issue.createdAt.toISOString(),
    })),
    labJobs: order.labJobs.map((job) => ({
      ...job,
      dueDate: job.dueDate?.toISOString() ?? null,
    })),
    branchTransfers: order.branchTransfers.map((transfer) => ({
      ...transfer,
      requestedAt: transfer.requestedAt.toISOString(),
      dispatchedAt: transfer.dispatchedAt?.toISOString() ?? null,
      receivedAt: transfer.receivedAt?.toISOString() ?? null,
    })),
    ...(canViewPrescriptions ? {
      prescriptionSnapshot,
      lensOrderDetails,
    } : {}),
  }, { headers: { "Cache-Control": "no-store" } });
}
