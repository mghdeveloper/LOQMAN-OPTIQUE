import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { ALL_WORKFLOW_STAGE_CODES, canClaimOpticalWorkflowStage, canCompleteOpticalWorkflowStage, canTransitionOpticalBranchTransfer, canTransitionOpticalIssue, createDefaultStageDependencies, createHubSpokeWorkflowStages, createOpticalWorkflowStages, evaluateOpticalWorkflowStage, getOpticalWorkflowStagePolicy, getOpticalWorkspaceOrderPriority, getRequiredOrderDocumentCategories, hasRequiredOrderDocumentEvidence, isOpticalOrderFullyPaid, isOpticalOrderReadyForHandover, isWorkflowStageUnlocked, validateOpticalWorkflowDependencies, type OpticalWorkflowDependencyDefinition } from "../lib/optical-workflow";
import { opticalIssueBlockingReason, opticalIssueBlocksStage } from "../lib/optical-issue-impact";
import { getOpticalWorkflowValidationPolicy, opticalWorkflowValidationPolicyCoverage, validateOpticalWorkflowCompletionInput } from "../lib/optical-workflow-validation";

test("a ready workflow step can be completed without a separate start action", () => {
  assert.equal(canCompleteOpticalWorkflowStage("READY"), true);
  assert.equal(canCompleteOpticalWorkflowStage("IN_PROGRESS"), true);
  assert.equal(canCompleteOpticalWorkflowStage("COMPLETED"), false);
});

test("workflow stages include only applicable insurance, lens, frame, and accessory requirements", () => {
  const stages = createOpticalWorkflowStages({
    requiresFrame: true,
    requiresInsurance: false,
    requiresLens: true,
    requiresAccessories: false,
  });

  assert.deepEqual(stages.map(({ code }) => code), [
    "ORDER_REGISTRATION",
    "DOCUMENT_PREPARATION",
    "FRAME_REQUEST",
    "LENS_PROCUREMENT",
    "ASSEMBLY",
    "FINAL_QUALITY_CONTROL",
    "READY_FOR_CUSTOMER",
    "CUSTOMER_NOTIFICATION",
    "DELIVERED",
  ]);
  assert.deepEqual(stages.find(({ code }) => code === "ASSEMBLY")?.dependsOnCodes, [
    "DOCUMENT_PREPARATION",
    "FRAME_REQUEST",
    "LENS_PROCUREMENT",
  ]);
  assert.equal(stages.find(({ code }) => code === "ASSEMBLY")?.dependsOnCodes.includes("INSURANCE_PROCESSING"), false);
});

test("optional accessory tracking does not block assembly", () => {
  const stages = createOpticalWorkflowStages({
    requiresFrame: true,
    requiresInsurance: true,
    requiresLens: true,
    requiresAccessories: true,
  });
  const assembly = stages.find(({ code }) => code === "ASSEMBLY");
  assert.ok(assembly);

  assert.equal(stages.find(({ code }) => code === "ACCESSORIES")?.required, false);
  assert.equal(isWorkflowStageUnlocked(assembly.dependsOnCodes, new Set(["DOCUMENT_PREPARATION", "FRAME_REQUEST"])), false);
  assert.equal(isWorkflowStageUnlocked(assembly.dependsOnCodes, new Set([
    "DOCUMENT_PREPARATION",
    "FRAME_REQUEST",
    "INSURANCE_PROCESSING",
    "LENS_PROCUREMENT",
  ])), true);
  assert.equal(assembly.dependsOnCodes.includes("ACCESSORIES"), false);
});

test("head-office workflows run frame sourcing, insurance, and lens specification work in parallel after real prerequisites", () => {
  const stages = createHubSpokeWorkflowStages({ isMainHubOrigin: false, requiresFrame: true, requiresInsurance: true, requiresLens: true, requiresAccessories: false });
  assert.deepEqual(stages.find(({ code }) => code === "OUTBOUND_DELIVERY")?.dependsOnCodes, ["DOCUMENT_PREPARATION"]);
  assert.deepEqual(stages.find(({ code }) => code === "INSURANCE_PROCESSING")?.dependsOnCodes, ["MAIN_BRANCH_RECEPTION"]);
  assert.deepEqual(stages.find(({ code }) => code === "LENS_SPECS_FORWARD")?.dependsOnCodes, ["MAIN_BRANCH_RECEPTION"]);
  assert.deepEqual(stages.find(({ code }) => code === "LAB_CUTTING_FITTING")?.dependsOnCodes, ["LENS_VERIFICATION", "FRAME_REQUEST"]);
  assert.equal(stages.find(({ code }) => code === "CUSTOMER_DELIVERY")?.dependsOnCodes.includes("INSURANCE_PROCESSING"), true);
});

test("dependency validation rejects unknown task sources and circular task graphs", () => {
  const dependency = (sourceKey: string, targetStageCode: string): OpticalWorkflowDependencyDefinition => ({
    id: `${sourceKey}-${targetStageCode}`, sourceType: "TASK", sourceKey, targetStageCode,
    type: "REQUIRES_COMPLETION", mandatory: true, overridePermissions: [], explanation: "Complete the prerequisite first.",
  });
  assert.deepEqual(validateOpticalWorkflowDependencies(["A", "B"], [dependency("B", "A"), dependency("A", "B")]), ["Workflow dependencies contain a circular dependency."]);
  assert.match(validateOpticalWorkflowDependencies(["A"], [dependency("MISSING", "A")])[0], /Unknown source stage/);
  const selfOutputDependencies: OpticalWorkflowDependencyDefinition[] = [
    { id: "insurance-output", sourceType: "INSURANCE", sourceKey: "INSURANCE_CLAIM", targetStageCode: "INSURANCE_PROCESSING", type: "REQUIRES_APPROVAL", mandatory: true, overridePermissions: [], explanation: "Insurance must be approved." },
    { id: "lens-output", sourceType: "PURCHASE_ORDER", sourceKey: "LENS_PROCUREMENT_REQUIREMENTS", targetStageCode: "LENS_SUPPLIER_ORDER", type: "REQUIRES_APPROVAL", mandatory: true, overridePermissions: [], explanation: "Lens order must be approved." },
    { id: "lab-output", sourceType: "LAB", sourceKey: "LAB_JOB", targetStageCode: "LENS_VERIFICATION", type: "REQUIRES_VERIFICATION", mandatory: true, overridePermissions: [], explanation: "Lab work must be verified." },
  ];
  assert.equal(validateOpticalWorkflowDependencies(["INSURANCE_PROCESSING", "LENS_SUPPLIER_ORDER", "LENS_VERIFICATION"], selfOutputDependencies).length, 3);
});

test("work stages are not blocked by the supplier, verification, or insurance record they must produce", () => {
  const stages = [
    { code: "INSURANCE_PROCESSING", prerequisites: ["DOCUMENT_PREPARATION"] },
    { code: "LENS_SUPPLIER_ORDER", prerequisites: ["LENS_SPECS_FORWARD"] },
    { code: "LENS_VERIFICATION", prerequisites: ["LENS_SUPPLIER_ORDER"] },
  ];

  for (const stage of stages) {
    const dependencies = createDefaultStageDependencies(stage.code, stage.prerequisites);
    assert.deepEqual(dependencies.map(({ sourceType, sourceKey }) => [sourceType, sourceKey]), stage.prerequisites.map((code) => ["TASK", code]));
  }
});

test("dependency readiness explains blockers, keeps optional rules non-blocking, and permits logged override state", () => {
  const dependencies: OpticalWorkflowDependencyDefinition[] = [
    { id: "docs", sourceType: "TASK", sourceKey: "DOCUMENT_PREPARATION", targetStageCode: "ASSEMBLY", type: "REQUIRES_COMPLETION", mandatory: true, overridePermissions: ["manage_optical_workflow"], explanation: "Prepare the order documents." },
    { id: "accessories", sourceType: "INVENTORY", sourceKey: "ACCESSORIES", targetStageCode: "ASSEMBLY", type: "OPTIONAL_DEPENDENCY", mandatory: false, overridePermissions: [], explanation: "Optional accessories are not available." },
  ];
  const locked = evaluateOpticalWorkflowStage({ stageCode: "ASSEMBLY", persistedStatus: "BLOCKED", dependencies, completedTaskCodes: new Set() });
  assert.equal(locked.state, "LOCKED");
  assert.equal(locked.reasons[0]?.explanation, "Prepare the order documents.");
  assert.equal(locked.dependencies[1]?.state, "OPTIONAL_MISSING");
  const ready = evaluateOpticalWorkflowStage({ stageCode: "ASSEMBLY", persistedStatus: "BLOCKED", dependencies: [{ ...dependencies[0], state: "OVERRIDDEN", overrideReason: "Manager authorized supplier exception." }, dependencies[1]], completedTaskCodes: new Set() });
  assert.equal(ready.state, "READY");
  assert.equal(ready.dependencies[0]?.state, "OVERRIDDEN");
  const expired = evaluateOpticalWorkflowStage({ stageCode: "ASSEMBLY", persistedStatus: "READY", dependencies: [{ ...dependencies[0], state: "OVERRIDDEN", overrideReason: "Temporary", overrideExpiresAt: new Date(Date.now() - 1000).toISOString() }], completedTaskCodes: new Set() });
  assert.equal(expired.state, "LOCKED");
  assert.equal(expired.dependencies[0]?.state, "MISSING");
  const rework = evaluateOpticalWorkflowStage({ stageCode: "ASSEMBLY", persistedStatus: "READY", dependencies: [], completedTaskCodes: new Set(), executionCycle: 2 });
  assert.equal(rework.state, "REQUIRES_REWORK");
  const paused = evaluateOpticalWorkflowStage({ stageCode: "ASSEMBLY", persistedStatus: "SUSPENDED", dependencies: [], completedTaskCodes: new Set() });
  assert.equal(paused.state, "SUSPENDED");
});

test("document preparation requires both original optical paperwork photos", () => {
  assert.equal(hasRequiredOrderDocumentEvidence([]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD"]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["OPTICAL_PRESCRIPTION"]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD", "OPTICAL_PRESCRIPTION"]), true);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD", "OPTICAL_PRESCRIPTION", "WARRANTY"]), true);
});

test("required order-file categories follow the order template and included warranty", () => {
  assert.deepEqual(getRequiredOrderDocumentCategories({ requiresFrame: true, requiresInsurance: true }, true), ["FRAME_CARD", "INSURANCE", "WARRANTY"]);
  assert.deepEqual(getRequiredOrderDocumentCategories({ requiresFrame: false, requiresInsurance: false }, false), []);
  assert.deepEqual(getRequiredOrderDocumentCategories(null, true), ["WARRANTY"]);
});

test("workflow routing requires the configured department and role before a task can be claimed", () => {
  const stage = {
    assignedDepartmentId: "lab",
    assignedDepartmentName: "Laboratory",
    assignedRoleId: "technician",
  };
  assert.equal(canClaimOpticalWorkflowStage({
    employeeDepartmentId: "lab",
    employeeDepartmentName: "Laboratory",
    employeeRoleIds: ["technician"],
    ...stage,
  }), true);
  assert.equal(canClaimOpticalWorkflowStage({
    employeeDepartmentId: "lab",
    employeeDepartmentName: "Laboratory",
    employeeRoleIds: [],
    ...stage,
  }), false);
  assert.equal(canClaimOpticalWorkflowStage({
    employeeDepartmentId: "retail",
    employeeDepartmentName: "Retail",
    employeeRoleIds: ["technician"],
    ...stage,
  }), false);
  assert.equal(canClaimOpticalWorkflowStage({
    employeeDepartmentId: "retail",
    employeeDepartmentName: "Retail",
    employeeRoleIds: ["technician"],
    assignedDepartmentId: null,
    assignedDepartmentName: null,
    assignedRoleId: "technician",
  }), true);
});

test("stage policy overrides are bounded and invalid values fall back to template defaults", () => {
  const policies = {
    LENS_PROCUREMENT: {
      dueDays: 12,
      escalationAfterDays: 3,
      idleAfterHours: 48,
      departmentId: "dept",
      roleId: "role",
      notifyDepartment: false,
      notifyBranchManager: true,
    },
    ASSEMBLY: { dueDays: -1, escalationAfterDays: 0, idleAfterHours: 9000 },
  };
  assert.deepEqual(getOpticalWorkflowStagePolicy(policies, "LENS_PROCUREMENT"), {
    dueDays: 12,
    escalationAfterDays: 3,
    idleAfterHours: 48,
    departmentId: "dept",
    roleId: "role",
    notifyDepartment: false,
    notifyBranchManager: true,
    instructions: "Link and verify the supplier purchase before lens work can proceed.",
    checklist: [
      "Supplier and product match the requested lens.",
      "Purchase order is linked and received quantity is sufficient.",
      "Lens specifications are verified against the prescription.",
    ],
  });
  assert.deepEqual(getOpticalWorkflowStagePolicy(policies, "ASSEMBLY"), {
    instructions: "Assemble and fit the eyewear, then record the completed lab result.",
    checklist: ["Frame and lenses match the order.", "Fit, alignment and finishing are checked.", "Lab quality checks are complete and passed."],
  });
  assert.deepEqual(getOpticalWorkflowStagePolicy(policies, "UNKNOWN"), {});
});

test("branch transfer has a guarded request-dispatch-receipt path", () => {
  assert.equal(canTransitionOpticalBranchTransfer("REQUESTED", "DISPATCHED"), true);
  assert.equal(canTransitionOpticalBranchTransfer("REQUESTED", "RECEIVED"), false);
  assert.equal(canTransitionOpticalBranchTransfer("DISPATCHED", "RECEIVED"), true);
  assert.equal(canTransitionOpticalBranchTransfer("DISPATCHED", "RETURN_REQUIRED"), true);
  assert.equal(canTransitionOpticalBranchTransfer("DISPATCHED", "REJECTED"), false);
  assert.equal(canTransitionOpticalBranchTransfer("RETURN_REQUIRED", "RETURN_DISPATCHED"), true);
  assert.equal(canTransitionOpticalBranchTransfer("RETURN_DISPATCHED", "REJECTED"), true);
  assert.equal(canTransitionOpticalBranchTransfer("RECEIVED", "DISPATCHED"), false);
  assert.equal(canTransitionOpticalBranchTransfer("NOT_REQUIRED", "RECEIVED"), false);
});

test("workspace prioritizes active, overdue, approaching, ready, then blocked work", () => {
  const now = Date.parse("2026-12-23T12:00:00.000Z");
  assert.equal(getOpticalWorkspaceOrderPriority([{ status: "IN_PROGRESS", dueAt: null }], now), 0);
  assert.equal(getOpticalWorkspaceOrderPriority([{ status: "READY", dueAt: "2026-12-23T11:00:00.000Z" }], now), 1);
  assert.equal(getOpticalWorkspaceOrderPriority([{ status: "READY", dueAt: "2026-12-24T11:00:00.000Z" }], now), 2);
  assert.equal(getOpticalWorkspaceOrderPriority([{ status: "READY", dueAt: null }], now), 3);
  assert.equal(getOpticalWorkspaceOrderPriority([{ status: "BLOCKED", dueAt: "2026-12-23T11:00:00.000Z" }], now), 4);
});

test("customer handover requires the order balance to be fully paid", () => {
  assert.equal(isOpticalOrderFullyPaid(new Prisma.Decimal("100.00"), new Prisma.Decimal("99.99")), false);
  assert.equal(isOpticalOrderFullyPaid(new Prisma.Decimal("100.00"), new Prisma.Decimal("100.00")), true);
});

test("customer handover requires notification and full payment", () => {
  const total = new Prisma.Decimal("100.00");
  assert.equal(isOpticalOrderReadyForHandover("READY", total, total), false);
  assert.equal(isOpticalOrderReadyForHandover("CUSTOMER_NOTIFIED", total, new Prisma.Decimal("99.99")), false);
  assert.equal(isOpticalOrderReadyForHandover("CUSTOMER_NOTIFIED", total, total), true);
});

test("issue state follows an investigation and resolution path instead of jumping to closure", () => {
  assert.equal(canTransitionOpticalIssue("OPEN", "UNDER_INVESTIGATION"), true);
  assert.equal(canTransitionOpticalIssue("OPEN", "CLOSED"), false);
  assert.equal(canTransitionOpticalIssue("RESOLVED", "VERIFIED"), true);
  assert.equal(canTransitionOpticalIssue("OPEN", "OPEN"), true);
  assert.equal(canTransitionOpticalIssue("CLOSED", "UNDER_INVESTIGATION"), false);
});

test("issue impact blocks only linked tasks or tasks that use the affected resource", () => {
  const issue = { id: "i1", issueNumber: "ISS-2026-000001", category: "SUPPLIER_DEFECT", severity: "HIGH", status: "UNDER_INVESTIGATION", description: "Lens coating defect", blockScope: "RESOURCE", stageId: "stage-1", affectedResources: ["LENS"], affectedTaskCodes: [] };
  assert.equal(opticalIssueBlocksStage(issue, { id: "stage-1", code: "LENS_PROCUREMENT" }), true);
  assert.equal(opticalIssueBlocksStage(issue, { id: "stage-2", code: "LAB_CUTTING_FITTING" }), true);
  assert.equal(opticalIssueBlocksStage(issue, { id: "stage-3", code: "FRAME_REQUEST" }), false);
  assert.match(opticalIssueBlockingReason([issue], { id: "stage-3", code: "ASSEMBLY" }) ?? "", /ISS-2026-000001/);
});

test("submitted and resolved issues remain blocking until independently verified", () => {
  const issue = { id: "i2", issueNumber: "ISS-2026-000002", category: "DATA_ENTRY", severity: "NORMAL", status: "RESOLUTION_SUBMITTED", description: "Check item", blockScope: "TASK", stageId: "stage-1", affectedResources: [], affectedTaskCodes: [] };
  assert.equal(opticalIssueBlocksStage(issue, { id: "stage-1", code: "INTAKE" }), true);
  assert.equal(opticalIssueBlocksStage({ ...issue, status: "VERIFIED" }, { id: "stage-1", code: "INTAKE" }), false);
});

test("every route stage has a documented backend validation policy", () => {
  assert.equal(opticalWorkflowValidationPolicyCoverage(), true);
  for (const code of ALL_WORKFLOW_STAGE_CODES) {
    const policy = getOpticalWorkflowValidationPolicy(code);
    assert.ok(policy.kinds.length > 0, `${code} has a validation kind`);
    assert.ok(policy.businessRecord !== undefined, `${code} documents its business record policy`);
  }
  assert.match(validateOpticalWorkflowCompletionInput("FRAME_REQUEST", "short") ?? "", /10 characters/);
  assert.equal(validateOpticalWorkflowCompletionInput("FRAME_REQUEST", "Frame inspected and approved"), null);
});

test("insurance runs after the necessary paperwork/branch receipt in parallel with production", () => {
  const stages = createHubSpokeWorkflowStages({ requiresFrame: true, requiresInsurance: true, requiresLens: true, requiresAccessories: true, isMainHubOrigin: true });
  const insurance = stages.find((stage) => stage.code === "INSURANCE_PROCESSING");
  assert.deepEqual(insurance?.dependsOnCodes, ["DOCUMENT_PREPARATION"]);
  assert.equal(isWorkflowStageUnlocked(insurance?.dependsOnCodes ?? [], new Set(["DOCUMENT_PREPARATION"])), true);
  assert.equal(stages.find((stage) => stage.code === "CUSTOMER_DELIVERY")?.dependsOnCodes.includes("INSURANCE_PROCESSING"), true);
  const standardStages = createOpticalWorkflowStages({ requiresFrame: true, requiresInsurance: true, requiresLens: true, requiresAccessories: false });
  assert.deepEqual(standardStages.find((stage) => stage.code === "INSURANCE_PROCESSING")?.dependsOnCodes, ["DOCUMENT_PREPARATION"]);
  assert.equal(standardStages.find((stage) => stage.code === "DELIVERED")?.dependsOnCodes.includes("INSURANCE_PROCESSING"), true);
});
