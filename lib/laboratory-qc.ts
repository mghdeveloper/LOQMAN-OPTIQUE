export type LaboratoryQualityCheck = {
  prescriptionVerified: boolean;
  rightLeftVerified: boolean;
  markingsVerified: boolean;
  edgingAndFitVerified: boolean;
  opticalQualityPassed: boolean;
  physicalQualityPassed: boolean;
  notes: string;
};

export function hasPassedLaboratoryQualityCheck(check: LaboratoryQualityCheck | null | undefined) {
  return Boolean(check
    && check.prescriptionVerified
    && check.rightLeftVerified
    && check.markingsVerified
    && check.edgingAndFitVerified
    && check.opticalQualityPassed
    && check.physicalQualityPassed);
}

/**
 * Simplified lab completion check: laboratory role cuts lenses and fits them to the frame size.
 */
export function hasCompletedLabCutting(check: Partial<LaboratoryQualityCheck> | null | undefined) {
  return Boolean(check && check.edgingAndFitVerified);
}
