import assert from "node:assert/strict";
import test from "node:test";
import { canUpdateInsuranceRequestStatus } from "../lib/insurance-request-workflow";

test("insurance paperwork follows the allowed processing transitions", () => {
  assert.equal(canUpdateInsuranceRequestStatus("REQUESTED", "IN_PROGRESS"), true);
  assert.equal(canUpdateInsuranceRequestStatus("REQUESTED", "CANCELLED"), true);
  assert.equal(canUpdateInsuranceRequestStatus("IN_PROGRESS", "COMPLETED"), true);
  assert.equal(canUpdateInsuranceRequestStatus("IN_PROGRESS", "CANCELLED"), true);
  assert.equal(canUpdateInsuranceRequestStatus("REQUESTED", "COMPLETED"), false);
  assert.equal(canUpdateInsuranceRequestStatus("COMPLETED", "IN_PROGRESS"), false);
  assert.equal(canUpdateInsuranceRequestStatus("CANCELLED", "REQUESTED"), false);
});

test("an in-progress request can save its claim reference or notes without changing stage", () => {
  assert.equal(canUpdateInsuranceRequestStatus("IN_PROGRESS", "IN_PROGRESS"), true);
  assert.equal(canUpdateInsuranceRequestStatus("REQUESTED", "REQUESTED"), false);
});
