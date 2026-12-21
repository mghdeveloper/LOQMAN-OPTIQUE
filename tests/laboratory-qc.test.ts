import assert from "node:assert/strict";
import test from "node:test";
import { hasPassedLaboratoryQualityCheck } from "../lib/laboratory-qc";

const passedCheck = {
  prescriptionVerified: true,
  rightLeftVerified: true,
  markingsVerified: true,
  edgingAndFitVerified: true,
  opticalQualityPassed: true,
  physicalQualityPassed: true,
  notes: "",
};

test("laboratory job can be marked ready only after every required QC check passes", () => {
  assert.equal(hasPassedLaboratoryQualityCheck(passedCheck), true);
  assert.equal(hasPassedLaboratoryQualityCheck({ ...passedCheck, rightLeftVerified: false }), false);
  assert.equal(hasPassedLaboratoryQualityCheck(null), false);
});
