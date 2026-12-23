import { timingSafeEqual } from "node:crypto";
import { getPrisma } from "@/lib/prisma";
import { getOpticalWorkflowStagePolicy } from "@/lib/optical-workflow";

function hasValidCronAuthorization(request: Request, secret: string) {
  const provided = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBytes = Buffer.from(secret);
  const providedBytes = Buffer.from(provided);
  return expectedBytes.length === providedBytes.length && timingSafeEqual(expectedBytes, providedBytes);
}

function getSnapshotNumber(value: unknown, key: string, fallback: number, min: number, max: number) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const configured = (value as Record<string, unknown>)[key];
  return typeof configured === "number" && Number.isInteger(configured) && configured >= min && configured <= max
    ? configured
    : fallback;
}

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 32) return Response.json({ error: "Optical workflow scheduler is not configured." }, { status: 503 });
  if (!hasValidCronAuthorization(request, secret)) return Response.json({ error: "Unauthorized scheduler request." }, { status: 401 });

  const now = new Date();
  const dueThrough = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const prisma = getPrisma();
  const stages = await prisma.opticalOrderWorkflowStage.findMany({
    where: {
      status: { in: ["READY", "IN_PROGRESS"] },
      dueAt: { lte: dueThrough },
      order: { status: { notIn: ["CANCELLED", "DELIVERED"] } },
    },
    select: {
      id: true,
      organizationId: true,
      branchId: true,
      code: true,
      label: true,
      dueAt: true,
      assignedDepartment: true,
      assignedDepartmentId: true,
      assignedRoleId: true,
      assignedEmployee: { select: { userId: true, user: { select: { organizationId: true, status: true } } } },
      branch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true, status: true } } } } } },
      order: { select: { id: true, number: true, workflowTemplateSnapshot: true } },
    },
    orderBy: { dueAt: "asc" },
    take: 2000,
  });

  let notificationsCreated = 0;
  const dayKey = now.toISOString().slice(0, 10);
  const departmentIds = [...new Set(stages.flatMap((stage) => stage.assignedDepartmentId ? [stage.assignedDepartmentId] : []))];
  const roleIds = [...new Set(stages.flatMap((stage) => stage.assignedRoleId ? [stage.assignedRoleId] : []))];
  const [departmentEmployees, roleUsers] = await Promise.all([
    departmentIds.length
      ? prisma.employee.findMany({
          where: { status: "ACTIVE", departmentId: { in: departmentIds }, branchId: { in: [...new Set(stages.map(({ branchId }) => branchId))] }, userId: { not: null }, user: { status: "ACTIVE" } },
          select: { branchId: true, departmentId: true, userId: true, branch: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
    roleIds.length
      ? prisma.userRole.findMany({
          where: { roleId: { in: roleIds }, user: { status: "ACTIVE" } },
          select: { roleId: true, userId: true, role: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
  ]);
  const departmentUsersByTarget = new Map<string, string[]>();
  for (const employee of departmentEmployees) {
    if (!employee.departmentId || !employee.userId) continue;
    if (!employee.user || employee.user.status !== "ACTIVE" || employee.user.organizationId !== employee.branch.organizationId) continue;
    const key = `${employee.branch.organizationId}:${employee.branchId}:${employee.departmentId}`;
    departmentUsersByTarget.set(key, [...(departmentUsersByTarget.get(key) ?? []), employee.userId]);
  }
  const roleUsersByRole = new Map<string, string[]>();
  for (const assignment of roleUsers) {
    if (assignment.user.organizationId !== assignment.role.organizationId || assignment.user.status !== "ACTIVE") continue;
    const key = `${assignment.role.organizationId}:${assignment.roleId}`;
    roleUsersByRole.set(key, [...(roleUsersByRole.get(key) ?? []), assignment.userId]);
  }
  for (const stage of stages) {
    if (!stage.dueAt) continue;
    const overdueDays = Math.max(0, Math.floor((now.getTime() - stage.dueAt.getTime()) / 86400000));
    const overdue = stage.dueAt.getTime() <= now.getTime();
    const policy = getOpticalWorkflowStagePolicy(stage.order.workflowTemplateSnapshot, stage.code);
    const escalationAfterDays = policy.escalationAfterDays
      ?? getSnapshotNumber(stage.order.workflowTemplateSnapshot, "escalationAfterDays", 2, 1, 365);
    const recipients = new Set<string>();
    if (stage.assignedEmployee?.userId
      && stage.assignedEmployee.user?.organizationId === stage.organizationId
      && stage.assignedEmployee.user.status === "ACTIVE") recipients.add(stage.assignedEmployee.userId);
    if (policy.notifyDepartment !== false && stage.assignedDepartmentId) {
      for (const userId of departmentUsersByTarget.get(`${stage.organizationId}:${stage.branchId}:${stage.assignedDepartmentId}`) ?? []) recipients.add(userId);
    }
    if (policy.notifyDepartment !== false && stage.assignedRoleId) {
      for (const userId of roleUsersByRole.get(`${stage.organizationId}:${stage.assignedRoleId}`) ?? []) recipients.add(userId);
    }
    if (overdue && overdueDays >= escalationAfterDays && policy.notifyBranchManager !== false
      && stage.branch.manager?.userId && stage.branch.manager.user?.organizationId === stage.organizationId
      && stage.branch.manager.user.status === "ACTIVE") {
      recipients.add(stage.branch.manager.userId);
    }
    if (!recipients.size) continue;

    const notificationType = overdue ? "optical_workflow.stage_overdue" : "optical_workflow.stage_due_soon";
    const title = overdue ? "Optical workflow stage overdue" : "Optical workflow stage due soon";
    const message = overdue
      ? `${stage.order.number}: ${stage.label} is ${overdueDays} day(s) overdue.`
      : `${stage.order.number}: ${stage.label} is due within 24 hours.`;
    const result = await prisma.userNotification.createMany({
      data: [...recipients].map((userId) => ({
        organizationId: stage.organizationId,
        userId,
        branchId: stage.branchId,
        type: notificationType,
        title,
        message,
        href: `/orders#optical-order-${stage.order.id}`,
        sourceId: `${stage.id}:${dayKey}`,
      })),
      skipDuplicates: true,
    });
    notificationsCreated += result.count;
  }
  const lensRequirements = await prisma.lensProcurementRequirement.findMany({
    where: {
      status: { in: ["OPEN", "APPROVED", "ORDERED"] },
      OR: [{ expectedAt: { lte: dueThrough } }, { expectedAt: null }],
      organizationId: { not: "" },
    },
    select: {
      id: true,
      organizationId: true,
      eye: true,
      status: true,
      expectedAt: true,
      createdAt: true,
      supplier: { select: { leadTimeDays: true, escalationAfterDays: true } },
      opticalOrder: {
        select: {
          organizationId: true,
          number: true,
          branchId: true,
          workflowTemplateSnapshot: true,
          branch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true, status: true } } } } } },
          workflowStages: {
            where: { code: "LENS_PROCUREMENT" },
            select: {
              organizationId: true,
              branchId: true,
              assignedDepartmentId: true,
              assignedRoleId: true,
              assignedEmployee: { select: { userId: true, user: { select: { organizationId: true, status: true } } } },
            },
          },
        },
      },
    },
    take: 2000,
  });
  const lensWorkflowStages = lensRequirements.flatMap(({ opticalOrder }) => opticalOrder.workflowStages);
  const lensDepartmentIds = [...new Set(lensWorkflowStages.flatMap((stage) => stage.assignedDepartmentId ? [stage.assignedDepartmentId] : []))];
  const lensRoleIds = [...new Set(lensWorkflowStages.flatMap((stage) => stage.assignedRoleId ? [stage.assignedRoleId] : []))];
  const [lensDepartmentEmployees, lensRoleUsers] = await Promise.all([
    lensDepartmentIds.length
      ? prisma.employee.findMany({
          where: {
            status: "ACTIVE",
            departmentId: { in: lensDepartmentIds },
            branchId: { in: [...new Set(lensWorkflowStages.map(({ branchId }) => branchId))] },
            userId: { not: null },
            branch: { organizationId: { in: [...new Set(lensWorkflowStages.map(({ organizationId }) => organizationId))] } },
            user: { status: "ACTIVE" },
          },
          select: { branchId: true, departmentId: true, userId: true, branch: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
    lensRoleIds.length
      ? prisma.userRole.findMany({
          where: { roleId: { in: lensRoleIds }, user: { status: "ACTIVE" } },
          select: { roleId: true, userId: true, role: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
  ]);
  const lensDepartmentUsers = new Map<string, string[]>();
  for (const employee of lensDepartmentEmployees) {
    if (!employee.departmentId || !employee.userId || !employee.user
      || employee.user.status !== "ACTIVE"
      || employee.user.organizationId !== employee.branch.organizationId) continue;
    const key = `${employee.branch.organizationId}:${employee.branchId}:${employee.departmentId}`;
    lensDepartmentUsers.set(key, [...(lensDepartmentUsers.get(key) ?? []), employee.userId]);
  }
  const lensRoleUsersByRole = new Map<string, string[]>();
  for (const assignment of lensRoleUsers) {
    if (assignment.user.organizationId !== assignment.role.organizationId || assignment.user.status !== "ACTIVE") continue;
    const key = `${assignment.role.organizationId}:${assignment.roleId}`;
    lensRoleUsersByRole.set(key, [...(lensRoleUsersByRole.get(key) ?? []), assignment.userId]);
  }
  for (const requirement of lensRequirements) {
    const expectedAt = requirement.expectedAt ?? new Date(requirement.createdAt.getTime() + (requirement.supplier.leadTimeDays ?? 7) * 86400000);
    const overdue = expectedAt.getTime() <= now.getTime();
    if (!overdue) continue;
    const overdueDays = Math.max(0, Math.floor((now.getTime() - expectedAt.getTime()) / 86400000));
    const policy = getOpticalWorkflowStagePolicy(requirement.opticalOrder.workflowTemplateSnapshot, "LENS_PROCUREMENT");
    const escalationAfterDays = policy.escalationAfterDays ?? requirement.supplier.escalationAfterDays;
    if (overdueDays < escalationAfterDays) continue;
    const recipients = new Set<string>();
    for (const stage of requirement.opticalOrder.workflowStages) {
      if (stage.organizationId !== requirement.organizationId || stage.branchId !== requirement.opticalOrder.branchId) continue;
      if (stage.assignedEmployee?.userId
        && stage.assignedEmployee.user?.organizationId === requirement.organizationId
        && stage.assignedEmployee.user.status === "ACTIVE") recipients.add(stage.assignedEmployee.userId);
      if (policy.notifyDepartment !== false && stage.assignedDepartmentId) {
        for (const userId of lensDepartmentUsers.get(`${stage.organizationId}:${stage.branchId}:${stage.assignedDepartmentId}`) ?? []) recipients.add(userId);
      }
      if (policy.notifyDepartment !== false && stage.assignedRoleId) {
        for (const userId of lensRoleUsersByRole.get(`${stage.organizationId}:${stage.assignedRoleId}`) ?? []) recipients.add(userId);
      }
    }
    if (policy.notifyBranchManager !== false
      && requirement.opticalOrder.organizationId === requirement.organizationId
      && requirement.opticalOrder.branch.manager?.userId
      && requirement.opticalOrder.branch.manager.user?.organizationId === requirement.organizationId
      && requirement.opticalOrder.branch.manager.user.status === "ACTIVE") {
      recipients.add(requirement.opticalOrder.branch.manager.userId);
    }
    if (!recipients.size) continue;
    const result = await prisma.userNotification.createMany({
      data: [...recipients].map((userId) => ({
        organizationId: requirement.organizationId,
        userId,
        branchId: requirement.opticalOrder.branchId,
        type: "optical_supplier.lens_overdue",
        title: "Optical supplier lens overdue",
        message: `${requirement.opticalOrder.number}: ${requirement.eye} lens procurement is ${overdueDays} day(s) overdue.`,
        href: "/purchasing",
        sourceId: `${requirement.id}:${dayKey}`,
      })),
      skipDuplicates: true,
    });
    notificationsCreated += result.count;
  }
  const idleStages = await prisma.opticalOrderWorkflowStage.findMany({
    where: {
      code: "ASSEMBLY",
      status: "IN_PROGRESS",
      startedAt: { not: null },
      order: { status: { notIn: ["CANCELLED", "DELIVERED"] } },
    },
    select: {
      id: true,
      organizationId: true,
      branchId: true,
      assignedDepartmentId: true,
      assignedRoleId: true,
      startedAt: true,
      assignedEmployee: { select: { userId: true, user: { select: { organizationId: true, status: true } } } },
      branch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true, status: true } } } } } },
      order: {
        select: {
          id: true,
          number: true,
          workflowTemplateSnapshot: true,
          labJobs: {
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: {
              id: true,
              status: true,
              updatedAt: true,
              events: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
              timers: { where: { status: "RUNNING" }, take: 1, select: { id: true } },
            },
          },
        },
      },
    },
    orderBy: { startedAt: "asc" },
    take: 1000,
  });
  const idleDepartmentIds = [...new Set(idleStages.flatMap((stage) => stage.assignedDepartmentId ? [stage.assignedDepartmentId] : []))];
  const idleRoleIds = [...new Set(idleStages.flatMap((stage) => stage.assignedRoleId ? [stage.assignedRoleId] : []))];
  const [idleDepartmentEmployees, idleRoleUsers] = await Promise.all([
    idleDepartmentIds.length
      ? prisma.employee.findMany({
          where: { status: "ACTIVE", departmentId: { in: idleDepartmentIds }, branchId: { in: [...new Set(idleStages.map(({ branchId }) => branchId))] }, userId: { not: null }, user: { status: "ACTIVE" } },
          select: { branchId: true, departmentId: true, userId: true, branch: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
    idleRoleIds.length
      ? prisma.userRole.findMany({
          where: { roleId: { in: idleRoleIds }, user: { status: "ACTIVE" } },
          select: { roleId: true, userId: true, role: { select: { organizationId: true } }, user: { select: { organizationId: true, status: true } } },
        })
      : [],
  ]);
  let idleLabStagesAlerted = 0;
  for (const stage of idleStages) {
    const policy = getOpticalWorkflowStagePolicy(stage.order.workflowTemplateSnapshot, "ASSEMBLY");
    const idleAfterHours = policy.idleAfterHours ?? 48;
    const job = stage.order.labJobs[0];
    if (job?.timers.length || job?.status === "READY" || job?.status === "CANCELLED") continue;
    const lastActivity = Math.max(
      stage.startedAt?.getTime() ?? 0,
      job?.updatedAt.getTime() ?? 0,
      job?.events[0]?.createdAt.getTime() ?? 0,
    );
    if (now.getTime() - lastActivity < idleAfterHours * 3600000) continue;
    const recipients = new Set<string>();
    if (stage.assignedEmployee?.userId
      && stage.assignedEmployee.user?.organizationId === stage.organizationId
      && stage.assignedEmployee.user.status === "ACTIVE") recipients.add(stage.assignedEmployee.userId);
    if (policy.notifyDepartment !== false && stage.assignedDepartmentId) {
      for (const employee of idleDepartmentEmployees) {
        if (employee.branchId === stage.branchId && employee.departmentId === stage.assignedDepartmentId
          && employee.userId && employee.user?.organizationId === stage.organizationId && employee.user.status === "ACTIVE"
          && employee.branch.organizationId === stage.organizationId) recipients.add(employee.userId);
      }
    }
    if (policy.notifyDepartment !== false && stage.assignedRoleId) {
      for (const assignment of idleRoleUsers) {
        if (assignment.roleId === stage.assignedRoleId
          && assignment.role.organizationId === stage.organizationId
          && assignment.user.organizationId === stage.organizationId
          && assignment.user.status === "ACTIVE") recipients.add(assignment.userId);
      }
    }
    if (policy.notifyBranchManager !== false
      && stage.branch.manager?.userId
      && stage.branch.manager.user?.organizationId === stage.organizationId
      && stage.branch.manager.user.status === "ACTIVE") recipients.add(stage.branch.manager.userId);
    if (!recipients.size) continue;
    const idleHours = Math.floor((now.getTime() - lastActivity) / 3600000);
    const result = await prisma.userNotification.createMany({
      data: [...recipients].map((userId) => ({
        organizationId: stage.organizationId,
        userId,
        branchId: stage.branchId,
        type: "optical_workflow.lab_idle",
        title: "Optical laboratory work is inactive",
        message: `${stage.order.number}: assembly has had no recorded activity for ${idleHours} hour(s).`,
        href: `/orders#optical-order-${stage.order.id}`,
        sourceId: `${stage.id}:lab_idle:${dayKey}`,
      })),
      skipDuplicates: true,
    });
    if (result.count) idleLabStagesAlerted += 1;
    notificationsCreated += result.count;
  }
  return Response.json({ stagesChecked: stages.length, supplierRequirementsChecked: lensRequirements.length, idleLabStagesChecked: idleStages.length, idleLabStagesAlerted, notificationsCreated, checkedAt: now.toISOString() });
}
