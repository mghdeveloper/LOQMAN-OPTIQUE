"use server";

import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { canTransitionOpticalBranchTransfer } from "@/lib/optical-workflow";

function hasBranchAccess(user: Awaited<ReturnType<typeof requirePermission>>, branchId: string) {
  return user.scopeAllBranches || user.branchIds.includes(branchId);
}

async function requireActiveBranchEmployee(tx: Prisma.TransactionClient, userId: string, organizationId: string, branchId: string) {
  const employee = await tx.employee.findFirst({
    where: { userId, branchId, status: "ACTIVE", branch: { status: "ACTIVE", organizationId } },
    select: { id: true },
  });
  if (!employee) throw new Error("An active employee profile at this branch is required to record custody.");
  return employee;
}

async function writeTransferCustodyEvent(
  tx: Prisma.TransactionClient,
  input: {
    organizationId: string;
    branchId: string;
    orderId: string;
    actorId: string;
    eventType: string;
    status: string;
    handedToName?: string;
    receivedByName?: string;
    identityRef?: string;
    signatureRef?: string;
    note?: string;
  },
) {
  await tx.opticalCustodyEvent.create({
    data: {
      ...input,
      note: input.note || null,
    },
  });
}

export async function requestOpticalOrderBranchTransferAction(input: {
  orderId: string;
  destinationBranchId: string;
  note: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({
    orderId: z.uuid(),
    destinationBranchId: z.uuid(),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Select a destination branch and review the transfer note." };
  const prisma = getPrisma();
  let transferId = "";
  let transferNotRequired = false;
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.opticalOrder.findFirst({
        where: {
          id: parsed.data.orderId,
          organizationId: user.organizationId,
          branch: user.scopeAllBranches ? {} : { id: { in: user.branchIds } },
          status: { notIn: ["CANCELLED", "DELIVERED"] },
        },
        select: { id: true, number: true, branchId: true },
      });
      if (!order) throw new Error("Optical order is outside your branch access or already closed.");
      if (!hasBranchAccess(user, order.branchId)) throw new Error("You cannot transfer an order from its current branch.");
      const employee = await requireActiveBranchEmployee(tx, user.id, user.organizationId, order.branchId);
      const destination = await tx.branch.findFirst({
        where: { id: parsed.data.destinationBranchId, organizationId: user.organizationId, status: "ACTIVE" },
        select: { id: true, manager: { select: { userId: true, user: { select: { organizationId: true } } } } },
      });
      if (!destination) throw new Error("Select an active destination branch in this organization.");
      const activeTransfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { orderId: order.id, status: { in: ["REQUESTED", "DISPATCHED", "RETURN_REQUIRED", "RETURN_DISPATCHED"] } },
        select: { id: true },
      });
      if (activeTransfer) throw new Error("This order already has an active branch transfer.");

      const notRequired = destination.id === order.branchId;
      transferNotRequired = notRequired;
      const transfer = await tx.opticalOrderBranchTransfer.create({
        data: {
          id: randomUUID(),
          organizationId: user.organizationId,
          orderId: order.id,
          sourceBranchId: order.branchId,
          destinationBranchId: destination.id,
          requestedById: user.id,
          status: notRequired ? "NOT_REQUIRED" : "REQUESTED",
          requestNote: parsed.data.note || (notRequired ? "Inter-branch transfer not required." : null),
        },
        select: { id: true },
      });
      transferId = transfer.id;
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: order.branchId,
        orderId: order.id,
        actorId: user.id,
        eventType: notRequired ? "BRANCH_TRANSFER_NOT_REQUIRED" : "BRANCH_TRANSFER_REQUESTED",
        status: notRequired ? "NOT_REQUIRED" : "PENDING",
        note: parsed.data.note || (notRequired ? "Current branch retained the order; transfer was not required." : undefined),
      });
      if (!notRequired && destination.manager?.userId && destination.manager.user?.organizationId === user.organizationId) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            branchId: destination.id,
            userId: destination.manager.userId,
            type: "optical_workflow.branch_transfer_requested",
            title: "Optical order transfer requested",
            message: `${order.number}: transfer requested from another branch.`,
            href: "/orders",
            sourceId: `${transfer.id}:REQUESTED`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: notRequired ? "optical_order.branch_transfer_not_required" : "optical_order.branch_transfer_requested",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: order.branchId,
          metadata: { orderId: order.id, destinationBranchId: destination.id, employeeId: employee.id },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Optical order") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Select an active destination") ||
      error.message.startsWith("This order already")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { error: "A branch transfer was created concurrently. Refresh the order." };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The order changed during transfer creation. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return {
    success: transferNotRequired ? "Transfer recorded as not required." : "Transfer requested; dispatch is pending.",
    transferId,
  };
}

export async function dispatchOpticalOrderBranchTransferAction(input: {
  transferId: string;
  handedToName: string;
  dispatchReference: string;
  note: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({
    transferId: z.uuid(),
    handedToName: z.string().trim().min(2).max(120),
    dispatchReference: z.string().trim().min(2).max(100),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter the recipient name and package or dispatch reference." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        include: {
          order: { select: { id: true, number: true, status: true } },
          destinationBranch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true } } } } } },
        },
      });
      if (!transfer || !hasBranchAccess(user, transfer.sourceBranchId)) throw new Error("Transfer is outside your source branch access.");
      await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.sourceBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "DISPATCHED")) throw new Error("Only a requested transfer can be dispatched.");
      if (["CANCELLED", "DELIVERED"].includes(transfer.order.status)) throw new Error("The optical order is already closed.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "REQUESTED" },
        data: {
          status: "DISPATCHED",
          dispatchedById: user.id,
          dispatchedAt: new Date(),
          dispatchReference: parsed.data.dispatchReference,
          dispatchNote: parsed.data.note || null,
        },
      });
      if (changed.count !== 1) throw new Error("The transfer changed concurrently. Refresh and retry.");
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.sourceBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_DISPATCHED",
        status: "DISPATCHED",
        handedToName: parsed.data.handedToName,
        note: [parsed.data.note, `Dispatch reference ${parsed.data.dispatchReference}.`].filter(Boolean).join(" "),
      });
      if (transfer.destinationBranch.manager?.userId
        && transfer.destinationBranch.manager.user?.organizationId === user.organizationId) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.destinationBranchId,
            userId: transfer.destinationBranch.manager.userId,
            type: "optical_workflow.branch_transfer_dispatched",
            title: "Optical order is in transit",
            message: `${transfer.order.number}: receive and verify the branch transfer.`,
            href: "/orders",
            sourceId: `${transfer.id}:DISPATCHED`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_dispatched",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: transfer.sourceBranchId,
          metadata: { orderId: transfer.orderId, dispatchReference: parsed.data.dispatchReference },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a requested") ||
      error.message.startsWith("The transfer changed")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "Order dispatched to the destination branch." };
}

export async function receiveOpticalOrderBranchTransferAction(input: {
  transferId: string;
  receivedByName: string;
  identityRef: string;
  signatureRef: string;
  note: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({
    transferId: z.uuid(),
    receivedByName: z.string().trim().min(2).max(120),
    identityRef: z.string().trim().min(2).max(100),
    signatureRef: z.string().trim().min(2).max(500),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Record the recipient name, identity reference, and receipt signature reference." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        include: {
          order: { select: { id: true, number: true, status: true } },
          destinationBranch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true } } } } } },
        },
      });
      if (!transfer || !hasBranchAccess(user, transfer.destinationBranchId)) throw new Error("Transfer is outside your destination branch access.");
      const employee = await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.destinationBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "RECEIVED")) throw new Error("Only a dispatched transfer can be received.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "DISPATCHED" },
        data: {
          status: "RECEIVED",
          receivedById: user.id,
          receivedAt: new Date(),
          receivedByName: parsed.data.receivedByName,
          receiverIdentityRef: parsed.data.identityRef,
          receiverSignatureRef: parsed.data.signatureRef,
          receiptNote: parsed.data.note || null,
        },
      });
      if (changed.count !== 1) throw new Error("The transfer changed concurrently. Refresh and retry.");
      const orderChanged = await tx.opticalOrder.updateMany({
        where: { id: transfer.orderId, organizationId: user.organizationId, branchId: transfer.sourceBranchId, status: { notIn: ["CANCELLED", "DELIVERED"] } },
        data: { branchId: transfer.destinationBranchId, assignedEmployeeId: null },
      });
      if (orderChanged.count !== 1) throw new Error("The order moved or closed before the receipt could be recorded.");
      await tx.opticalOrderWorkflowStage.updateMany({
        where: { orderId: transfer.orderId },
        data: { branchId: transfer.destinationBranchId, assignedEmployeeId: null },
      });
      await tx.opticalWorkflowDocument.updateMany({
        where: { orderId: transfer.orderId },
        data: { branchId: transfer.destinationBranchId },
      });
      await tx.opticalOrderIssue.updateMany({
        where: { orderId: transfer.orderId },
        data: { branchId: transfer.destinationBranchId },
      });
      await tx.labJob.updateMany({
        where: { orderId: transfer.orderId },
        data: { branchId: transfer.destinationBranchId },
      });
      await tx.opticalTask.updateMany({
        where: { orderId: transfer.orderId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        data: { branchId: transfer.destinationBranchId, assigneeId: null },
      });
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.destinationBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_RECEIVED",
        status: "CONFIRMED",
        receivedByName: parsed.data.receivedByName,
        identityRef: parsed.data.identityRef,
        signatureRef: parsed.data.signatureRef,
        note: parsed.data.note || `Received by employee ${employee.id}.`,
      });
      const activeStages = await tx.opticalOrderWorkflowStage.findMany({
        where: { orderId: transfer.orderId, status: { in: ["READY", "IN_PROGRESS"] } },
        select: { assignedDepartmentId: true, assignedRoleId: true },
      });
      const departmentEmployees = [...new Set(activeStages.flatMap((stage) => stage.assignedDepartmentId ? [stage.assignedDepartmentId] : []))];
      const targetedRoles = [...new Set(activeStages.flatMap((stage) => stage.assignedRoleId ? [stage.assignedRoleId] : []))];
      const [departmentUsers, roleUsers] = await Promise.all([
        departmentEmployees.length
          ? tx.employee.findMany({
              where: {
                branchId: transfer.destinationBranchId,
                status: "ACTIVE",
                departmentId: { in: departmentEmployees },
                userId: { not: null },
                branch: { organizationId: user.organizationId },
                user: { status: "ACTIVE", organizationId: user.organizationId },
              },
              select: { userId: true },
            })
          : [],
        targetedRoles.length
          ? tx.userRole.findMany({
              where: {
                roleId: { in: targetedRoles },
                role: { organizationId: user.organizationId },
                user: { status: "ACTIVE", organizationId: user.organizationId },
              },
              select: { userId: true },
            })
          : [],
      ]);
      const recipients = [...new Set([
        ...departmentUsers.map(({ userId }) => userId),
        ...roleUsers.map(({ userId }) => userId),
        ...(transfer.destinationBranch.manager?.userId
          && transfer.destinationBranch.manager.user?.organizationId === user.organizationId
          ? [transfer.destinationBranch.manager.userId]
          : []),
      ].filter((id): id is string => Boolean(id) && id !== user.id))];
      if (recipients.length) {
        await tx.userNotification.createMany({
          data: recipients.map((userId) => ({
            organizationId: user.organizationId,
            userId,
            branchId: transfer.destinationBranchId,
            type: "optical_workflow.branch_transfer_received",
            title: "Optical order received at branch",
            message: `${transfer.order.number}: the order is ready for its next assigned workflow step.`,
            href: "/orders",
            sourceId: `${transfer.id}:RECEIVED`,
          })),
          skipDuplicates: true,
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_received",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: transfer.destinationBranchId,
          metadata: { orderId: transfer.orderId, employeeId: employee.id, sourceBranchId: transfer.sourceBranchId },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a dispatched") ||
      error.message.startsWith("The transfer changed") ||
      error.message.startsWith("The order moved")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "The destination branch received and accepted the order." };
}

export async function rejectOpticalOrderBranchTransferAction(input: { transferId: string; note: string }) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({ transferId: z.uuid(), note: z.string().trim().min(3).max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Record the condition or reason for rejecting receipt." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        include: {
          order: { select: { number: true } },
          sourceBranch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true } } } } } },
        },
      });
      if (!transfer || !hasBranchAccess(user, transfer.destinationBranchId)) throw new Error("Transfer is outside your destination branch access.");
      await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.destinationBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "RETURN_REQUIRED")) throw new Error("Only a dispatched transfer can be rejected.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "DISPATCHED" },
        data: { status: "RETURN_REQUIRED", receiptNote: parsed.data.note },
      });
      if (changed.count !== 1) throw new Error("The transfer changed concurrently. Refresh and retry.");
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.destinationBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_REJECTED",
        status: "RETURN_REQUIRED",
        receivedByName: user.fullName,
        note: parsed.data.note,
      });
      if (transfer.sourceBranch.manager?.userId
        && transfer.sourceBranch.manager.user?.organizationId === user.organizationId) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.sourceBranchId,
            userId: transfer.sourceBranch.manager.userId,
            type: "optical_workflow.branch_transfer_return_required",
            title: "Optical order return required",
            message: `${transfer.order.number}: return this rejected package to its source branch.`,
            href: "/orders",
            sourceId: `${transfer.id}:RETURN_REQUIRED`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_return_required",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: transfer.destinationBranchId,
          metadata: { orderId: transfer.orderId, reason: parsed.data.note },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a dispatched") ||
      error.message.startsWith("The transfer changed")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "Receipt rejection was recorded. Return the package to the source branch to close custody." };
}

export async function dispatchOpticalOrderBranchTransferReturnAction(input: {
  transferId: string;
  handedToName: string;
  dispatchReference: string;
  note: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({
    transferId: z.uuid(),
    handedToName: z.string().trim().min(2).max(120),
    dispatchReference: z.string().trim().min(2).max(100),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Enter the return courier name and return dispatch reference." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        include: { order: { select: { number: true } }, sourceBranch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true } } } } } } },
      });
      if (!transfer || !hasBranchAccess(user, transfer.destinationBranchId)) throw new Error("Transfer is outside your destination branch access.");
      await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.destinationBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "RETURN_DISPATCHED")) throw new Error("Only a rejected package awaiting return can be dispatched.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "RETURN_REQUIRED" },
        data: {
          status: "RETURN_DISPATCHED",
          returnDispatchedById: user.id,
          returnDispatchedAt: new Date(),
          returnDispatchReference: parsed.data.dispatchReference,
          returnHandedToName: parsed.data.handedToName,
          returnNote: parsed.data.note || null,
        },
      });
      if (changed.count !== 1) throw new Error("The return changed concurrently. Refresh and retry.");
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.destinationBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_RETURN_DISPATCHED",
        status: "RETURN_DISPATCHED",
        handedToName: parsed.data.handedToName,
        note: [parsed.data.note, `Return dispatch reference ${parsed.data.dispatchReference}.`].filter(Boolean).join(" "),
      });
      if (transfer.sourceBranch.manager?.userId
        && transfer.sourceBranch.manager.user?.organizationId === user.organizationId) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.sourceBranchId,
            userId: transfer.sourceBranch.manager.userId,
            type: "optical_workflow.branch_transfer_return_dispatched",
            title: "Rejected optical order is returning",
            message: `${transfer.order.number}: receive the returned package and verify its condition.`,
            href: "/orders",
            sourceId: `${transfer.id}:RETURN_DISPATCHED`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_return_dispatched",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: transfer.destinationBranchId,
          metadata: { orderId: transfer.orderId, returnDispatchReference: parsed.data.dispatchReference },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a rejected") ||
      error.message.startsWith("The return changed")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The return transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "Rejected package dispatched back to its source branch." };
}

export async function receiveOpticalOrderBranchTransferReturnAction(input: {
  transferId: string;
  receivedByName: string;
  identityRef: string;
  signatureRef: string;
  note: string;
}) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({
    transferId: z.uuid(),
    receivedByName: z.string().trim().min(2).max(120),
    identityRef: z.string().trim().min(2).max(100),
    signatureRef: z.string().trim().min(2).max(500),
    note: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: "Record the source recipient, identity, and return receipt signature reference." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        include: { order: { select: { number: true } }, destinationBranch: { select: { manager: { select: { userId: true, user: { select: { organizationId: true } } } } } } },
      });
      if (!transfer || !hasBranchAccess(user, transfer.sourceBranchId)) throw new Error("Transfer is outside your source branch access.");
      await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.sourceBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "REJECTED")) throw new Error("Only a returned package can close as rejected.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "RETURN_DISPATCHED" },
        data: {
          status: "REJECTED",
          returnReceivedById: user.id,
          returnReceivedAt: new Date(),
          returnReceivedByName: parsed.data.receivedByName,
          returnIdentityRef: parsed.data.identityRef,
          returnSignatureRef: parsed.data.signatureRef,
          returnNote: [transfer.returnNote, parsed.data.note].filter(Boolean).join(" ") || null,
        },
      });
      if (changed.count !== 1) throw new Error("The return changed concurrently. Refresh and retry.");
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.sourceBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_RETURN_RECEIVED",
        status: "CONFIRMED",
        receivedByName: parsed.data.receivedByName,
        identityRef: parsed.data.identityRef,
        signatureRef: parsed.data.signatureRef,
        note: parsed.data.note || `Return dispatch reference ${transfer.returnDispatchReference ?? "not recorded"}.`,
      });
      if (transfer.destinationBranch.manager?.userId
        && transfer.destinationBranch.manager.user?.organizationId === user.organizationId) {
        await tx.userNotification.create({
          data: {
            organizationId: user.organizationId,
            branchId: transfer.destinationBranchId,
            userId: transfer.destinationBranch.manager.userId,
            type: "optical_workflow.branch_transfer_return_received",
            title: "Rejected optical order returned",
            message: `${transfer.order.number}: the source branch confirmed return receipt.`,
            href: "/orders",
            sourceId: `${transfer.id}:REJECTED`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          organizationId: user.organizationId,
          actorId: user.id,
          action: "optical_order.branch_transfer_return_received",
          entity: "OpticalOrderBranchTransfer",
          entityId: transfer.id,
          branchId: transfer.sourceBranchId,
          metadata: { orderId: transfer.orderId, sourceBranchId: transfer.sourceBranchId, returnDispatchReference: transfer.returnDispatchReference },
        },
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a returned") ||
      error.message.startsWith("The return changed")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The return transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  revalidatePath("/my-workspace");
  return { success: "The returned package is received at its source; rejected transfer custody is closed." };
}

export async function cancelOpticalOrderBranchTransferAction(input: { transferId: string; note: string }) {
  const user = await requirePermission("manage_optical_workflow");
  const parsed = z.object({ transferId: z.uuid(), note: z.string().trim().min(3).max(500) }).safeParse(input);
  if (!parsed.success) return { error: "Enter a cancellation reason." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const transfer = await tx.opticalOrderBranchTransfer.findFirst({
        where: { id: parsed.data.transferId, organizationId: user.organizationId },
        select: { id: true, orderId: true, sourceBranchId: true, status: true },
      });
      if (!transfer || !hasBranchAccess(user, transfer.sourceBranchId)) throw new Error("Transfer is outside your source branch access.");
      await requireActiveBranchEmployee(tx, user.id, user.organizationId, transfer.sourceBranchId);
      if (!canTransitionOpticalBranchTransfer(transfer.status, "CANCELLED")) throw new Error("Only a requested transfer can be cancelled.");
      const changed = await tx.opticalOrderBranchTransfer.updateMany({
        where: { id: transfer.id, status: "REQUESTED" },
        data: { status: "CANCELLED", dispatchNote: parsed.data.note },
      });
      if (changed.count !== 1) throw new Error("The transfer changed concurrently. Refresh and retry.");
      await writeTransferCustodyEvent(tx, {
        organizationId: user.organizationId,
        branchId: transfer.sourceBranchId,
        orderId: transfer.orderId,
        actorId: user.id,
        eventType: "BRANCH_TRANSFER_CANCELLED",
        status: "CANCELLED",
        note: parsed.data.note,
      });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && (
      error.message.startsWith("Transfer is outside") ||
      error.message.startsWith("An active employee") ||
      error.message.startsWith("Only a requested") ||
      error.message.startsWith("The transfer changed")
    )) return { error: error.message };
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "The transfer changed concurrently. Refresh and retry." };
    throw error;
  }
  revalidatePath("/orders");
  return { success: "Transfer request cancelled." };
}
