import { Prisma } from "@prisma/client";

export type OpticalWorkflowStageSeed = {
  code: string;
  label: string;
  sequence: number;
  required: boolean;
  dependsOnCodes: string[];
  status: "BLOCKED" | "READY" | "COMPLETED";
};

export const OPTICAL_WORKFLOW_DEPENDENCY_TYPES = [
  "REQUIRES_COMPLETION",
  "REQUIRES_APPROVAL",
  "REQUIRES_EXISTENCE",
  "REQUIRES_RECEIPT",
  "REQUIRES_VERIFICATION",
  "REQUIRES_QUANTITY",
  "REQUIRES_DOCUMENT",
  "REQUIRES_CUSTOMER_CONFIRMATION",
  "REQUIRES_PAYMENT",
  "REQUIRES_ISSUE_RESOLUTION",
  "REQUIRES_CONDITION",
  "OPTIONAL_DEPENDENCY",
] as const;

export type OpticalWorkflowDependencyType = (typeof OPTICAL_WORKFLOW_DEPENDENCY_TYPES)[number];
export type OpticalWorkflowDependencyDefinition = {
  id: string;
  sourceType: "TASK" | "ORDER" | "PURCHASE_ORDER" | "DOCUMENT" | "ISSUE" | "CUSTOMER" | "INVENTORY" | "INSURANCE" | "LAB";
  sourceKey: string;
  sourceRecordId?: string;
  targetStageCode: string;
  type: OpticalWorkflowDependencyType;
  condition?: { field: string; operator: "EQ" | "GTE" | "EXISTS"; value?: string | number | boolean };
  mandatory: boolean;
  overridePermissions: string[];
  explanation: string;
  state?: "SATISFIED" | "MISSING" | "OPTIONAL_MISSING" | "OVERRIDDEN";
  resolvedRecordId?: string | null;
  evaluatedAt?: string;
  overrideById?: string;
  overrideReason?: string;
  overrideExpiresAt?: string;
};

export type OpticalWorkflowTaskState =
  | "NOT_APPLICABLE"
  | "LOCKED"
  | "READY"
  | "IN_PROGRESS"
  | "SUSPENDED"
  | "WAITING_EXTERNAL"
  | "WAITING_APPROVAL"
  | "BLOCKED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "REQUIRES_REWORK";

export type OpticalWorkflowStageEvaluation = {
  stageCode: string;
  state: OpticalWorkflowTaskState;
  reasons: Array<{ dependencyId?: string; explanation: string; sourceKey?: string; responsiblePermission?: string }>;
  dependencies: OpticalWorkflowDependencyDefinition[];
};

const stageOutputTypes: Record<string, readonly OpticalWorkflowDependencyDefinition["sourceType"][]> = {
  INSURANCE_PROCESSING: ["INSURANCE"],
  LENS_PROCUREMENT: ["PURCHASE_ORDER"],
  LENS_SUPPLIER_ORDER: ["PURCHASE_ORDER"],
  LENS_VERIFICATION: ["PURCHASE_ORDER", "LAB"],
};

export function isOpticalWorkflowStageOutputDependency(stageCode: string, sourceType: OpticalWorkflowDependencyDefinition["sourceType"]) {
  return stageOutputTypes[stageCode]?.includes(sourceType) ?? false;
}

export function validateOpticalWorkflowDependencies(
  stageCodes: readonly string[],
  dependencies: readonly OpticalWorkflowDependencyDefinition[],
) {
  const known = new Set(stageCodes);
  const errors: string[] = [];
  for (const dependency of dependencies) {
    if (!known.has(dependency.targetStageCode)) errors.push(`Unknown target stage: ${dependency.targetStageCode}`);
    if (dependency.sourceType === "TASK" && !known.has(dependency.sourceKey)) errors.push(`Unknown source stage: ${dependency.sourceKey}`);
    if (dependency.sourceType === "TASK" && dependency.sourceKey === dependency.targetStageCode) errors.push(`Stage ${dependency.targetStageCode} cannot depend on itself.`);
    if (isOpticalWorkflowStageOutputDependency(dependency.targetStageCode, dependency.sourceType)) {
      errors.push(`Stage ${dependency.targetStageCode} cannot depend on its own ${dependency.sourceType} output.`);
    }
  }
  const graph = new Map<string, string[]>();
  for (const code of stageCodes) graph.set(code, []);
  for (const dependency of dependencies) {
    if (dependency.sourceType === "TASK" && dependency.mandatory && dependency.type !== "OPTIONAL_DEPENDENCY") {
      graph.get(dependency.targetStageCode)?.push(dependency.sourceKey);
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (code: string): boolean => {
    if (visiting.has(code)) return true;
    if (visited.has(code)) return false;
    visiting.add(code);
    for (const source of graph.get(code) ?? []) if (visit(source)) return true;
    visiting.delete(code);
    visited.add(code);
    return false;
  };
  for (const code of stageCodes) {
    if (visit(code)) {
      errors.push("Workflow dependencies contain a circular dependency.");
      break;
    }
  }
  return [...new Set(errors)];
}

export function evaluateOpticalWorkflowStage(input: {
  stageCode: string;
  persistedStatus: string;
  dependencies: readonly OpticalWorkflowDependencyDefinition[];
  completedTaskCodes: ReadonlySet<string>;
  blockedReason?: string | null;
  orderCancelled?: boolean;
  executionCycle?: number;
}): OpticalWorkflowStageEvaluation {
  const dependencies = input.dependencies.map((dependency) => {
    const taskSatisfied = dependency.sourceType === "TASK"
      && input.completedTaskCodes.has(dependency.sourceKey);
    const overrideActive = dependency.state === "OVERRIDDEN" && (!dependency.overrideExpiresAt || new Date(dependency.overrideExpiresAt).getTime() > Date.now());
    if (overrideActive || dependency.state === "SATISFIED" || taskSatisfied) {
      return { ...dependency, state: overrideActive ? "OVERRIDDEN" as const : "SATISFIED" as const };
    }
    return { ...dependency, state: dependency.mandatory && dependency.type !== "OPTIONAL_DEPENDENCY" ? "MISSING" as const : "OPTIONAL_MISSING" as const };
  });
  const missing = dependencies.filter((dependency) => dependency.state === "MISSING");
  const reasons: OpticalWorkflowStageEvaluation["reasons"] = missing.map((dependency) => ({
    dependencyId: dependency.id,
    explanation: dependency.explanation,
    sourceKey: dependency.sourceKey,
    responsiblePermission: dependency.overridePermissions[0],
  }));
  let state: OpticalWorkflowTaskState;
  if (input.orderCancelled || input.persistedStatus === "CANCELLED") state = "CANCELLED";
  else if (["COMPLETED", "SKIPPED"].includes(input.persistedStatus)) state = input.persistedStatus === "SKIPPED" ? "NOT_APPLICABLE" : "COMPLETED";
  else if (["REJECTED", "FAILED"].includes(input.persistedStatus)) state = "FAILED";
  else if (input.persistedStatus === "REQUIRES_REWORK") state = "REQUIRES_REWORK";
  else if (input.persistedStatus === "SUSPENDED") state = "SUSPENDED";
  else if (input.blockedReason) {
    state = "BLOCKED";
    reasons.unshift({ explanation: input.blockedReason });
  } else if (missing.length) {
    state = missing.some(({ type }) => type === "REQUIRES_APPROVAL")
      ? "WAITING_APPROVAL"
      : missing.some(({ sourceType }) => sourceType !== "TASK")
        ? "WAITING_EXTERNAL"
        : "LOCKED";
  } else if (input.persistedStatus === "IN_PROGRESS") state = "IN_PROGRESS";
  else if (input.persistedStatus === "READY" && (input.executionCycle ?? 1) > 1) state = "REQUIRES_REWORK";
  else state = "READY";
  return { stageCode: input.stageCode, state, reasons, dependencies };
}

export type OpticalWorkflowStagePolicy = {
  dueDays?: number;
  escalationAfterDays?: number;
  idleAfterHours?: number;
  departmentId?: string;
  roleId?: string;
  notifyDepartment?: boolean;
  notifyBranchManager?: boolean;
  instructions?: string;
  checklist?: string[];
  dependencies?: OpticalWorkflowDependencyDefinition[];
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

export function getWorkflowStageCompletionLabel(code: string, isMainHubOrder = false) {
  const labels: Record<string, string> = {
    DOCUMENT_PREPARATION: "Complete order file and queue branch delivery",
    FRAME_REQUEST: "Confirm frame sourced and inspected",
    INSURANCE_PROCESSING: "Confirm insurance paperwork processed",
    LENS_PROCUREMENT: "Confirm lenses ordered and verified",
    ACCESSORIES: "Confirm accessories packed with order",
    OUTBOUND_DELIVERY: "Dispatch order to main branch",
    MAIN_BRANCH_RECEPTION: "Confirm received at main branch",
    LENS_SPECS_FORWARD: "Send verified prescription to lens coordinator",
    LENS_SUPPLIER_ORDER: "Place lens order with supplier",
    LENS_VERIFICATION: "Approve lenses and queue lab work",
    LAB_CUTTING_FITTING: "Confirm cutting and fitting complete",
    ASSEMBLY: "Confirm assembly and send to quality check",
    FINAL_ASSEMBLY: "Finish assembly and send to quality check",
    FINAL_QUALITY_CONTROL: "Pass final quality check and notify sales",
    FINAL_QC: isMainHubOrder ? "Pass quality check and notify sales" : "Pass quality check and dispatch to branch",
    READY_FOR_CUSTOMER: "Confirm order ready for customer",
    CUSTOMER_NOTIFICATION: "Record customer notification",
    DELIVERED: "Confirm customer received the order",
    CUSTOMER_DELIVERY: "Confirm customer handover and close order",
    RETURN_DELIVERY: "Dispatch finished order to originating branch",
    BRANCH_RECEPTION: "Confirm finished order received at branch",
  };
  return labels[code] ?? "Complete this workflow step";
}

export const WORKFLOW_STAGE_PLAYBOOKS: Record<string, { instructions: string; checklist: string[] }> = {
  ORDER_REGISTRATION: { instructions: "Verify the customer, branch, prescription and requested work before routing the order.", checklist: [] },
  DOCUMENT_PREPARATION: { instructions: "Prepare a complete, legible order file before sending the work forward.", checklist: ["Prescription and customer details match.", "Required insurance and warranty paperwork is present.", "Order notes explain any special customer request."] },
  FRAME_REQUEST: { instructions: "Secure the correct frame and record the sourcing and inspection result.", checklist: ["Frame model, color and size match the order.", "Frame is reserved from stock or linked to an approved purchase.", "Received frame has no visible damage and is fit for assembly."] },
  OUTBOUND_DELIVERY: { instructions: "Package the order safely and record the handoff to the main branch.", checklist: ["Order number and package contents are checked.", "Destination is the configured main branch.", "Courier or dispatch reference is recorded."] },
  MAIN_BRANCH_RECEPTION: { instructions: "The assigned receiver confirms that the package arrived and records its condition.", checklist: ["Order number and package label match.", "Package contents and required items are present.", "Package condition is checked and any damage is reported."] },
  LENS_SPECS_FORWARD: { instructions: "Forward the verified prescription and lens characteristics to the coordinator.", checklist: ["Right and left eye values match the saved prescription.", "Lens material, index, coatings and options are confirmed.", "Coordinator handoff is recorded."] },
  LENS_SUPPLIER_ORDER: { instructions: "Place a traceable order with the correct supplier and keep its reference and expected date.", checklist: ["Supplier and lens specifications match the order.", "Real supplier purchase order is linked.", "Supplier reference and expected delivery are recorded."] },
  LENS_VERIFICATION: { instructions: "Inspect received lenses against the prescription before releasing them to the lab.", checklist: ["Both eyes and the received quantity are verified.", "Lens powers and selected characteristics match the prescription.", "Damage or mismatch is recorded as an issue before lab release."] },
  LENS_PROCUREMENT: { instructions: "Link and verify the supplier purchase before lens work can proceed.", checklist: ["Supplier and product match the requested lens.", "Purchase order is linked and received quantity is sufficient.", "Lens specifications are verified against the prescription."] },
  LAB_CUTTING_FITTING: { instructions: "Cut the lenses and edge them to match the frame size only. Do not mount lenses, add accessories, or perform final QC in this step. Start the 15-minute countdown once cutting begins.", checklist: ["Lenses are cut and fitted to match the frame size."] },
  ASSEMBLY: { instructions: "Cut and fit the lenses to match the frame size. Start the 15-minute countdown once work begins.", checklist: ["Lenses are cut and fitted to match the frame size."] },
  FINAL_ASSEMBLY: { instructions: "Separate step after lab cutting (controlled by the final assembly permission): mount lenses into the frame, clean the eyewear, place in case, and add accessories.", checklist: ["Both lenses are secure and correctly oriented.", "Frame is clean, adjusted and free of visible damage.", "Case and included accessories are present."] },
  FINAL_QUALITY_CONTROL: { instructions: "Final check outside the laboratory step (controlled by the final QC permission) before marking the order ready.", checklist: ["Prescription and right/left lens values match.", "Optical quality and frame condition pass inspection.", "Warranty and ordered accessories are included."] },
  FINAL_QC: { instructions: "Final check outside the laboratory step (controlled by the final QC permission) before sending the order to sales or its branch.", checklist: ["Prescription and right/left lens values match.", "Optical quality and frame condition pass inspection.", "Package is complete and ready for secure handover or return delivery."] },
  RETURN_DELIVERY: { instructions: "Return the completed order to the originating branch with a traceable handoff.", checklist: ["Order number and package contents are checked.", "Receiving branch is confirmed.", "Courier or return dispatch reference is recorded."] },
  BRANCH_RECEPTION: { instructions: "The assigned branch receiver confirms arrival and checks the returned package.", checklist: ["Order number and package label match.", "Contents and customer documents are present.", "Package condition is checked and any damage is reported."] },
  INSURANCE_PROCESSING: { instructions: "Complete the linked insurer request and retain the claim reference and decision.", checklist: ["Insurer and claim details are verified.", "Required insurer paperwork is attached.", "Authorization or rejection outcome is recorded."] },
  ACCESSORIES: { instructions: "Confirm the requested accessories are available and packed with the order.", checklist: ["Each ordered accessory is present.", "Accessory condition is checked.", "Missing items are reported before assembly completes."] },
  READY_FOR_CUSTOMER: { instructions: "Confirm the order is complete, quality checked and ready for handover.", checklist: ["Required workflow stages are complete.", "Final quality checks passed.", "Balance and handover requirements are visible to the delivery team."] },
  CUSTOMER_NOTIFICATION: { instructions: "Contact the customer and record when and how they were notified.", checklist: ["Customer was contacted using an approved channel.", "Pickup or delivery instructions were communicated.", "Notification time and outcome are recorded."] },
  CUSTOMER_DELIVERY: { instructions: "Complete a verified customer handover and close the order only after payment is recorded.", checklist: ["Recipient identity is confirmed.", "Full payment is recorded or an authorized exception is documented.", "Signed custody receipt is recorded."] },
  DELIVERED: { instructions: "Confirm the notified customer received the order and the handover record is complete.", checklist: ["Customer or authorized recipient identity is confirmed.", "Full payment is recorded.", "Signed handover is attached to the order."] },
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

  if (options.requiresFrame) {
    stages.push({
      code: "FRAME_REQUEST",
      label: WORKFLOW_STAGE_LABELS.FRAME_REQUEST,
      sequence: 25,
      required: true,
      dependsOnCodes: ["DOCUMENT_PREPARATION"],
      status: "BLOCKED",
    });
  }

  let beforeMainReception = ["DOCUMENT_PREPARATION"];
  if (!options.isMainHubOrigin) {
    stages.push({
      code: "OUTBOUND_DELIVERY",
      label: WORKFLOW_STAGE_LABELS.OUTBOUND_DELIVERY,
      sequence: 30,
      required: true,
      dependsOnCodes: ["DOCUMENT_PREPARATION"],
      status: "BLOCKED",
    });
    beforeMainReception = ["OUTBOUND_DELIVERY"];
  }

  if (!options.isMainHubOrigin) {
    stages.push({
      code: "MAIN_BRANCH_RECEPTION",
      label: WORKFLOW_STAGE_LABELS.MAIN_BRANCH_RECEPTION,
      sequence: 40,
      required: true,
      dependsOnCodes: beforeMainReception,
      status: "BLOCKED",
    });
  }

  let beforeLab = options.isMainHubOrigin ? ["DOCUMENT_PREPARATION"] : ["MAIN_BRANCH_RECEPTION"];
  if (options.requiresFrame) beforeLab.push("FRAME_REQUEST");
  if (options.requiresLens) {
    stages.push(
      {
        code: "LENS_SPECS_FORWARD",
        label: WORKFLOW_STAGE_LABELS.LENS_SPECS_FORWARD,
        sequence: 50,
        required: true,
        dependsOnCodes: options.isMainHubOrigin ? ["DOCUMENT_PREPARATION"] : ["MAIN_BRANCH_RECEPTION"],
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
    beforeLab = ["LENS_VERIFICATION", ...(options.requiresFrame ? ["FRAME_REQUEST"] : [])];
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
      dependsOnCodes: options.isMainHubOrigin ? ["DOCUMENT_PREPARATION"] : ["MAIN_BRANCH_RECEPTION"],
      status: "BLOCKED",
    });
  }

  stages.push({
    code: "CUSTOMER_DELIVERY",
    label: WORKFLOW_STAGE_LABELS.CUSTOMER_DELIVERY,
    sequence: 130,
    required: true,
    dependsOnCodes: options.requiresInsurance ? [...beforeCustomerDelivery, "INSURANCE_PROCESSING"] : beforeCustomerDelivery,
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
  const playbook = WORKFLOW_STAGE_PLAYBOOKS[code];
  result.instructions = typeof policy.instructions === "string"
    ? policy.instructions.trim().slice(0, 800)
    : playbook?.instructions;
  result.checklist = Array.isArray(policy.checklist)
    ? policy.checklist.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).slice(0, 24).map((item) => item.trim().slice(0, 160))
    : playbook?.checklist ?? [];
  if (Array.isArray(policy.dependencies)) {
    result.dependencies = policy.dependencies.filter((entry): entry is OpticalWorkflowDependencyDefinition => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const dependency = entry as Record<string, unknown>;
      return typeof dependency.id === "string"
        && typeof dependency.sourceType === "string"
        && ["TASK", "ORDER", "PURCHASE_ORDER", "DOCUMENT", "ISSUE", "CUSTOMER", "INVENTORY", "INSURANCE", "LAB"].includes(dependency.sourceType)
        && typeof dependency.sourceKey === "string"
        && typeof dependency.targetStageCode === "string"
        && typeof dependency.type === "string"
        && (OPTICAL_WORKFLOW_DEPENDENCY_TYPES as readonly string[]).includes(dependency.type)
        && typeof dependency.mandatory === "boolean"
        && Array.isArray(dependency.overridePermissions)
        && dependency.overridePermissions.every((permission) => typeof permission === "string")
        && typeof dependency.explanation === "string";
    }).slice(0, 30);
  }
  return result;
}

export function createDefaultStageDependencies(
  stageCode: string,
  dependsOnCodes: readonly string[],
  configured: readonly OpticalWorkflowDependencyDefinition[] = [],
): OpticalWorkflowDependencyDefinition[] {
  const taskDependencies = dependsOnCodes.map((sourceKey) => ({
    id: `task:${sourceKey}:${stageCode}`,
    sourceType: "TASK" as const,
    sourceKey,
    targetStageCode: stageCode,
    type: "REQUIRES_COMPLETION" as const,
    mandatory: true,
    overridePermissions: [],
    explanation: `${WORKFLOW_STAGE_LABELS[sourceKey] ?? sourceKey} must be completed first.`,
  }));
  const external: OpticalWorkflowDependencyDefinition[] = [];
  if (["CUSTOMER_DELIVERY", "DELIVERED"].includes(stageCode)) external.push(
    {
      id: "order:payment:full",
      sourceType: "ORDER",
      sourceKey: "CUSTOMER_PAYMENT",
      targetStageCode: stageCode,
      type: "REQUIRES_PAYMENT",
      mandatory: true,
      overridePermissions: [],
      explanation: "Record full payment before customer handover.",
    },
    {
      id: "issue:order:resolved",
      sourceType: "ISSUE",
      sourceKey: "ORDER",
      targetStageCode: stageCode,
      type: "REQUIRES_ISSUE_RESOLUTION",
      mandatory: true,
      overridePermissions: [],
      explanation: "Resolve or formally verify all open order issues before customer handover.",
    },
  );
  return [...taskDependencies, ...external, ...configured.map((dependency) => ({ ...dependency, targetStageCode: stageCode }))];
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

  const requiredBeforeAssembly = ["DOCUMENT_PREPARATION", ...componentStages.filter(({ required, code }) => required && code !== "INSURANCE_PROCESSING").map(({ code }) => code)];
  stages.push(
    { code: "ASSEMBLY", label: "Assembly and fitting", sequence: 70, required: true, dependsOnCodes: requiredBeforeAssembly, status: "BLOCKED" },
    { code: "FINAL_QUALITY_CONTROL", label: "Final quality control", sequence: 80, required: true, dependsOnCodes: ["ASSEMBLY"], status: "BLOCKED" },
    { code: "READY_FOR_CUSTOMER", label: "Ready for customer", sequence: 90, required: true, dependsOnCodes: ["FINAL_QUALITY_CONTROL"], status: "BLOCKED" },
    { code: "CUSTOMER_NOTIFICATION", label: "Customer notification", sequence: 100, required: true, dependsOnCodes: ["READY_FOR_CUSTOMER"], status: "BLOCKED" },
    { code: "DELIVERED", label: "Delivered to customer", sequence: 110, required: true, dependsOnCodes: ["CUSTOMER_NOTIFICATION", ...(options.requiresInsurance ? ["INSURANCE_PROCESSING"] : [])], status: "BLOCKED" },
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
  return status === "READY" || status === "IN_PROGRESS";
}

export function isHubSpokeOrder(snapshot: Prisma.JsonValue | null | undefined) {
  return Boolean(snapshot && typeof snapshot === "object" && !Array.isArray(snapshot) && snapshot.workflowMode === "HUB_SPOKE");
}

export function hasRequiredOrderDocumentEvidence(categories: readonly string[]) {
  const uploaded = new Set(categories);
  return uploaded.has("FRAME_CARD") && uploaded.has("OPTICAL_PRESCRIPTION");
}

export function getRequiredOrderDocumentCategories(template: Prisma.JsonValue | null | undefined, warrantyIncluded: boolean) {
  const config = template && typeof template === "object" && !Array.isArray(template) ? template : null;
  return [
    ...(config?.requiresFrame === true ? ["FRAME_CARD"] : []),
    ...(config?.requiresInsurance === true ? ["INSURANCE"] : []),
    ...(warrantyIncluded ? ["WARRANTY"] : []),
  ];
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
  OPEN: ["TRIAGED", "UNDER_INVESTIGATION", "REJECTED_AS_INVALID", "CANCELLED"],
  TRIAGED: ["UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "WAITING_FOR_CUSTOMER", "CORRECTIVE_ACTION_REQUIRED", "REJECTED_AS_INVALID", "CANCELLED"],
  UNDER_INVESTIGATION: ["WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "WAITING_FOR_CUSTOMER", "CORRECTIVE_ACTION_REQUIRED", "RESOLUTION_SUBMITTED", "REJECTED_AS_INVALID", "CANCELLED"],
  WAITING_FOR_SUPPLIER: ["UNDER_INVESTIGATION", "CORRECTIVE_ACTION_REQUIRED", "RESOLUTION_SUBMITTED", "CANCELLED"],
  WAITING_FOR_EMPLOYEE: ["UNDER_INVESTIGATION", "CORRECTIVE_ACTION_REQUIRED", "RESOLUTION_SUBMITTED", "CANCELLED"],
  WAITING_FOR_CUSTOMER: ["UNDER_INVESTIGATION", "CORRECTIVE_ACTION_REQUIRED", "RESOLUTION_SUBMITTED", "CANCELLED"],
  CORRECTIVE_ACTION_REQUIRED: ["UNDER_INVESTIGATION", "WAITING_FOR_SUPPLIER", "WAITING_FOR_EMPLOYEE", "WAITING_FOR_CUSTOMER", "RESOLUTION_SUBMITTED", "CANCELLED"],
  CORRECTION_REQUIRED: ["UNDER_INVESTIGATION", "CORRECTIVE_ACTION_REQUIRED", "RESOLUTION_SUBMITTED"],
  RESOLUTION_SUBMITTED: ["VERIFICATION_PENDING", "UNDER_INVESTIGATION"],
  RESOLVED: ["VERIFIED", "VERIFICATION_PENDING", "UNDER_INVESTIGATION"],
  VERIFICATION_PENDING: ["VERIFIED", "UNDER_INVESTIGATION"],
  VERIFIED: ["CLOSED", "REOPENED"],
  CLOSED: ["REOPENED"],
  REOPENED: ["TRIAGED", "UNDER_INVESTIGATION", "CANCELLED"],
  CANCELLED: ["REOPENED"],
  REJECTED_AS_INVALID: ["REOPENED"],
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
