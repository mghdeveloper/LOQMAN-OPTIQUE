import { Prisma } from "@prisma/client";
import {
  createDefaultStageDependencies,
  evaluateOpticalWorkflowStage,
  isOpticalWorkflowStageOutputDependency,
  type OpticalWorkflowDependencyDefinition,
  type OpticalWorkflowStageEvaluation,
} from "@/lib/optical-workflow";
import { STAGE_CODE_TO_PERMISSION } from "@/lib/optical-workflow-permissions";
import { hasPassedLaboratoryQualityCheck } from "@/lib/laboratory-qc";
import { opticalIssueBlockingReason, type OpticalIssueImpactSnapshot } from "@/lib/optical-issue-impact";
import { applyInAppNotificationPreferences } from "@/lib/notification-policy";

type Tx = Prisma.TransactionClient;
type DependencyRecord = Record<string, unknown>;

function jsonObject(value: Prisma.JsonValue | null | undefined): DependencyRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as DependencyRecord : null;
}

function readDependencies(value: Prisma.JsonValue | null | undefined, code: string, legacyCodes: Prisma.JsonValue): OpticalWorkflowDependencyDefinition[] {
  if (Array.isArray(value)) {
    const saved = value.filter((entry): entry is Prisma.JsonObject => Boolean(entry && typeof entry === "object" && !Array.isArray(entry)));
    if (saved.length) {
      return (saved as unknown as OpticalWorkflowDependencyDefinition[])
        .filter((dependency) => !isOpticalWorkflowStageOutputDependency(code, dependency.sourceType));
    }
  }
  const legacy = Array.isArray(legacyCodes) ? legacyCodes.filter((entry): entry is string => typeof entry === "string") : [];
  return createDefaultStageDependencies(code, legacy);
}

function recordHasCondition(record: DependencyRecord | null, condition: OpticalWorkflowDependencyDefinition["condition"]) {
  if (!condition) return Boolean(record);
  const value = record?.[condition.field];
  if (condition.operator === "EXISTS") return value !== null && value !== undefined && value !== "";
  if (condition.operator === "EQ") return value === condition.value;
  if (condition.operator === "GTE") return typeof value === "number" && typeof condition.value === "number" && value >= condition.value;
  return false;
}

async function resolveDependency(tx: Tx, order: {
  id: string;
  status: string;
  total: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  branchId: string;
}, stages: Array<{ id: string; code: string; status: string; branchId: string; dependencySnapshot: Prisma.JsonValue; dependsOnCodes: Prisma.JsonValue }>, dependency: OpticalWorkflowDependencyDefinition) {
  if (["REQUIRES_COMPLETION", "REQUIRES_APPROVAL", "REQUIRES_EXISTENCE"].includes(dependency.type) && dependency.sourceType === "TASK") {
    const source = stages.find((stage) => stage.code === dependency.sourceKey);
    const satisfied = dependency.type === "REQUIRES_EXISTENCE"
      ? Boolean(source)
      : Boolean(source && ["COMPLETED", "SKIPPED"].includes(source.status));
    return { satisfied, recordId: source?.id ?? null };
  }

  if (dependency.type === "REQUIRES_PAYMENT" || dependency.sourceKey === "CUSTOMER_PAYMENT") {
    return { satisfied: order.paidAmount.greaterThanOrEqualTo(order.total), recordId: order.id };
  }
  if (dependency.type === "REQUIRES_CUSTOMER_CONFIRMATION" || dependency.sourceKey === "CUSTOMER_HANDOVER") {
    const custody = await tx.opticalCustodyEvent.findFirst({
      where: { orderId: order.id, eventType: "CUSTOMER_HANDOVER", status: "CONFIRMED" },
      select: { id: true },
    });
    return { satisfied: Boolean(custody), recordId: custody?.id ?? null };
  }
  if (dependency.type === "REQUIRES_ISSUE_RESOLUTION" || dependency.sourceType === "ISSUE") {
    const issue = await tx.opticalOrderIssue.findFirst({
      where: {
        orderId: order.id,
        status: { notIn: ["RESOLVED", "VERIFIED", "CLOSED"] },
        ...(dependency.sourceKey !== "ORDER" ? { stage: { code: dependency.sourceKey } } : {}),
      },
      select: { id: true },
    });
    return { satisfied: !issue, recordId: issue?.id ?? null };
  }
  if (dependency.type === "REQUIRES_DOCUMENT" || dependency.sourceType === "DOCUMENT") {
    const document = await tx.opticalWorkflowDocument.findFirst({
      where: { orderId: order.id, category: dependency.sourceKey },
      select: { id: true },
      orderBy: { uploadedAt: "desc" },
    });
    return { satisfied: Boolean(document), recordId: document?.id ?? null };
  }
  if (dependency.sourceType === "INSURANCE") {
    const claim = await tx.insuranceClaimRequest.findFirst({
      where: { opticalOrderId: order.id, ...(dependency.type === "REQUIRES_APPROVAL" ? { status: "COMPLETED" } : {}) },
      select: { id: true, status: true },
      orderBy: { requestedAt: "desc" },
    });
    return { satisfied: recordHasCondition(claim as DependencyRecord | null, dependency.condition) || Boolean(claim && dependency.type !== "REQUIRES_APPROVAL"), recordId: claim?.id ?? null };
  }
  if (dependency.sourceType === "PURCHASE_ORDER") {
    const [requirements, unregisteredRequest] = await Promise.all([
      tx.lensProcurementRequirement.findMany({
        where: { opticalOrderId: order.id, status: { not: "CANCELLED" } },
        select: {
          id: true,
          status: true,
          quantity: true,
          receivedAt: true,
          verifiedSpecifications: true,
          purchaseOrder: { select: { id: true, status: true, items: { select: { productId: true, quantityReceived: true } } } },
        },
      }),
      tx.unregisteredLensProcurementRequest.findFirst({
        where: { opticalOrderId: order.id, status: { not: "CANCELLED" } },
        select: { id: true, status: true },
      }),
    ]);
    const matches = requirements.filter((requirement) => !dependency.sourceRecordId || requirement.purchaseOrder?.id === dependency.sourceRecordId);
    const registeredSatisfied = matches.length > 0 && matches.every((requirement) => {
      if (dependency.type === "REQUIRES_APPROVAL") return Boolean(requirement.purchaseOrder && ["APPROVED", "PARTIALLY_RECEIVED", "RECEIVED"].includes(requirement.purchaseOrder.status));
      if (dependency.type === "REQUIRES_VERIFICATION") {
        const verification = jsonObject(requirement.verifiedSpecifications as Prisma.JsonValue | null);
        return requirement.status === "RECEIVED" && verification?.decision === "ACCEPTED";
      }
      if (dependency.type === "REQUIRES_QUANTITY") return Boolean(requirement.purchaseOrder?.items.some((item) => item.quantityReceived >= requirement.quantity));
      return requirement.status === "RECEIVED" && requirement.receivedAt !== null;
    });
    const unregisteredSatisfied = Boolean(unregisteredRequest) && (
      dependency.type === "REQUIRES_APPROVAL" || dependency.type === "REQUIRES_QUANTITY"
        ? ["ORDERED", "RECEIVED"].includes(unregisteredRequest!.status)
        : unregisteredRequest!.status === "RECEIVED"
    );
    const satisfied = unregisteredRequest
      ? (!requirements.length || registeredSatisfied) && unregisteredSatisfied
      : registeredSatisfied;
    return {
      satisfied,
      recordId: matches.find((requirement) => requirement.purchaseOrder?.id)?.purchaseOrder?.id
        ?? matches[0]?.id
        ?? unregisteredRequest?.id
        ?? null,
    };
  }
  if (dependency.sourceType === "LAB") {
    const job = await tx.labJob.findFirst({ where: { orderId: order.id }, select: { id: true, status: true, qualityCheck: true }, orderBy: { createdAt: "desc" } });
    const quality = jsonObject(job?.qualityCheck as Prisma.JsonValue | null);
    const checkPassed = hasPassedLaboratoryQualityCheck(quality as unknown as Parameters<typeof hasPassedLaboratoryQualityCheck>[0]);
    const satisfied = dependency.type === "REQUIRES_VERIFICATION" ? checkPassed : Boolean(job && job.status === "READY");
    return { satisfied: satisfied && recordHasCondition(job as DependencyRecord | null, dependency.condition), recordId: job?.id ?? null };
  }
  if (dependency.type === "REQUIRES_CONDITION") {
    return { satisfied: recordHasCondition({ status: order.status, branchId: order.branchId }, dependency.condition), recordId: order.id };
  }
  if (dependency.type === "REQUIRES_EXISTENCE") return { satisfied: dependency.sourceRecordId !== undefined, recordId: dependency.sourceRecordId ?? null };
  return { satisfied: dependency.type === "OPTIONAL_DEPENDENCY", recordId: null };
}

function affectedStageIds(
  stages: Array<{ id: string; code: string; dependencySnapshot: Prisma.JsonValue; dependsOnCodes: Prisma.JsonValue }>,
  changedSources?: readonly string[],
) {
  if (!changedSources?.length) return new Set(stages.map(({ id }) => id));
  const affected = new Set<string>();
  const changed = new Set(changedSources);
  for (const stage of stages) {
    const hasSelfOutputDependency = Array.isArray(stage.dependencySnapshot) && stage.dependencySnapshot.some((entry) =>
      entry && typeof entry === "object" && !Array.isArray(entry)
      && typeof entry.sourceType === "string"
      && isOpticalWorkflowStageOutputDependency(stage.code, entry.sourceType as OpticalWorkflowDependencyDefinition["sourceType"])
    );
    if (hasSelfOutputDependency) {
      affected.add(stage.id);
      changed.add(`TASK:${stage.code}`);
    }
  }
  if ([...changed].some((source) => source.startsWith("ISSUE:"))) {
    for (const stage of stages) affected.add(stage.id);
  }
  let madeProgress = true;
  while (madeProgress) {
    madeProgress = false;
    for (const stage of stages) {
      if (affected.has(stage.id)) continue;
      const dependencies = readDependencies(stage.dependencySnapshot, stage.code, stage.dependsOnCodes);
      if (dependencies.some((dependency) => changed.has(`${dependency.sourceType}:${dependency.sourceKey}`) || (dependency.sourceType === "TASK" && affected.has(stages.find((source) => source.code === dependency.sourceKey)?.id ?? "")))) {
        affected.add(stage.id);
        changed.add(`TASK:${stage.code}`);
        madeProgress = true;
      }
    }
  }
  return affected;
}

/** Re-evaluate only stages whose dependency sources changed and their downstream dependants. */
export async function recalculateOpticalWorkflowReadiness(
  tx: Tx,
  orderId: string,
  changedSources?: readonly string[],
): Promise<OpticalWorkflowStageEvaluation[]> {
  const order = await tx.opticalOrder.findUnique({
    where: { id: orderId },
    select: { id: true, organizationId: true, branchId: true, status: true, total: true, paidAmount: true },
  });
  if (!order) return [];
  const stages = await tx.opticalOrderWorkflowStage.findMany({
    where: { orderId },
    select: { id: true, code: true, label: true, status: true, branchId: true, dueAt: true, executionCycle: true, assignedEmployee: { select: { userId: true } }, assignedDepartmentId: true, assignedRoleId: true, dependencySnapshot: true, dependsOnCodes: true, dependencyEvaluation: true },
    orderBy: { sequence: "asc" },
  });
  const targetIds = affectedStageIds(stages, changedSources);
  if (!targetIds.size) return [];
  const operationalIssues = await tx.opticalOrderIssue.findMany({
    where: { orderId, status: { notIn: ["VERIFIED", "CLOSED", "CANCELLED", "REJECTED_AS_INVALID"] } },
    select: { id: true, issueNumber: true, category: true, severity: true, status: true, description: true, blockScope: true, stageId: true, affectedResources: true, affectedTaskCodes: true },
  });
  const completedCodes = new Set(stages.filter(({ status }) => ["COMPLETED", "SKIPPED"].includes(status)).map(({ code }) => code));
  const output: OpticalWorkflowStageEvaluation[] = [];
  for (const stage of stages) {
    if (!targetIds.has(stage.id)) continue;
    const definitions = readDependencies(stage.dependencySnapshot, stage.code, stage.dependsOnCodes);
    const dependencies: OpticalWorkflowDependencyDefinition[] = [];
    for (const definition of definitions) {
      if (definition.state === "OVERRIDDEN" && (!definition.overrideExpiresAt || new Date(definition.overrideExpiresAt).getTime() > Date.now())) {
        dependencies.push(definition);
        continue;
      }
      if (definition.type === "OPTIONAL_DEPENDENCY") {
        const result = await resolveDependency(tx, order, stages, definition);
        dependencies.push({ ...definition, state: result.satisfied ? "SATISFIED" : "OPTIONAL_MISSING", resolvedRecordId: result.recordId, evaluatedAt: new Date().toISOString() });
        continue;
      }
      const result = await resolveDependency(tx, order, stages, definition);
      dependencies.push({
        ...definition,
        state: result.satisfied ? "SATISFIED" : "MISSING",
        resolvedRecordId: result.recordId,
        evaluatedAt: new Date().toISOString(),
      });
    }
    const blockedReason = opticalIssueBlockingReason(operationalIssues as OpticalIssueImpactSnapshot[], { id: stage.id, code: stage.code });
    const base = evaluateOpticalWorkflowStage({
      stageCode: stage.code,
      persistedStatus: stage.status,
      dependencies,
      completedTaskCodes: completedCodes,
      blockedReason,
      orderCancelled: order.status === "CANCELLED" || order.status === "DELIVERED",
      executionCycle: stage.executionCycle,
    });
    const evaluation = { ...base, dependencies };
    output.push(evaluation);
    const data: Prisma.OpticalOrderWorkflowStageUpdateManyMutationInput = { dependencyEvaluation: evaluation as unknown as Prisma.InputJsonValue };
    if (stage.status === "BLOCKED" && evaluation.state === "READY") {
      data.status = "READY";
      if (!stage.dueAt) data.dueAt = new Date(Date.now() + 3 * 86400000);
    }
    if (["READY", "IN_PROGRESS"].includes(stage.status) && ["LOCKED", "WAITING_EXTERNAL", "WAITING_APPROVAL", "BLOCKED"].includes(evaluation.state)) data.status = "BLOCKED";
    if (stage.status === "READY" && !stage.dependencyEvaluation) data.status = evaluation.state === "READY" ? "READY" : "BLOCKED";
    const changed = await tx.opticalOrderWorkflowStage.updateMany({ where: { id: stage.id, orderId, status: stage.status }, data });
    if (changed.count && data.status && data.status !== stage.status) {
      const event = await tx.opticalOrderWorkflowEvent.create({
        data: {
          organizationId: order.organizationId,
          branchId: stage.branchId,
          orderId,
          stageId: stage.id,
          actorNameSnapshot: "Workflow engine",
          action: data.status === "READY" ? "STAGE_BECAME_READY" : "STAGE_BLOCKED_BY_DEPENDENCY",
          previousStatus: stage.status,
          newStatus: String(data.status),
          notes: data.status === "READY" ? "All required workflow dependencies are now satisfied." : readinessMessage(evaluation),
        },
        select: { id: true },
      });
      if (data.status === "READY" || data.status === "BLOCKED") {
        const departmentEmployees = stage.assignedDepartmentId
          ? await tx.employee.findMany({
              where: { branchId: stage.branchId, status: "ACTIVE", departmentId: stage.assignedDepartmentId, userId: { not: null }, branch: { organizationId: order.organizationId }, user: { status: "ACTIVE", organizationId: order.organizationId } },
              select: { userId: true },
            })
          : [];
        const roleUsers = stage.assignedRoleId
          ? await tx.userRole.findMany({ where: { roleId: stage.assignedRoleId, role: { organizationId: order.organizationId }, user: { status: "ACTIVE", organizationId: order.organizationId } }, select: { userId: true } })
          : [];
        const requiredPermission = STAGE_CODE_TO_PERMISSION[stage.code];
        const permissionUsers = requiredPermission
          ? await tx.user.findMany({
              where: {
                organizationId: order.organizationId,
                status: "ACTIVE",
                OR: [
                  { roles: { some: { role: { permissions: { some: { permission: { code: requiredPermission } } } } } } },
                  { permissionOverrides: { some: { granted: true, permission: { code: requiredPermission } } } },
                ],
              },
              select: { id: true },
            })
          : [];
        const notificationType = data.status === "READY" ? "optical_workflow.stage_ready" : "optical_workflow.stage_blocked";
        const recipients = await applyInAppNotificationPreferences(tx, order.organizationId, notificationType, [...new Set([
          stage.assignedEmployee?.userId,
          ...departmentEmployees.map(({ userId }) => userId),
          ...roleUsers.map(({ userId }) => userId),
          ...permissionUsers.map(({ id }) => id),
        ].filter((userId): userId is string => Boolean(userId)))]);
        if (recipients.length) await tx.userNotification.createMany({
          data: recipients.map((userId) => ({
            organizationId: order.organizationId,
            branchId: stage.branchId,
            userId,
            type: notificationType,
            title: data.status === "READY" ? "Optical workflow task is ready" : "Optical workflow task is blocked",
            message: data.status === "READY" ? `${stage.code}: required dependencies are satisfied.` : `${stage.code}: ${readinessMessage(evaluation) ?? "A required dependency or issue is blocking this step."}`,
            href: `/my-workspace#optical-order-${order.id}`,
            sourceId: event.id,
          })),
          skipDuplicates: true,
        });
      }
    }
  }
  return output;
}

export function readinessMessage(evaluation: OpticalWorkflowStageEvaluation | null | undefined) {
  if (!evaluation?.reasons.length) return null;
  return evaluation.reasons.map(({ explanation }) => explanation).join("; ");
}
