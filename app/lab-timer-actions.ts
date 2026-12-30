"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAnyPermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { findAccessibleOpticalWorkflowStage } from "@/lib/optical-workflow-access";
import {
  canPerformWorkflowStageByPermission,
  canUserWorkCrossBranchAtHub,
  WORKFLOW_STEP_PERMISSIONS,
} from "@/lib/optical-workflow-permissions";

const LAB_STAGE_CODES = new Set(["LAB_CUTTING_FITTING", "ASSEMBLY"]);
const DEFAULT_LAB_DURATION_SECONDS = 15 * 60; // 15 minutes

async function resolveLabStageContext(stageId: string) {
  const user = await requireAnyPermission([
    "view_lab_jobs",
    "manage_optical_workflow",
    "view_optical_workflow",
    ...WORKFLOW_STEP_PERMISSIONS,
  ]);
  const prisma = getPrisma();
  const actorEmpAnyBranch = await prisma.employee.findFirst({
    where: { userId: user.id, status: "ACTIVE", branch: { organizationId: user.organizationId } },
    select: { id: true, branchId: true, branch: { select: { isMainHub: true } } },
  });
  const canCrossBranch = canUserWorkCrossBranchAtHub({
    isMainHubEmployee: Boolean(actorEmpAnyBranch?.branch.isMainHub),
    permissions: user.permissions,
    roles: user.roles,
  });
  const stage = await findAccessibleOpticalWorkflowStage(prisma, {
    id: stageId,
    organizationId: user.organizationId,
    scopeAllBranches: user.scopeAllBranches || canCrossBranch,
    branchIds: user.branchIds,
  });
  if (!stage) return { error: "Laboratory workflow stage not found in your branch scope." as const };
  if (!LAB_STAGE_CODES.has(stage.code)) {
    return { error: "The 15-minute laboratory timer is only available on cutting/assembly stages." as const };
  }
  const hasPermission = canPerformWorkflowStageByPermission({
    stageCode: stage.code,
    permissions: user.permissions,
    roles: user.roles,
  });
  if (!hasPermission) {
    return { error: "You do not have permission to operate this laboratory stage." as const };
  }
  return { user, prisma, stage, actorEmployeeId: actorEmpAnyBranch?.id ?? null };
}

/**
 * Starts the 15-minute laboratory countdown ONLY after staff explicitly verifies
 * that cutting work on this order has actually started.
 */
export async function confirmLabWorkStartedAction(input: { stageId: string }) {
  const parsed = z.object({ stageId: z.uuid() }).safeParse(input);
  if (!parsed.success) return { error: "Invalid laboratory stage ID." };
  const ctx = await resolveLabStageContext(parsed.data.stageId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, prisma, stage, actorEmployeeId } = ctx;

  if (["COMPLETED", "SKIPPED", "NOT_APPLICABLE"].includes(stage.status)) {
    return { error: "This laboratory stage is already completed." };
  }
  if (stage.labTimerState === "RUNNING") {
    return { success: "Laboratory countdown is already running." };
  }

  const now = new Date();
  const durationSeconds = stage.labTimerDurationSeconds > 0 ? stage.labTimerDurationSeconds : DEFAULT_LAB_DURATION_SECONDS;

  await prisma.$transaction(async (tx) => {
    await tx.opticalOrderWorkflowStage.update({
      where: { id: stage.id },
      data: {
        status: "IN_PROGRESS",
        startedAt: stage.startedAt ?? now,
        labWorkStartedAt: now,
        labTimerDurationSeconds: durationSeconds,
        labTimerState: "RUNNING",
        labPausedAt: null,
        labDelayStartedAt: null,
        assignedEmployeeId: stage.assignedEmployeeId ?? actorEmployeeId,
      },
    });
    await tx.opticalOrderWorkflowEvent.create({
      data: {
        organizationId: user.organizationId,
        branchId: stage.branchId,
        orderId: stage.orderId,
        stageId: stage.id,
        actorId: user.id,
        actorEmployeeId,
        actorNameSnapshot: user.fullName,
        roleSnapshot: user.roles.join(", "),
        action: "LAB_WORK_VERIFIED_STARTED",
        previousStatus: stage.status,
        newStatus: "IN_PROGRESS",
        notes: "Laboratory confirmed work started — 15:00 cutting countdown started.",
        executionCycle: stage.executionCycle,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "optical_workflow.lab_timer_started",
        entity: "OpticalOrderWorkflowStage",
        entityId: stage.id,
        branchId: stage.branchId,
        metadata: { orderId: stage.orderId, durationSeconds },
      },
    });
  });

  revalidatePath("/my-workspace");
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  return { success: "Laboratory start verified. 15-minute countdown is running." };
}

/**
 * Records either:
 * - TECHNICAL_PROBLEM: stops/pauses the laboratory step until fixed and restarted (creates an issue alert).
 * - NORMAL_DELAY: records the reason and switches to overtime delay counting (+MM:SS).
 */
export async function reportLabDelayAction(input: {
  stageId: string;
  delayType: "TECHNICAL_PROBLEM" | "NORMAL_DELAY";
  reason: string;
}) {
  const parsed = z.object({
    stageId: z.uuid(),
    delayType: z.enum(["TECHNICAL_PROBLEM", "NORMAL_DELAY"]),
    reason: z.string().trim().min(3, "Enter a clear reason for the delay or technical problem.").max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review delay details." };

  const ctx = await resolveLabStageContext(parsed.data.stageId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, prisma, stage, actorEmployeeId } = ctx;

  if (["COMPLETED", "SKIPPED", "NOT_APPLICABLE"].includes(stage.status)) {
    return { error: "This laboratory stage is already completed." };
  }
  if (!stage.labWorkStartedAt) {
    return { error: "Confirm laboratory work started before reporting a delay." };
  }

  const now = new Date();
  const elapsedThisRun = Math.max(0, Math.floor((now.getTime() - stage.labWorkStartedAt.getTime()) / 1000));
  const nextAccumulated = stage.labAccumulatedSeconds + elapsedThisRun;

  await prisma.$transaction(async (tx) => {
    if (parsed.data.delayType === "TECHNICAL_PROBLEM") {
      const issueNumber = `LAB-${new Date().getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
      await tx.opticalOrderWorkflowStage.update({
        where: { id: stage.id },
        data: {
          labTimerState: "PAUSED_TECHNICAL",
          labPausedAt: now,
          labDelayType: "TECHNICAL_PROBLEM",
          labDelayReason: parsed.data.reason,
          labAccumulatedSeconds: nextAccumulated,
        },
      });
      await tx.opticalOrderIssue.create({
        data: {
          organizationId: user.organizationId,
          branchId: stage.branchId,
          orderId: stage.orderId,
          stageId: stage.id,
          issueNumber,
          category: "PROCESS_SYSTEM",
          severity: "HIGH",
          status: "OPEN",
          blockScope: "TASK",
          affectedTaskCodes: [stage.code],
          description: `Technical stop in laboratory: ${parsed.data.reason}`,
          reportedById: user.id,
        },
      });
      await tx.opticalOrderWorkflowEvent.create({
        data: {
          organizationId: user.organizationId,
          branchId: stage.branchId,
          orderId: stage.orderId,
          stageId: stage.id,
          actorId: user.id,
          actorEmployeeId,
          actorNameSnapshot: user.fullName,
          roleSnapshot: user.roles.join(", "),
          action: "LAB_TECHNICAL_STOP",
          previousStatus: stage.status,
          newStatus: stage.status,
          notes: `Laboratory stopped (technical problem): ${parsed.data.reason}`,
          executionCycle: stage.executionCycle,
        },
      });
    } else {
      await tx.opticalOrderWorkflowStage.update({
        where: { id: stage.id },
        data: {
          labTimerState: "DELAYED",
          labDelayType: "NORMAL_DELAY",
          labDelayReason: parsed.data.reason,
          labDelayStartedAt: stage.labDelayStartedAt ?? now,
          labPausedAt: null,
        },
      });
      await tx.opticalOrderWorkflowEvent.create({
        data: {
          organizationId: user.organizationId,
          branchId: stage.branchId,
          orderId: stage.orderId,
          stageId: stage.id,
          actorId: user.id,
          actorEmployeeId,
          actorNameSnapshot: user.fullName,
          roleSnapshot: user.roles.join(", "),
          action: "LAB_DELAY_RECORDED",
          previousStatus: stage.status,
          newStatus: stage.status,
          notes: `Normal delay recorded (overtime counting): ${parsed.data.reason}`,
          executionCycle: stage.executionCycle,
        },
      });
    }

    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: parsed.data.delayType === "TECHNICAL_PROBLEM"
          ? "optical_workflow.lab_technical_stop"
          : "optical_workflow.lab_delay_recorded",
        entity: "OpticalOrderWorkflowStage",
        entityId: stage.id,
        branchId: stage.branchId,
        metadata: {
          orderId: stage.orderId,
          delayType: parsed.data.delayType,
          reason: parsed.data.reason,
        },
      },
    });
  });

  revalidatePath("/my-workspace");
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  return {
    success: parsed.data.delayType === "TECHNICAL_PROBLEM"
      ? "Laboratory stopped until the technical problem is fixed and restarted."
      : "Delay reason recorded. Delay timer is now counting.",
  };
}

/**
 * Restarts the laboratory step & countdown after a technical problem has been resolved.
 */
export async function restartLabAfterFixAction(input: { stageId: string; resolutionNote: string }) {
  const parsed = z.object({
    stageId: z.uuid(),
    resolutionNote: z.string().trim().min(3, "Briefly describe what was fixed.").max(500),
  }).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Provide a resolution note." };

  const ctx = await resolveLabStageContext(parsed.data.stageId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, prisma, stage, actorEmployeeId } = ctx;

  if (stage.labTimerState !== "PAUSED_TECHNICAL") {
    return { error: "This laboratory stage is not stopped for a technical problem." };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.opticalOrderWorkflowStage.update({
      where: { id: stage.id },
      data: {
        labTimerState: "RUNNING",
        labWorkStartedAt: now,
        labPausedAt: null,
        labDelayStartedAt: null,
        labDelayType: null,
        labDelayReason: null,
      },
    });
    await tx.opticalOrderIssue.updateMany({
      where: {
        orderId: stage.orderId,
        stageId: stage.id,
        category: "PROCESS_SYSTEM",
        status: { in: ["OPEN", "UNDER_INVESTIGATION"] },
      },
      data: {
        status: "RESOLVED",
        resolutionNotes: parsed.data.resolutionNote,
        resolvedAt: now,
      },
    });
    await tx.opticalOrderWorkflowEvent.create({
      data: {
        organizationId: user.organizationId,
        branchId: stage.branchId,
        orderId: stage.orderId,
        stageId: stage.id,
        actorId: user.id,
        actorEmployeeId,
        actorNameSnapshot: user.fullName,
        roleSnapshot: user.roles.join(", "),
        action: "LAB_RESTARTED_AFTER_FIX",
        previousStatus: stage.status,
        newStatus: stage.status,
        notes: `Technical issue fixed — laboratory restarted (15:00): ${parsed.data.resolutionNote}`,
        executionCycle: stage.executionCycle,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId: user.organizationId,
        actorId: user.id,
        action: "optical_workflow.lab_restarted_after_fix",
        entity: "OpticalOrderWorkflowStage",
        entityId: stage.id,
        branchId: stage.branchId,
        metadata: { orderId: stage.orderId, resolutionNote: parsed.data.resolutionNote },
      },
    });
  });

  revalidatePath("/my-workspace");
  revalidatePath("/orders");
  revalidatePath("/laboratory");
  return { success: "Technical issue resolved. Laboratory countdown restarted (15:00)." };
}
