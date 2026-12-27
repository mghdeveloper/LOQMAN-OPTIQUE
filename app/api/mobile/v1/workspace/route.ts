import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveMobileEmployee, mobileApiError } from "@/lib/mobile-api";
import { getPrisma } from "@/lib/prisma";
import {
  canPerformWorkflowStageByPermission,
  canUserWorkCrossBranchAtHub,
  getPermittedStageCodes,
  hasAnyWorkflowStepPermission,
} from "@/lib/optical-workflow-permissions";
import { canClaimOpticalWorkflowStage } from "@/lib/optical-workflow";
import { Prisma } from "@prisma/client";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return mobileApiError("AUTHENTICATION_REQUIRED", "Sign in to continue.", 401);

  const employee = await getActiveMobileEmployee(user);
  if (!employee) return mobileApiError("EMPLOYEE_PROFILE_REQUIRED", "An active employee profile linked to this account is required.", 409);

  const canManage = !user.workspaceOnly && (user.roles.includes("Super Administrator") || user.permissions.has("manage_optical_workflow"));
  const canView = canManage || user.permissions.has("view_optical_workflow") || hasAnyWorkflowStepPermission(user.permissions);
  if (!canView) return mobileApiError("PERMISSION_DENIED", "Your account cannot view workflow tasks.", 403);

  const prisma = getPrisma();
  const employeeRoleIds = (await prisma.userRole.findMany({
    where: { userId: user.id },
    select: { roleId: true },
  })).map(({ roleId }) => roleId);
  const canCrossBranch = !user.workspaceOnly && canUserWorkCrossBranchAtHub({
    isMainHubEmployee: employee.branch.isMainHub,
    permissions: user.permissions,
    roles: user.roles,
  });
  const permittedCodes = getPermittedStageCodes(user.permissions, user.roles);
  const allowedCodes = canManage || permittedCodes === "ALL" ? null : permittedCodes;
  const search = new URL(request.url).searchParams.get("q")?.trim().slice(0, 120) ?? "";

  const assignedStages: Prisma.OpticalOrderWorkflowStageWhereInput = {
    assignedEmployeeId: employee.id,
    status: { notIn: ["COMPLETED", "SKIPPED"] },
    ...(allowedCodes ? { code: { in: allowedCodes } } : {}),
  };
  const claimableStages: Prisma.OpticalOrderWorkflowStageWhereInput = {
    assignedEmployeeId: null,
    status: "READY",
    ...(allowedCodes ? { code: { in: allowedCodes } } : {}),
    AND: [
      {
        OR: [
          { assignedDepartmentId: null, assignedDepartment: null },
          ...(employee.departmentId ? [{ assignedDepartmentId: employee.departmentId }] : []),
          ...(employee.department ? [{ assignedDepartmentId: null, assignedDepartment: employee.department.name }] : []),
        ],
      },
      { OR: [{ assignedRoleId: null }, ...(employeeRoleIds.length ? [{ assignedRoleId: { in: employeeRoleIds } }] : [])] },
    ],
  };
  const stageVisibility: Prisma.OpticalOrderWorkflowStageWhereInput[] = canManage
    ? [{ status: { notIn: ["COMPLETED", "SKIPPED"] } }]
    : allowedCodes?.length === 0
      ? []
      : [assignedStages, claimableStages];

  const stages = stageVisibility.length ? await prisma.opticalOrderWorkflowStage.findMany({
    where: {
      organizationId: user.organizationId,
      ...(user.workspaceOnly
        ? { branchId: employee.branchId }
        : user.scopeAllBranches || canCrossBranch
          ? {}
          : { branchId: { in: user.branchIds } }),
      OR: stageVisibility,
      order: {
        organizationId: user.organizationId,
        status: { notIn: ["DELIVERED", "CANCELLED"] },
        ...(search ? {
          OR: [
            { number: { contains: search, mode: "insensitive" } },
            { customer: { fullName: { contains: search, mode: "insensitive" } } },
            { workflowStages: { some: { OR: [
              { code: { contains: search, mode: "insensitive" } },
              { label: { contains: search, mode: "insensitive" } },
            ] } } },
          ],
        } : {}),
      },
    },
    select: {
      id: true,
      orderId: true,
      branchId: true,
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
      assignedDepartmentId: true,
      assignedRoleId: true,
      assignedEmployee: { select: { fullName: true, employeeNumber: true, user: { select: { fullName: true } } } },
      instructionsSnapshot: true,
      checklistSnapshot: true,
      checklistResults: true,
      dependencyEvaluation: true,
      dependencySnapshot: true,
      events: {
        where: { action: { in: ["STAGE_PAUSED", "STAGE_RESUMED"] } },
        orderBy: { createdAt: "asc" },
        select: { action: true, createdAt: true, executionCycle: true },
      },
      order: {
        select: {
          id: true,
          number: true,
          status: true,
          total: true,
          paidAmount: true,
          expectedAt: true,
          isSuspended: true,
          suspensionReason: true,
          prescriptionSnapshot: true,
          customer: { select: { id: true, fullName: true, phone: true } },
          branch: { select: { id: true, name: true } },
          items: { select: { id: true, description: true, quantity: true, unitPrice: true } },
          operationalIssues: {
            where: { status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] } },
            select: { id: true, issueNumber: true, category: true, severity: true, status: true, description: true, dueAt: true, stageId: true },
            orderBy: { createdAt: "desc" },
          },
        },
      },
    },
    orderBy: [{ dueAt: "asc" }, { sequence: "asc" }],
    take: 100,
  }) : [];

  const notifications = await prisma.userNotification.findMany({
    where: { userId: user.id, dismissedAt: null },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, title: true, message: true, type: true, href: true, createdAt: true, readAt: true },
  });
  const operationalTasks = await prisma.opticalTask.findMany({
    where: {
      organizationId: user.organizationId,
      branchId: employee.branchId,
      status: { notIn: ["COMPLETED", "CANCELLED", "REJECTED"] },
      ...(canManage ? {} : { assigneeId: employee.id }),
    },
    include: {
      assignee: { select: { fullName: true, user: { select: { fullName: true } } } },
      workSessions: {
        where: { employeeId: employee.id, endedAt: null },
        select: { sessionType: true, startedAt: true },
        take: 1,
      },
      order: {
        select: {
          id: true,
          number: true,
          customer: { select: { fullName: true } },
          workflowDocuments: {
            select: { id: true, originalName: true },
            orderBy: { uploadedAt: "desc" },
            take: 50,
          },
        },
      },
      relatedIssue: { select: { id: true, issueNumber: true, status: true } },
    },
    orderBy: [{ dueAt: "asc" }, { priority: "desc" }, { createdAt: "asc" }],
    take: 100,
  });
  const canViewPrescriptions = user.permissions.has("view_prescriptions")
    || user.permissions.has("workflow_step_forward_lens_specs")
    || user.permissions.has("workflow_step_verify_lenses")
    || user.permissions.has("workflow_step_supplier_lens_order");
  const canViewCustomerContact = user.permissions.has("view_customers")
    || user.permissions.has("create_sales")
    || user.permissions.has("workflow_step_intake")
    || user.permissions.has("workflow_step_customer_delivery");

  return NextResponse.json({
    employee: { id: employee.id, name: employee.fullName ?? user.fullName, branchId: employee.branchId, branchName: employee.branch.name },
    tasks: stages.map((stage) => {
      const hasStepPermission = canPerformWorkflowStageByPermission({
        stageCode: stage.code,
        permissions: user.permissions,
        roles: user.roles,
      });
      const isClaimable = stage.status === "READY" && !stage.assignedEmployeeId && hasStepPermission &&
        canClaimOpticalWorkflowStage({
          employeeDepartmentId: employee.departmentId,
          employeeDepartmentName: employee.department?.name ?? null,
          employeeRoleIds,
          assignedDepartmentId: stage.assignedDepartmentId,
          assignedDepartmentName: stage.assignedDepartment,
          assignedRoleId: stage.assignedRoleId,
        });

      return {
        id: stage.id,
        orderId: stage.orderId,
        code: stage.code,
        label: stage.label,
        sequence: stage.sequence,
        status: stage.status,
        required: stage.required,
        dueAt: stage.dueAt?.toISOString() ?? null,
        startedAt: stage.startedAt?.toISOString() ?? null,
        instructions: stage.instructionsSnapshot ?? "",
        checklist: Array.isArray(stage.checklistSnapshot) ? stage.checklistSnapshot : [],
        checklistResults: stage.checklistResults ?? {},
        dependencyEvaluation: stage.dependencyEvaluation,
        dependencies: stage.dependencySnapshot,
        assignedToMe: stage.assignedEmployeeId === employee.id,
        assignedEmployeeName: stage.assignedEmployee?.fullName ?? stage.assignedEmployee?.user?.fullName ?? stage.assignedEmployee?.employeeNumber ?? null,
        isClaimable,
        canActByPermission: hasStepPermission,
        timeEvents: stage.events.map((event) => ({
          action: event.action,
          createdAt: event.createdAt.toISOString(),
          executionCycle: event.executionCycle,
        })),
        order: {
          id: stage.order.id,
          number: stage.order.number,
          status: stage.order.status,
          total: stage.order.total.toString(),
          paidAmount: stage.order.paidAmount.toString(),
          balance: stage.order.total.minus(stage.order.paidAmount).toString(),
          expectedAt: stage.order.expectedAt?.toISOString() ?? null,
          isSuspended: stage.order.isSuspended,
          suspensionReason: stage.order.suspensionReason,
          customer: {
            id: stage.order.customer.id,
            fullName: stage.order.customer.fullName,
            ...(canViewCustomerContact ? { phone: stage.order.customer.phone } : {}),
          },
          branch: stage.order.branch,
          items: stage.order.items.map((item) => ({ ...item, unitPrice: item.unitPrice.toString() })),
          openIssues: stage.order.operationalIssues,
          ...(canViewPrescriptions ? { prescriptionSnapshot: stage.order.prescriptionSnapshot } : {}),
        },
      };
    }),
    notifications: notifications.map((notification) => ({
      ...notification,
      createdAt: notification.createdAt.toISOString(),
      read: Boolean(notification.readAt),
    })),
    operationalTasks: operationalTasks.map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      type: task.type,
      status: task.status,
      priority: task.priority,
      dueAt: task.dueAt?.toISOString() ?? null,
      triggerReason: task.triggerReason,
      assignee: task.assignee?.user?.fullName ?? task.assignee?.fullName ?? null,
      approvalRequired: task.approvalRequired,
      approvedAt: task.approvedAt?.toISOString() ?? null,
      activeSession: task.workSessions[0] ? {
        type: task.workSessions[0].sessionType,
        startedAt: task.workSessions[0].startedAt.toISOString(),
      } : null,
      order: task.order ? {
        id: task.order.id,
        number: task.order.number,
        customer: task.order.customer.fullName,
        documents: task.order.workflowDocuments,
      } : null,
      issue: task.relatedIssue ? {
        id: task.relatedIssue.id,
        number: task.relatedIssue.issueNumber,
        status: task.relatedIssue.status,
      } : null,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
