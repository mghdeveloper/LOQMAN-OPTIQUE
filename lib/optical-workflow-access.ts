import { Prisma } from "@prisma/client";

type WorkflowDocumentReader = Pick<Prisma.TransactionClient, "opticalWorkflowDocument">;
type WorkflowStageReader = Pick<Prisma.TransactionClient, "opticalOrderWorkflowStage">;

export function employeeAssignedWorkflowStageWhere(input: {
  orderId: string;
  employeeId: string;
  stageId?: string;
  stageCodes?: string[];
}): Prisma.OpticalOrderWorkflowStageWhereInput {
  return {
    orderId: input.orderId,
    assignedEmployeeId: input.employeeId,
    ...(input.stageId ? { id: input.stageId } : {}),
    ...(input.stageCodes ? { code: { in: input.stageCodes } } : {}),
  };
}

export function canActOnOpticalWorkflowStage(input: {
  userId: string;
  employeeId: string | null;
  assignedEmployeeId: string | null;
  branchManagerUserId: string | null;
  isSupervisor: boolean;
  workspaceOnly: boolean;
  hasStepPermission?: boolean;
}) {
  if (input.hasStepPermission === false) return false;
  if (input.hasStepPermission === true) return true;
  if (input.workspaceOnly) return Boolean(input.employeeId && input.employeeId === input.assignedEmployeeId);
  return input.isSupervisor
    || input.userId === input.branchManagerUserId
    || Boolean(input.employeeId && input.employeeId === input.assignedEmployeeId);
}

export function canViewOpticalWorkflowDocuments(user: { roles: readonly string[]; permissions: ReadonlySet<string> }) {
  return user.roles.includes("Super Administrator")
    || user.permissions.has("view_optical_workflow")
    || user.permissions.has("manage_optical_workflow")
    || [...user.permissions].some((code) => code.startsWith("workflow_step_"));
}

export function findAccessibleOpticalWorkflowDocument(
  reader: WorkflowDocumentReader,
  input: { id: string; organizationId: string; scopeAllBranches: boolean; branchIds: string[] },
) {
  return reader.opticalWorkflowDocument.findFirst({
    where: {
      id: input.id,
      organizationId: input.organizationId,
      branch: input.scopeAllBranches ? {} : { id: { in: input.branchIds } },
    },
    select: { id: true, orderId: true, stageId: true, branchId: true, branchTransferId: true, category: true, storageKey: true, originalName: true, mediaType: true, byteSize: true, sha256: true, organizationId: true },
  });
}

export function findAccessibleOpticalWorkflowStage(
  reader: WorkflowStageReader,
  input: { id: string; organizationId: string; scopeAllBranches: boolean; branchIds: string[] },
) {
  return reader.opticalOrderWorkflowStage.findFirst({
    where: {
      id: input.id,
      organizationId: input.organizationId,
      branch: input.scopeAllBranches ? {} : { id: { in: input.branchIds } },
      order: { status: { not: "CANCELLED" } },
    },
    select: {
      id: true,
      orderId: true,
      branchId: true,
      code: true,
      label: true,
      status: true,
      required: true,
      assignedEmployeeId: true,
      assignedDepartment: true,
      assignedDepartmentId: true,
      assignedRoleId: true,
      dependsOnCodes: true,
      dependencySnapshot: true,
      executionCycle: true,
      notApplicableReason: true,
      dueAt: true,
      startedAt: true,
      checklistSnapshot: true,
      labWorkStartedAt: true,
      labTimerDurationSeconds: true,
      labTimerState: true,
      labPausedAt: true,
      labDelayReason: true,
      labDelayType: true,
      labDelayStartedAt: true,
      labAccumulatedSeconds: true,
      order: {
        select: {
          number: true,
          status: true,
          customerId: true,
          prescriptionId: true,
          prescriptionSnapshot: true,
          lensOrderDetails: true,
          total: true,
          paidAmount: true,
          isHubOrder: true,
          warrantyIncluded: true,
          warrantyDetails: true,
          warrantyExpiresAt: true,
          workflowTemplateSnapshot: true,
          assignedEmployee: { select: { userId: true } },
          branch: { select: { manager: { select: { userId: true } }, isMainHub: true } },
        },
      },
      branch: { select: { isMainHub: true, manager: { select: { userId: true } } } },
      assignedEmployee: { select: { userId: true, fullName: true, employeeNumber: true, user: { select: { fullName: true } } } },
      assignedRole: { select: { id: true, name: true } },
      assignedDepartmentRecord: { select: { id: true, name: true } },
    },
  });
}
