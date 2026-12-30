import assert from "node:assert/strict";
import test from "node:test";
import { hasCompletedLabCutting, hasPassedLaboratoryQualityCheck } from "../lib/laboratory-qc";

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

test("laboratory cutting completion only requires edging and fit to match frame size", () => {
  assert.equal(hasCompletedLabCutting({ ...passedCheck, prescriptionVerified: false, rightLeftVerified: false, markingsVerified: false, opticalQualityPassed: false, physicalQualityPassed: false, edgingAndFitVerified: true }), true);
  assert.equal(hasCompletedLabCutting({ ...passedCheck, edgingAndFitVerified: false }), false);
  assert.equal(hasCompletedLabCutting(null), false);
});
