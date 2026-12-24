import { Prisma } from "@prisma/client";

export type OpticalWorkflowStageSeed = {
  code: string;
  label: string;
  sequence: number;
  required: boolean;
  dependsOnCodes: string[];
  status: "BLOCKED" | "READY" | "COMPLETED";
};

export type OpticalWorkflowStagePolicy = {
  dueDays?: number;
  escalationAfterDays?: number;
  idleAfterHours?: number;
  departmentId?: string;
  roleId?: string;
  notifyDepartment?: boolean;
  notifyBranchManager?: boolean;
};

export const OPTICAL_WORKFLOW_STAGE_CODES = [
  "DOCUMENT_PREPARATION",
  "FRAME_REQUEST",
  "INSURANCE_PROCESSING",
  "LENS_PROCUREMENT",
  "ACCESSORIES",
  "ASSEMBLY",
  "FINAL_QUALITY_CONTROL",
  "READY_FOR_CUSTOMER",
  "CUSTOMER_NOTIFICATION",
  "DELIVERED",
] as const;

export const HUB_SPOKE_WORKFLOW_STAGE_CODES = [
  "ORDER_REGISTRATION",
  "DOCUMENT_PREPARATION",
  "FRAME_REQUEST",
  "OUTBOUND_DELIVERY",
  "MAIN_BRANCH_RECEPTION",
  "LENS_SPECS_FORWARD",
  "LENS_SUPPLIER_ORDER",
  "LENS_VERIFICATION",
  "LAB_CUTTING_FITTING",
  "FINAL_ASSEMBLY",
  "FINAL_QC",
  "RETURN_DELIVERY",
  "BRANCH_RECEPTION",
  "INSURANCE_PROCESSING",
  "CUSTOMER_DELIVERY",
] as const;

export type WorkflowMode = "STANDARD" | "HUB_SPOKE";

export const ALL_WORKFLOW_STAGE_CODES = [
  ...new Set([...OPTICAL_WORKFLOW_STAGE_CODES, ...HUB_SPOKE_WORKFLOW_STAGE_CODES]),
] as const;

/**
 * Human-readable labels and short instructions for every workflow stage.
 */
export const WORKFLOW_STAGE_LABELS: Record<string, string> = {
  ORDER_REGISTRATION: "Order intake",
  DOCUMENT_PREPARATION: "Form, photos & warranty",
  FRAME_REQUEST: "Frame sourcing",
  OUTBOUND_DELIVERY: "Delivery to main branch",
  MAIN_BRANCH_RECEPTION: "Main branch reception",
  LENS_SPECS_FORWARD: "Send lens specs to coordinator",
  LENS_SUPPLIER_ORDER: "Order lenses from supplier",
  LENS_VERIFICATION: "Verify arrived lenses",
  LAB_CUTTING_FITTING: "Lab queue, cutting & fitting",
  FINAL_ASSEMBLY: "Final assembly, cleaning & case",
  FINAL_QC: "Final quality inspection",
  RETURN_DELIVERY: "Return delivery to branch",
  BRANCH_RECEPTION: "Branch arrival confirmation",
  INSURANCE_PROCESSING: "Insurance documentation",
  LENS_PROCUREMENT: "Lens procurement and inspection",
  ACCESSORIES: "Optional accessories used",
  ASSEMBLY: "Assembly and fitting",
  FINAL_QUALITY_CONTROL: "Final quality control",
  READY_FOR_CUSTOMER: "Ready for customer",
  CUSTOMER_NOTIFICATION: "Customer notification",
  CUSTOMER_DELIVERY: "Customer handover & payment",
  DELIVERED: "Delivered to customer",
};

/**
 * Builds the real-life enterprise hub-and-spoke workflow matching the 7-branch model:
 * - Main branch orders automatically skip OUTBOUND_DELIVERY, RETURN_DELIVERY, and BRANCH_RECEPTION.
 * - Lens orders include LENS_SPECS_FORWARD -> LENS_SUPPLIER_ORDER -> LENS_VERIFICATION before lab cutting.
 * - Warranty & insurance are integrated with intake and customer handover.
 */
export function createHubSpokeWorkflowStages(options: {
  isMainHubOrigin: boolean;
  requiresFrame: boolean;
  requiresInsurance: boolean;
  requiresLens: boolean;
  requiresAccessories: boolean;
}): OpticalWorkflowStageSeed[] {
  const stages: OpticalWorkflowStageSeed[] = [
    {
      code: "ORDER_REGISTRATION",
      label: WORKFLOW_STAGE_LABELS.ORDER_REGISTRATION,
      sequence: 10,
      required: true,
      dependsOnCodes: [],
      status: "COMPLETED",
    },
    {
      code: "DOCUMENT_PREPARATION",
      label: WORKFLOW_STAGE_LABELS.DOCUMENT_PREPARATION,
      sequence: 20,
      required: true,
      dependsOnCodes: ["ORDER_REGISTRATION"],
      status: "READY",
    },
  ];

  const afterDocs: string[] = ["DOCUMENT_PREPARATION"];
  if (options.requiresFrame) {
    stages.push({
      code: "FRAME_REQUEST",
      label: WORKFLOW_STAGE_LABELS.FRAME_REQUEST,
      sequence: 25,
      required: true,
      dependsOnCodes: ["DOCUMENT_PREPARATION"],
      status: "BLOCKED",
    });
    afterDocs.push("FRAME_REQUEST");
  }

  let beforeMainReception = afterDocs;
  if (!options.isMainHubOrigin) {
    stages.push({
      code: "OUTBOUND_DELIVERY",
      label: WORKFLOW_STAGE_LABELS.OUTBOUND_DELIVERY,
      sequence: 30,
      required: true,
      dependsOnCodes: [...afterDocs],
      status: "BLOCKED",
    });
    beforeMainReception = ["OUTBOUND_DELIVERY"];
  }

  stages.push({
    code: "MAIN_BRANCH_RECEPTION",
    label: WORKFLOW_STAGE_LABELS.MAIN_BRANCH_RECEPTION,
    sequence: 40,
    required: true,
    dependsOnCodes: beforeMainReception,
    status: "BLOCKED",
  });

  let beforeLab = ["MAIN_BRANCH_RECEPTION"];
  if (options.requiresLens) {
    stages.push(
      {
        code: "LENS_SPECS_FORWARD",
        label: WORKFLOW_STAGE_LABELS.LENS_SPECS_FORWARD,
        sequence: 50,
        required: true,
        dependsOnCodes: ["MAIN_BRANCH_RECEPTION"],
        status: "BLOCKED",
      },
      {
        code: "LENS_SUPPLIER_ORDER",
        label: WORKFLOW_STAGE_LABELS.LENS_SUPPLIER_ORDER,
        sequence: 60,
        required: true,
        dependsOnCodes: ["LENS_SPECS_FORWARD"],
        status: "BLOCKED",
      },
      {
        code: "LENS_VERIFICATION",
        label: WORKFLOW_STAGE_LABELS.LENS_VERIFICATION,
        sequence: 70,
        required: true,
        dependsOnCodes: ["LENS_SUPPLIER_ORDER"],
        status: "BLOCKED",
      },
    );
    beforeLab = ["LENS_VERIFICATION"];
  }

  stages.push(
    {
      code: "LAB_CUTTING_FITTING",
      label: WORKFLOW_STAGE_LABELS.LAB_CUTTING_FITTING,
      sequence: 80,
      required: true,
      dependsOnCodes: beforeLab,
      status: "BLOCKED",
    },
    {
      code: "FINAL_ASSEMBLY",
      label: WORKFLOW_STAGE_LABELS.FINAL_ASSEMBLY,
      sequence: 90,
      required: true,
      dependsOnCodes: ["LAB_CUTTING_FITTING"],
      status: "BLOCKED",
    },
    {
      code: "FINAL_QC",
      label: WORKFLOW_STAGE_LABELS.FINAL_QC,
      sequence: 100,
      required: true,
      dependsOnCodes: ["FINAL_ASSEMBLY"],
      status: "BLOCKED",
    },
  );

  let beforeCustomerDelivery = ["FINAL_QC"];
  if (!options.isMainHubOrigin) {
    stages.push(
      {
        code: "RETURN_DELIVERY",
        label: WORKFLOW_STAGE_LABELS.RETURN_DELIVERY,
        sequence: 110,
        required: true,
        dependsOnCodes: ["FINAL_QC"],
        status: "BLOCKED",
      },
      {
        code: "BRANCH_RECEPTION",
        label: WORKFLOW_STAGE_LABELS.BRANCH_RECEPTION,
        sequence: 120,
        required: true,
        dependsOnCodes: ["RETURN_DELIVERY"],
        status: "BLOCKED",
      },
    );
    beforeCustomerDelivery = ["BRANCH_RECEPTION"];
  }

  if (options.requiresInsurance) {
    stages.push({
      code: "INSURANCE_PROCESSING",
      label: WORKFLOW_STAGE_LABELS.INSURANCE_PROCESSING,
      sequence: 125,
      required: true,
      dependsOnCodes: [...beforeCustomerDelivery],
      status: "BLOCKED",
    });
    beforeCustomerDelivery = [...beforeCustomerDelivery, "INSURANCE_PROCESSING"];
  }

  stages.push({
    code: "CUSTOMER_DELIVERY",
    label: WORKFLOW_STAGE_LABELS.CUSTOMER_DELIVERY,
    sequence: 130,
    required: true,
    dependsOnCodes: beforeCustomerDelivery,
    status: "BLOCKED",
  });

  return stages;
}

export function getOpticalWorkflowStagePolicy(
  policies: Prisma.JsonValue | null | undefined,
  code: string,
): OpticalWorkflowStagePolicy {
  if (!policies || typeof policies !== "object" || Array.isArray(policies)) return {};
  const policy = policies[code];
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) return {};
  const result: OpticalWorkflowStagePolicy = {};
  if (typeof policy.dueDays === "number" && Number.isInteger(policy.dueDays) && policy.dueDays >= 0 && policy.dueDays <= 365) result.dueDays = policy.dueDays;
  if (typeof policy.escalationAfterDays === "number" && Number.isInteger(policy.escalationAfterDays) && policy.escalationAfterDays >= 1 && policy.escalationAfterDays <= 365) result.escalationAfterDays = policy.escalationAfterDays;
  if (typeof policy.idleAfterHours === "number" && Number.isInteger(policy.idleAfterHours) && policy.idleAfterHours >= 1 && policy.idleAfterHours <= 8760) result.idleAfterHours = policy.idleAfterHours;
  if (typeof policy.departmentId === "string" && policy.departmentId) result.departmentId = policy.departmentId;
  if (typeof policy.roleId === "string" && policy.roleId) result.roleId = policy.roleId;
  if (typeof policy.notifyDepartment === "boolean") result.notifyDepartment = policy.notifyDepartment;
  if (typeof policy.notifyBranchManager === "boolean") result.notifyBranchManager = policy.notifyBranchManager;
  return result;
}

export function createOpticalWorkflowStages(options: {
  requiresFrame: boolean;
  requiresInsurance: boolean;
  requiresLens: boolean;
  requiresAccessories: boolean;
}): OpticalWorkflowStageSeed[] {
  const stages: OpticalWorkflowStageSeed[] = [
    { code: "ORDER_REGISTRATION", label: "Order registration", sequence: 10, required: true, dependsOnCodes: [], status: "COMPLETED" },
    { code: "DOCUMENT_PREPARATION", label: "Document preparation", sequence: 20, required: true, dependsOnCodes: ["ORDER_REGISTRATION"], status: "READY" },
  ];

  const componentStages: { code: string; label: string; sequence: number; required: boolean }[] = [];
  if (options.requiresFrame) componentStages.push({ code: "FRAME_REQUEST", label: "Frame production and inspection", sequence: 30, required: true });
  if (options.requiresInsurance) componentStages.push({ code: "INSURANCE_PROCESSING", label: "Insurance processing", sequence: 40, required: true });
  if (options.requiresLens) componentStages.push({ code: "LENS_PROCUREMENT", label: "Lens procurement and inspection", sequence: 50, required: true });
  if (options.requiresAccessories) componentStages.push({ code: "ACCESSORIES", label: "Optional accessories used", sequence: 60, required: false });

  for (const stage of componentStages) {
    stages.push({
      ...stage,
      required: stage.required,
      dependsOnCodes: ["DOCUMENT_PREPARATION"],
      status: "BLOCKED",
    });
  }

  const requiredBeforeAssembly = ["DOCUMENT_PREPARATION", ...componentStages.filter(({ required }) => required).map(({ code }) => code)];
  stages.push(
    { code: "ASSEMBLY", label: "Assembly and fitting", sequence: 70, required: true, dependsOnCodes: requiredBeforeAssembly, status: "BLOCKED" },
    { code: "FINAL_QUALITY_CONTROL", label: "Final quality control", sequence: 80, required: true, dependsOnCodes: ["ASSEMBLY"], status: "BLOCKED" },
    { code: "READY_FOR_CUSTOMER", label: "Ready for customer", sequence: 90, required: true, dependsOnCodes: ["FINAL_QUALITY_CONTROL"], status: "BLOCKED" },
    { code: "CUSTOMER_NOTIFICATION", label: "Customer notification", sequence: 100, required: true, dependsOnCodes: ["READY_FOR_CUSTOMER"], status: "BLOCKED" },
    { code: "DELIVERED", label: "Delivered to customer", sequence: 110, required: true, dependsOnCodes: ["CUSTOMER_NOTIFICATION"], status: "BLOCKED" },
  );
  return stages;
}

export function isWorkflowStageUnlocked(
  dependsOnCodes: readonly string[],
  completedCodes: ReadonlySet<string>,
) {
  return dependsOnCodes.every((code) => completedCodes.has(code));
}

export function canCompleteOpticalWorkflowStage(status: string) {
  return status === "IN_PROGRESS";
}

export function isHubSpokeOrder(snapshot: Prisma.JsonValue | null | undefined) {
  return Boolean(snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && snapshot.workflowMode === "HUB_SPOKE");
}

export function hasRequiredOrderDocumentEvidence(categories: readonly string[]) {
  const uploaded = new Set(categories);
  return uploaded.has("FRAME_CARD") && uploaded.has("OPTICAL_PRESCRIPTION");
}

export function canClaimOpticalWorkflowStage(input: {
  employeeDepartmentId: string | null;
  employeeDepartmentName: string | null;
  employeeRoleIds: readonly string[];
  assignedDepartmentId: string | null;
  assignedDepartmentName: string | null;
  assignedRoleId: string | null;
}) {
  const departmentMatches = !input.assignedDepartmentId && !input.assignedDepartmentName
    || Boolean(input.employeeDepartmentId && input.employeeDepartmentId === input.assignedDepartmentId)
    || Boolean(input.employeeDepartmentName && input.employeeDepartmentName === input.assignedDepartmentName);
  const roleMatches = !input.assignedRoleId || input.employeeRoleIds.includes(input.assignedRoleId);
  return departmentMatches && roleMatches;
}

export function getOpticalWorkspaceOrderPriority(
  stages: readonly { status: string; dueAt: string | null }[],
  now: number,
) {
  const actionable = stages.filter((stage) => ["READY", "IN_PROGRESS"].includes(stage.status));
  if (actionable.some((stage) => stage.status === "IN_PROGRESS")) return 0;
  if (actionable.some((stage) => stage.dueAt && new Date(stage.dueAt).getTime() <= now)) return 1;
  if (actionable.some((stage) => stage.dueAt && new Date(stage.dueAt).getTime() <= now + 24 * 60 * 60 * 1000)) return 2;
  if (actionable.length) return 3;
  return stages.some((stage) => !["COMPLETED", "SKIPPED"].includes(stage.status)) ? 4 : 5;
}

export function isOpticalOrderFullyPaid(total: Prisma.Decimal, paidAmount: Prisma.Decimal) {
  return paidAmount.greaterThanOrEqualTo(total);
}

export function isOpticalOrderReadyForHandover(status: string, total: Prisma.Decimal, paidAmount: Prisma.Decimal) {
  return status === "CUSTOMER_NOTIFIED" && isOpticalOrderFullyPaid(total, paidAmount);
}

const issueStatusTransitions: Record<string, readonly string[]> = {
  OPEN: ["UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED"],
  UNDER_INVESTIGATION: ["WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "CORRECTION_REQUIRED", "RESOLVED"],
  WAITING_FOR_SUPPLIER: ["UNDER_INVESTIGATION", "CORRECTION_REQUIRED", "RESOLVED"],
  WAITING_FOR_EMPLOYEE: ["UNDER_INVESTIGATION", "CORRECTION_REQUIRED", "RESOLVED"],
  CORRECTION_REQUIRED: ["UNDER_INVESTIGATION", "RESOLVED"],
  RESOLVED: ["VERIFIED", "UNDER_INVESTIGATION"],
  VERIFIED: ["CLOSED", "UNDER_INVESTIGATION"],
  CLOSED: [],
};

export function canTransitionOpticalIssue(from: string, to: string) {
  if (from === to) return true;
  return issueStatusTransitions[from]?.includes(to) ?? false;
}

const opticalBranchTransferTransitions: Record<string, readonly string[]> = {
  REQUESTED: ["DISPATCHED", "CANCELLED"],
  DISPATCHED: ["RECEIVED", "RETURN_REQUIRED"],
  RETURN_REQUIRED: ["RETURN_DISPATCHED"],
  RETURN_DISPATCHED: ["REJECTED"],
  RECEIVED: [],
  REJECTED: [],
  CANCELLED: [],
  NOT_REQUIRED: [],
};

export function canTransitionOpticalBranchTransfer(from: string, to: string) {
  return opticalBranchTransferTransitions[from]?.includes(to) ?? false;
}
