import assert from "node:assert/strict";
import test from "node:test";
import { getPrescriptionSourceLabel, PRESCRIPTION_SOURCES } from "../lib/prescription-source";

test("prescription source covers doctor, branch measurement, and old glasses", () => {
  assert.deepEqual([...PRESCRIPTION_SOURCES], ["DOCTOR", "BRANCH_MEASUREMENT", "OLD_GLASSES"]);
  assert.equal(getPrescriptionSourceLabel("DOCTOR"), "Customer's doctor prescription");
  assert.equal(getPrescriptionSourceLabel("BRANCH_MEASUREMENT"), "Optical branch measurement");
  assert.equal(getPrescriptionSourceLabel("OLD_GLASSES"), "Measured from old glasses");
  assert.equal(getPrescriptionSourceLabel(null), "Customer's doctor prescription");
});
