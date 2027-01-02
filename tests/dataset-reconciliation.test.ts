import assert from "node:assert/strict";
import test from "node:test";
import { calculateRecordedPayments } from "../lib/dataset-reconciliation";

test("counts branch payments before the daily register entry exists", () => {
  assert.equal(calculateRecordedPayments({
    branchPaid: 200,
    networkPaid: null,
    branchOldPaid: null,
    networkOldPaid: null,
  }), 200);
});

test("uses the daily register payment when the branch payment is not recorded", () => {
  assert.equal(calculateRecordedPayments({
    branchPaid: null,
    networkPaid: 125,
    branchOldPaid: null,
    networkOldPaid: 25,
  }), 150);
});

test("does not double-count matching records and preserves an explicitly recorded zero", () => {
  assert.equal(calculateRecordedPayments({
    branchPaid: 200,
    networkPaid: 150,
    branchOldPaid: 0,
    networkOldPaid: 30,
  }), 200);
});
