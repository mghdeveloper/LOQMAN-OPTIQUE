import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { canClaimOpticalWorkflowStage, canCompleteOpticalWorkflowStage, canTransitionOpticalBranchTransfer, canTransitionOpticalIssue, createOpticalWorkflowStages, getOpticalWorkflowStagePolicy, getOpticalWorkspaceOrderPriority, hasRequiredOrderDocumentEvidence, isOpticalOrderFullyPaid, isOpticalOrderReadyForHandover, isWorkflowStageUnlocked } from "../lib/optical-workflow";

test("workflow steps must be started before they can be completed", () => {
  assert.equal(canCompleteOpticalWorkflowStage("READY"), false);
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

test("document preparation requires both original optical paperwork photos", () => {
  assert.equal(hasRequiredOrderDocumentEvidence([]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD"]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["OPTICAL_PRESCRIPTION"]), false);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD", "OPTICAL_PRESCRIPTION"]), true);
  assert.equal(hasRequiredOrderDocumentEvidence(["FRAME_CARD", "OPTICAL_PRESCRIPTION", "WARRANTY"]), true);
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
  });
  assert.deepEqual(getOpticalWorkflowStagePolicy(policies, "ASSEMBLY"), {});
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
