import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { canTransitionOpticalIssue, createOpticalWorkflowStages, isOpticalOrderFullyPaid, isOpticalOrderReadyForHandover, isWorkflowStageUnlocked } from "../lib/optical-workflow";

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

test("workflow dependencies remain blocked until every required component is complete", () => {
  const stages = createOpticalWorkflowStages({
    requiresFrame: true,
    requiresInsurance: true,
    requiresLens: true,
    requiresAccessories: true,
  });
  const assembly = stages.find(({ code }) => code === "ASSEMBLY");
  assert.ok(assembly);

  assert.equal(isWorkflowStageUnlocked(assembly.dependsOnCodes, new Set(["DOCUMENT_PREPARATION", "FRAME_REQUEST"])), false);
  assert.equal(isWorkflowStageUnlocked(assembly.dependsOnCodes, new Set([
    "DOCUMENT_PREPARATION",
    "FRAME_REQUEST",
    "INSURANCE_PROCESSING",
    "LENS_PROCUREMENT",
    "ACCESSORIES",
  ])), true);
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
