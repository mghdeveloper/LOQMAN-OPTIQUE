"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

const policyInput = z.object({
  policyId: z.uuid().optional(), branchId: z.union([z.uuid(), z.literal("")]).optional(), taskType: z.string().trim().min(2).max(60).regex(/^[A-Z_]+$/),
  targetMinutes: z.number().int().min(1).max(525600), pauseSessionTypes: z.array(z.enum(["WAIT_INTERNAL_APPROVAL", "WAIT_SUPPLIER", "WAIT_CUSTOMER", "WAIT_MATERIAL", "WAIT_UNASSIGNED"])).max(5),
  escalationMinutes: z.array(z.number().int().min(0).max(525600)).min(1).max(8), escalationRoleNames: z.array(z.string().trim().min(2).max(80)).max(10),
}).superRefine((value, context) => {
  if (value.escalationMinutes.some((minute, index) => index > 0 && minute <= value.escalationMinutes[index - 1])) context.addIssue({ code: "custom", message: "Escalation thresholds must increase in order." });
});

export async function saveOpticalSlaPolicyAction(input: z.input<typeof policyInput>) {
  const user = await requirePermission("manage_workflows");
  const parsed = policyInput.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Review the SLA policy." };
  const prisma = getPrisma();
  try {
    await prisma.$transaction(async (tx) => {
      const branchId = parsed.data.branchId || null;
      if (branchId) {
        const branch = await tx.branch.findFirst({ where: { id: branchId, organizationId: user.organizationId, ...(user.scopeAllBranches ? {} : { id: { in: user.branchIds } }) }, select: { id: true } });
        if (!branch) throw new Error("Choose a branch in your access scope.");
      }
      const allowedRoles = await tx.role.findMany({ where: { organizationId: user.organizationId, name: { in: parsed.data.escalationRoleNames } }, select: { name: true } });
      if (allowedRoles.length !== new Set(parsed.data.escalationRoleNames).size) throw new Error("Every escalation role must belong to your organization.");
      let policyId = parsed.data.policyId;
      if (policyId) {
        const changed = await tx.opticalSlaPolicy.updateMany({ where: { id: policyId, organizationId: user.organizationId, ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }) }, data: { branchId, taskType: parsed.data.taskType, targetMinutes: parsed.data.targetMinutes, pauseSessionTypes: parsed.data.pauseSessionTypes, escalationMinutes: parsed.data.escalationMinutes, escalationRoleCodes: parsed.data.escalationRoleNames, isActive: true } });
        if (changed.count !== 1) throw new Error("SLA policy was not found in your scope.");
      } else {
        const created = await tx.opticalSlaPolicy.create({ data: { organizationId: user.organizationId, branchId, taskType: parsed.data.taskType, targetMinutes: parsed.data.targetMinutes, pauseSessionTypes: parsed.data.pauseSessionTypes, escalationMinutes: parsed.data.escalationMinutes, escalationRoleCodes: parsed.data.escalationRoleNames }, select: { id: true } });
        policyId = created.id;
      }
      await tx.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, branchId, action: "optical_sla.policy_saved", entity: "OpticalSlaPolicy", entityId: policyId, roleSnapshot: user.roles.join(", "), actionSource: "WORKFLOW_CENTER", metadata: { taskType: parsed.data.taskType, targetMinutes: parsed.data.targetMinutes, pauseSessionTypes: parsed.data.pauseSessionTypes, escalationMinutes: parsed.data.escalationMinutes, escalationRoleNames: parsed.data.escalationRoleNames } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { error: "SLA policy changed concurrently. Refresh and retry." };
    if (error instanceof Error && /branch in your access|escalation role|policy was not found/.test(error.message)) return { error: error.message };
    throw error;
  }
  revalidatePath("/workflow-center");
  return { success: "SLA policy saved." };
}

export async function deactivateOpticalSlaPolicyAction(policyId: string) {
  const user = await requirePermission("manage_workflows");
  const parsed = z.uuid().safeParse(policyId);
  if (!parsed.success) return { error: "Choose a valid SLA policy." };
  const prisma = getPrisma();
  const changed = await prisma.opticalSlaPolicy.updateMany({ where: { id: parsed.data, organizationId: user.organizationId, ...(user.scopeAllBranches ? {} : { OR: [{ branchId: null }, { branchId: { in: user.branchIds } }] }), isActive: true }, data: { isActive: false } });
  if (changed.count !== 1) return { error: "Active SLA policy was not found in your scope." };
  await prisma.auditLog.create({ data: { organizationId: user.organizationId, actorId: user.id, action: "optical_sla.policy_deactivated", entity: "OpticalSlaPolicy", entityId: parsed.data, roleSnapshot: user.roles.join(", "), actionSource: "WORKFLOW_CENTER" } });
  revalidatePath("/workflow-center");
  return { success: "SLA policy deactivated and retained in history." };
}
