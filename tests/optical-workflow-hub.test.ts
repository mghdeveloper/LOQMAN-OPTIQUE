import assert from "node:assert/strict";
import test from "node:test";
import { createHubSpokeWorkflowStages, isHubSpokeOrder, isWorkflowStageUnlocked } from "../lib/optical-workflow";
import {
  canOverrideOrderPrice,
  canPerformWorkflowStageByPermission,
  canSkipPriceApproval,
  canUserWorkCrossBranchAtHub,
  getPermittedStageCodes,
  hasAnyWorkflowStepPermission,
  WORKFLOW_STEP_PERMISSIONS,
} from "../lib/optical-workflow-permissions";
import { canActOnOpticalWorkflowStage } from "../lib/optical-workflow-access";

test("satellite branch order includes all 11 real-life enterprise steps in sequence", () => {
  const stages = createHubSpokeWorkflowStages({
    isMainHubOrigin: false,
    requiresFrame: false,
    requiresInsurance: true,
    requiresLens: true,
    requiresAccessories: false,
  });

  assert.deepEqual(stages.map((stage) => stage.code), [
    "ORDER_REGISTRATION",
    "DOCUMENT_PREPARATION",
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
  ]);

  assert.equal(stages[0].status, "COMPLETED");
  assert.equal(stages[1].status, "READY");
  assert.deepEqual(stages.find((s) => s.code === "OUTBOUND_DELIVERY")?.dependsOnCodes, ["DOCUMENT_PREPARATION"]);
  assert.deepEqual(stages.find((s) => s.code === "LENS_VERIFICATION")?.dependsOnCodes, ["LENS_SUPPLIER_ORDER"]);
  assert.deepEqual(stages.find((s) => s.code === "LAB_CUTTING_FITTING")?.dependsOnCodes, ["LENS_VERIFICATION"]);
  assert.deepEqual(stages.find((s) => s.code === "RETURN_DELIVERY")?.dependsOnCodes, ["FINAL_QC"]);
  assert.deepEqual(stages.find((s) => s.code === "CUSTOMER_DELIVERY")?.dependsOnCodes, ["BRANCH_RECEPTION", "INSURANCE_PROCESSING"]);
});

test("main branch hub order skips outbound delivery, return delivery, and branch reception", () => {
  const stages = createHubSpokeWorkflowStages({
    isMainHubOrigin: true,
    requiresFrame: false,
    requiresInsurance: false,
    requiresLens: true,
    requiresAccessories: false,
  });

  const codes = stages.map((stage) => stage.code);
  assert.equal(codes.includes("OUTBOUND_DELIVERY"), false);
  assert.equal(codes.includes("RETURN_DELIVERY"), false);
  assert.equal(codes.includes("BRANCH_RECEPTION"), false);
  assert.equal(stages.some((s) => s.code === "MAIN_BRANCH_RECEPTION"), false);
  assert.deepEqual(stages.find((s) => s.code === "CUSTOMER_DELIVERY")?.dependsOnCodes, ["FINAL_QC"]);
});

test("non-lens order from the main hub moves from document preparation to lab cutting", () => {
  const stages = createHubSpokeWorkflowStages({
    isMainHubOrigin: true,
    requiresFrame: false,
    requiresInsurance: false,
    requiresLens: false,
    requiresAccessories: false,
  });
  const lab = stages.find((s) => s.code === "LAB_CUTTING_FITTING");
  assert.ok(lab);
  assert.deepEqual(lab.dependsOnCodes, ["DOCUMENT_PREPARATION"]);
  assert.equal(isWorkflowStageUnlocked(lab.dependsOnCodes, new Set(["DOCUMENT_PREPARATION"])), true);
});

test("per-step permissions allow granting any single step to any employee", () => {
  const courierPerms = new Set(["workflow_step_outbound_delivery", "workflow_step_return_delivery"]);
  assert.equal(hasAnyWorkflowStepPermission(courierPerms), true);
  assert.equal(canPerformWorkflowStageByPermission({ stageCode: "OUTBOUND_DELIVERY", permissions: courierPerms, roles: [] }), true);
  assert.equal(canPerformWorkflowStageByPermission({ stageCode: "RETURN_DELIVERY", permissions: courierPerms, roles: [] }), true);
  assert.equal(canPerformWorkflowStageByPermission({ stageCode: "FINAL_QC", permissions: courierPerms, roles: [] }), false);
  assert.equal(canPerformWorkflowStageByPermission({ stageCode: "LENS_SUPPLIER_ORDER", permissions: courierPerms, roles: [] }), false);

  const permitted = getPermittedStageCodes(new Set(["workflow_step_final_assembly"]), []);
  assert.ok(Array.isArray(permitted));
  assert.ok(permitted.includes("FINAL_ASSEMBLY"));
  assert.equal(permitted.includes("LAB_CUTTING_FITTING"), false);

  assert.equal(getPermittedStageCodes(new Set(), ["Super Administrator"]), "ALL");
  const manageOnly = getPermittedStageCodes(new Set(["manage_optical_workflow"]), []);
  assert.deepEqual(manageOnly, []);
  assert.equal(canPerformWorkflowStageByPermission({
    stageCode: "FINAL_ASSEMBLY",
    permissions: new Set(["manage_optical_workflow", "workflow_step_intake"]),
    roles: [],
  }), false);
  assert.equal(WORKFLOW_STEP_PERMISSIONS.length, 12);
});

test("explicit denied step permission blocks even supervisors and assigned employees", () => {
  assert.equal(canActOnOpticalWorkflowStage({
    userId: "courier-1",
    employeeId: "emp-courier",
    assignedEmployeeId: null,
    branchManagerUserId: "mgr",
    isSupervisor: false,
    workspaceOnly: true,
    hasStepPermission: true,
  }), true);

  assert.equal(canActOnOpticalWorkflowStage({
    userId: "specialist-1",
    employeeId: "emp-specialist",
    assignedEmployeeId: "emp-specialist",
    branchManagerUserId: "specialist-1",
    isSupervisor: true,
    workspaceOnly: false,
    hasStepPermission: false,
  }), false);
});

test("cross-branch hub access works for couriers and main hub staff only", () => {
  assert.equal(canUserWorkCrossBranchAtHub({
    isMainHubEmployee: false,
    permissions: new Set(["workflow_step_outbound_delivery"]),
    roles: [],
  }), true);
  assert.equal(canUserWorkCrossBranchAtHub({
    isMainHubEmployee: true,
    permissions: new Set(["workflow_step_verify_lenses"]),
    roles: [],
  }), true);
  assert.equal(canUserWorkCrossBranchAtHub({
    isMainHubEmployee: false,
    permissions: new Set(["workflow_step_verify_lenses"]),
    roles: [],
  }), false);
  assert.equal(canUserWorkCrossBranchAtHub({
    isMainHubEmployee: false,
    permissions: new Set(["workflow_step_intake"]),
    roles: [],
  }), false);
});

test("manual price override requires explicit permission or Super Administrator", () => {
  assert.equal(canOverrideOrderPrice({ permissions: new Set(), roles: [] }), false);
  assert.equal(canOverrideOrderPrice({ permissions: new Set(["workflow_step_intake"]), roles: [] }), false);
  assert.equal(canOverrideOrderPrice({ permissions: new Set(["workflow_manual_price_override"]), roles: [] }), true);
  assert.equal(canOverrideOrderPrice({ permissions: new Set(["manage_prices"]), roles: [] }), true);
  assert.equal(canOverrideOrderPrice({ permissions: new Set(), roles: ["Super Administrator"] }), true);
});

test("skip price approval requires explicit permission or Super Administrator", () => {
  assert.equal(canSkipPriceApproval({ permissions: new Set(), roles: [] }), false);
  assert.equal(canSkipPriceApproval({ permissions: new Set(["approve_purchase_orders"]), roles: [] }), false);
  assert.equal(canSkipPriceApproval({ permissions: new Set(["workflow_skip_price_approval"]), roles: [] }), true);
  assert.equal(canSkipPriceApproval({ permissions: new Set(), roles: ["Super Administrator"] }), true);
});

test("isHubSpokeOrder detects hub-and-spoke snapshots safely", () => {
  assert.equal(isHubSpokeOrder({ workflowMode: "HUB_SPOKE" }), true);
  assert.equal(isHubSpokeOrder({ workflowMode: "STANDARD" }), false);
  assert.equal(isHubSpokeOrder(null), false);
});
