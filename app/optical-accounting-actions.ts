"use server";

import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { WORKFLOW_STEP_PERMISSIONS } from "@/lib/optical-workflow-permissions";
import { applyInAppNotificationPreferences } from "@/lib/notification-policy";

const SESSION_TYPES = ["ACTIVE_WORK", "WAIT_INTERNAL_APPROVAL", "WAIT_SUPPLIER", "WAIT_CUSTOMER", "WAIT_MATERIAL", "WAIT_UNASSIGNED", "REWORK"] as const;
const refreshAccountingViews = () => { revalidatePath("/my-workspace"); revalidatePath("/orders"); revalidatePath("/reports"); };

export async function startOpticalTaskWorkSessionAction(input: { taskId: string; sessionType: typeof SESSION_TYPES[number]; note?: string }) {
  const user = await requireAnyPermission(["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  const parsed = z.object({ taskId: z.uuid(), sessionType: z.enum(SESSION_TYPES), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid task and time category." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const task = await tx.opticalTask.findFirst({ where: { id: parsed.data.taskId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } }, status: { notIn: ["COMPLETED", "CANCELLED", "REJECTED"] } }, select: { id: true, branchId: true, orderId: true, assigneeId: true } });
      if (!task) throw new Error("Open task not found in your branch scope.");
      const employee = await tx.employee.findFirst({ where: { userId: user.id, branchId: task.branchId, status: "ACTIVE" }, select: { id: true } });
      if (!employee) throw new Error("Link your user to an active employee profile in this branch before tracking time.");
      const supervisor = user.permissions.has("manage_optical_workflow") || user.roles.includes("Super Administrator");
      if (!supervisor && task.assigneeId !== employee.id) throw new Error("Only the assigned employee or workflow manager can start task time.");
      if (task.orderId) {
        const order = await tx.opticalOrder.findUnique({ where: { id: task.orderId }, select: { isSuspended: true } });
        if (order?.isSuspended) throw new Error("Resume the suspended order before tracking task time.");
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`optical-task-time:${employee.id}`}))`;
      const [openTaskSession, openLabTimer] = await Promise.all([
        tx.opticalTaskWorkSession.findFirst({ where: { employeeId: employee.id, endedAt: null }, select: { id: true } }),
        tx.labTimerEntry.findFirst({ where: { employeeId: employee.id, status: "RUNNING" }, select: { id: true } }),
      ]);
      if (openTaskSession || openLabTimer) throw new Error("You already have an active work or laboratory timer. Stop it before starting another session.");
      await tx.opticalTaskWorkSession.create({ data: { organizationId: user.organizationId, branchId: task.branchId, orderId: task.orderId, taskId: task.id, employeeId: employee.id, startedById: user.id, sessionType: parsed.data.sessionType, note: parsed.data.note || null } });
      await tx.opticalTaskEvent.create({ data: { organizationId: user.organizationId, branchId: task.branchId, taskId: task.id, actorId: user.id, action: "WORK_SESSION_STARTED", note: parsed.data.note || null, metadata: { sessionType: parsed.data.sessionType, employeeId: employee.id } } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_task.work_session_started", entity: "OpticalTask", entityId: task.id, branchId: task.branchId, metadata: { sessionType: parsed.data.sessionType, employeeId: employee.id } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Another time session started at the same moment. Refresh and retry." };
    if (error instanceof Error && /Open task|Link your user|Only the assigned|Resume the suspended|already have an active/.test(error.message)) return { error: error.message };
    throw error;
  }
  refreshAccountingViews();
  return { success: "Task time session started." };
}

export async function stopOpticalTaskWorkSessionAction(input: { taskId: string; note?: string }) {
  const user = await requireAnyPermission(["manage_optical_workflow", "view_optical_workflow", ...WORKFLOW_STEP_PERMISSIONS]);
  const parsed = z.object({ taskId: z.uuid(), note: z.string().trim().max(500).optional() }).safeParse(input);
  if (!parsed.success) return { error: "Choose a valid task." };
  const prisma = getPrisma();
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    const task = await tx.opticalTask.findFirst({ where: { id: parsed.data.taskId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } }, select: { id: true, branchId: true } });
    if (!task) return { error: "Task not found in your branch scope." };
    const employee = await tx.employee.findFirst({ where: { userId: user.id, branchId: task.branchId, status: "ACTIVE" }, select: { id: true } });
    if (!employee) return { error: "Link your user to an active employee profile before stopping task time." };
    const session = await tx.opticalTaskWorkSession.findFirst({ where: { taskId: task.id, employeeId: employee.id, endedAt: null }, orderBy: { startedAt: "desc" } });
    if (!session) return { error: "You have no active time session for this task." };
    const seconds = Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000));
    await tx.opticalTaskWorkSession.updateMany({ where: { id: session.id, endedAt: null }, data: { endedAt: now, endedById: user.id, durationSeconds: seconds, note: parsed.data.note || session.note } });
    await tx.opticalTaskEvent.create({ data: { organizationId: user.organizationId, branchId: task.branchId, taskId: task.id, actorId: user.id, action: "WORK_SESSION_STOPPED", note: parsed.data.note || null, metadata: { sessionId: session.id, sessionType: session.sessionType, durationSeconds: seconds, employeeId: employee.id } } });
    await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_task.work_session_stopped", entity: "OpticalTask", entityId: task.id, branchId: task.branchId, metadata: { sessionId: session.id, sessionType: session.sessionType, durationSeconds: seconds, employeeId: employee.id } } });
    return { success: "Task time session stopped." };
  }, { isolationLevel: "Serializable" });
  refreshAccountingViews();
  return result;
}

export async function handoverOpticalTaskAction(input: { taskId: string; newAssigneeId: string; reason: string }) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({ taskId: z.uuid(), newAssigneeId: z.uuid(), reason: z.string().trim().min(5).max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Select a receiving employee and record a handover reason of at least five characters." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const task = await tx.opticalTask.findFirst({ where: { id: parsed.data.taskId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } }, status: { notIn: ["COMPLETED", "CANCELLED", "REJECTED"] } }, select: { id: true, branchId: true, assigneeId: true, status: true } });
      if (!task) throw new Error("Open task not found in your branch scope.");
      const receiver = await tx.employee.findFirst({ where: { id: parsed.data.newAssigneeId, branchId: task.branchId, status: "ACTIVE", branch: { organizationId: user.organizationId } }, select: { id: true, userId: true } });
      if (!receiver) throw new Error("Choose an active employee in the task branch.");
      const now = new Date();
      let closedSessionCount = 0;
      if (task.assigneeId) {
        const running = await tx.opticalTaskWorkSession.findMany({ where: { taskId: task.id, employeeId: task.assigneeId, endedAt: null }, select: { id: true, startedAt: true } });
        closedSessionCount = running.length;
        for (const session of running) await tx.opticalTaskWorkSession.update({ where: { id: session.id }, data: { endedAt: now, endedById: user.id, durationSeconds: Math.max(0, Math.floor((now.getTime() - session.startedAt.getTime()) / 1000)), note: `Closed at employee handover: ${parsed.data.reason}` } });
      }
      const changed = await tx.opticalTask.updateMany({ where: { id: task.id, status: task.status, assigneeId: task.assigneeId }, data: { assigneeId: receiver.id } });
      if (!changed.count) throw new Error("Task assignment changed concurrently. Refresh and retry.");
      const handoverEvent = await tx.opticalTaskEvent.create({ data: { organizationId: user.organizationId, branchId: task.branchId, taskId: task.id, actorId: user.id, action: "TASK_HANDED_OVER", note: parsed.data.reason, metadata: { previousAssigneeId: task.assigneeId, newAssigneeId: receiver.id, closedSessionCount } }, select: { id: true } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_task.handed_over", entity: "OpticalTask", entityId: task.id, branchId: task.branchId, taskId: task.id, roleSnapshot: user.roles.join(", "), previousState: task.assigneeId, newState: receiver.id, reason: parsed.data.reason, actionSource: "WORKSPACE", metadata: { previousAssigneeId: task.assigneeId, newAssigneeId: receiver.id, reason: parsed.data.reason } } });
      if (receiver.userId) {
        const recipients = await applyInAppNotificationPreferences(tx, user.organizationId, "optical_task.reassigned", [receiver.userId]);
        if (recipients.length) await tx.userNotification.createMany({ data: recipients.map((userId) => ({ organizationId: user.organizationId, branchId: task.branchId, userId, type: "optical_task.reassigned", title: "Operational task handed over to you", message: parsed.data.reason, href: "/my-workspace", sourceId: handoverEvent.id })), skipDuplicates: true });
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "Task assignment changed concurrently. Refresh and retry." };
    if (error instanceof Error && /Open task|active employee|assignment changed/.test(error.message)) return { error: error.message };
    throw error;
  }
  refreshAccountingViews();
  return { success: "Task handed over. Previous work time remains attributed to the previous employee." };
}

export async function recordOpticalTaskCostAction(input: { taskId: string; category: string; amount: string; currencyCode: string; exchangeRate: string; description: string; supplierId?: string; isEstimate?: boolean; isAdjustment?: boolean }) {
  const user = await requirePermission("manage_accounting");
  const parsed = z.object({ taskId: z.uuid(), category: z.string().trim().min(2).max(40).regex(/^[A-Z_]+$/), amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/), currencyCode: z.string().trim().length(3).toUpperCase(), exchangeRate: z.string().regex(/^\d+(?:\.\d{1,6})?$/), description: z.string().trim().min(5).max(500), supplierId: z.union([z.uuid(), z.literal("")]).optional(), isEstimate: z.boolean().optional().default(false), isAdjustment: z.boolean().optional().default(false) }).safeParse(input);
  if (!parsed.success || Number(parsed.data?.amount ?? 0) <= 0 || Number(parsed.data?.exchangeRate ?? 0) <= 0) return { error: "Enter a positive amount, exchange rate, category, and description." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const task = await tx.opticalTask.findFirst({ where: { id: parsed.data.taskId, organizationId: user.organizationId, branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } } }, select: { id: true, branchId: true, orderId: true } });
      if (!task) throw new Error("Task not found in your branch scope.");
      const supplier = parsed.data.supplierId ? await tx.supplier.findFirst({ where: { id: parsed.data.supplierId, organizationId: user.organizationId }, select: { id: true } }) : null;
      if (parsed.data.supplierId && !supplier) throw new Error("Supplier is not in your organization.");
      const organization = await tx.organization.findUniqueOrThrow({ where: { id: user.organizationId }, select: { baseCurrencyCode: true } });
      const amount = new Prisma.Decimal(parsed.data.amount);
      const exchangeRate = new Prisma.Decimal(parsed.data.exchangeRate);
      const baseAmount = amount.mul(exchangeRate).toDecimalPlaces(2);
      const sourceType = parsed.data.isAdjustment ? "TASK_ADJUSTMENT" : parsed.data.isEstimate ? "TASK_ESTIMATE" : "TASK_ACTUAL";
      await tx.opticalOrderCostRecord.create({ data: { organizationId: user.organizationId, branchId: task.branchId, orderId: task.orderId, taskId: task.id, supplierId: supplier?.id, createdById: user.id, category: parsed.data.category, direction: parsed.data.isAdjustment ? "COST_ADJUSTMENT" : "COST", sourceType, sourceId: parsed.data.isAdjustment ? randomUUID() : task.id, originalAmount: amount, currencyCode: parsed.data.currencyCode, exchangeRate, baseAmount, baseCurrencyCode: organization.baseCurrencyCode, isEstimate: parsed.data.isEstimate && !parsed.data.isAdjustment, description: parsed.data.description } });
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: parsed.data.isAdjustment ? "optical_order.cost_adjusted" : "optical_order.cost_recorded", entity: "OpticalTask", entityId: task.id, branchId: task.branchId, metadata: { category: parsed.data.category, amount: amount.toString(), currencyCode: parsed.data.currencyCode, baseAmount: baseAmount.toString(), baseCurrencyCode: organization.baseCurrencyCode, isEstimate: parsed.data.isEstimate && !parsed.data.isAdjustment, isAdjustment: parsed.data.isAdjustment, reason: parsed.data.description } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A cost record already exists for this task and category. Financial records are immutable; use the accounting adjustment workflow." };
    if (error instanceof Error && /Task not found|Supplier is not/.test(error.message)) return { error: error.message };
    throw error;
  }
  refreshAccountingViews();
  return { success: "Task cost recorded in accounting history." };
}
